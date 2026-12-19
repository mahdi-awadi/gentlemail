import { type Pace, effectivePace, readPaceSettings } from "./campaign-pace.ts";
import { conditionsOf } from "./campaign-conditions.ts";
import { RECIPIENT_WHERE, recipientsWhere } from "./campaign-recipients.ts";
import { type Footer, headerImageUrl, renderCampaign, versionFor } from "./campaign-render.ts";
import type { OutgoingMail, Send, SendResult } from "./send";

/*
 * Sending a campaign over time (PRD 16, item 23). One Durable Object per campaign (campaign-sender.ts) calls
 * runBatch() from its alarm, and sets the next alarm to what it returns. Everything here takes its database, its
 * `send` and its clock, so the tests run it with Miniflare's database and a fake Send. Campaigns never go through
 * Cloudflare Email Service: there is no other way out of this file than `send`.
 *
 * Nobody gets the same campaign twice. the delivery service has no idempotency key, so each person is claimed (sending) before their
 * call and marked sent, with the delivery service's id, right after it. A batch that finds people left "sending" (a crash, a deploy or
 * a retried alarm between the claim and the record) marks them "unknown" and never sends to them again.
 */

export type CampaignFooterInfo = { listName: string; senderName: string; postalAddress: string; unsubscribeUrl: string };

export type EngineDeps = {
  db: D1Database;
  send: Send;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  /** The instance's public address, which header images are loaded from (/campaign-image/…). */
  base: string;
  /** The address one person's email loads its image from when the campaign records opens (list-links.ts, /o/<token>). */
  openUrl: (c: { campaignId: string; subscriberId: string }) => Promise<string>;
  /** The signed unsubscribe link for one person (list-links.ts). */
  unsubscribeUrl: (c: { subscriberId: string; listId: string; campaignId: string }) => Promise<string>;
  /** The footer in the person's language (campaign-footer.ts). */
  footer: (language: string | null, info: CampaignFooterInfo) => Footer;
  /** What the delivery service allows now: its per-second rate and what's left of its 24-hour quota. Null when the delivery service isn't connected. */
  limits: () => Promise<{ maxPerSecond: number; remaining24h: number } | null>;
};

type Campaign = {
  id: string;
  number: number;
  name: string;
  status: string;
  sender_id: string | null;
  reply_mailbox_id: string | null;
  default_language: string;
  header_image: string;
  track_opens: number;
  batch_size: number | null;
  interval_minutes: number | null;
  scheduled_at: number | null;
};

type Version = { language: string; subject: string; preview: string; html: string; text: string; button_label: string; button_url: string };

const MINUTE = 60_000;
/** After the delivery service said "slow down", or nothing could be sent for its quota. */
const THROTTLED_WAIT = MINUTE;
const QUOTA_WAIT = 60 * MINUTE;
/** After the delivery service or the network failed. */
const UNAVAILABLE_WAIT = 5 * MINUTE;

const setting = async (db: D1Database, key: string) => (await db.prepare("SELECT value FROM settings WHERE key = ?").bind(key).first<{ value: string }>())?.value ?? null;

/** Where replies to this campaign go: hello@example.com becomes hello+c42@example.com, so a reply says which campaign it answers. */
export const taggedReplyTo = (mailbox: string, number: number) => {
  const at = mailbox.lastIndexOf("@");
  return `${mailbox.slice(0, at)}+c${number}${mailbox.slice(at)}`;
};

/** The pace a campaign goes at now: its own or the default, never faster than the admins' limits. */
export async function paceOf(db: D1Database, c: Pick<Campaign, "batch_size" | "interval_minutes">): Promise<Pace> {
  return effectivePace(
    { ...(c.batch_size ? { batchSize: c.batch_size } : {}), ...(c.interval_minutes ? { intervalMinutes: c.interval_minutes } : {}) },
    readPaceSettings(await setting(db, "campaign_pace")),
  );
}

/**
 * Starts a draft: writes one row per person it goes to (as they are now), each with its own Message-ID, then
 * marks it sending (or scheduled, for later). Returns how many people, or why it can't start.
 */
export async function startCampaign(db: D1Database, id: string, opts: { at: number; now: number }): Promise<{ ok: true; recipients: number; status: "sending" | "scheduled" } | { ok: false; reason: "not_draft" | "no_recipients" }> {
  const c = await db.prepare("SELECT c.*, s.domain FROM campaigns c LEFT JOIN senders s ON s.id = c.sender_id WHERE c.id = ?").bind(id).first<Campaign & { domain: string | null }>();
  if (!c || c.status !== "draft") return { ok: false, reason: "not_draft" };
  const listIds = (await db.prepare("SELECT list_id FROM campaign_lists WHERE campaign_id = ?").bind(id).all<{ list_id: string }>()).results.map((r) => r.list_id);
  const lists = JSON.stringify(listIds);
  // Who matches now (PRD 19): someone whose fields change later isn't added or removed.
  const where = await recipientsWhere(db, listIds, await conditionsOf(db, id));
  const domain = c.domain ?? "localhost";
  const later = opts.at > opts.now + MINUTE;
  const status = later ? "scheduled" : "sending";
  const [inserted, updated] = await db.batch([
    db
      .prepare(
        `INSERT INTO campaign_sends (campaign_id, subscriber_id, list_id, status, message_id, position)
         SELECT ?, s.id,
           (SELECT lm.list_id FROM list_members lm WHERE lm.subscriber_id = s.id AND lm.status = 'subscribed'
              AND lm.list_id IN (SELECT value FROM json_each(?)) ORDER BY lm.joined_at, lm.list_id LIMIT 1),
           'waiting', 'c' || CAST(? AS INTEGER) || '.' || s.id || '@' || ?, row_number() OVER (ORDER BY s.id)
         FROM subscribers s WHERE ${where.sql} AND (SELECT status FROM campaigns WHERE id = ?) = 'draft'
         ON CONFLICT (campaign_id, subscriber_id) DO NOTHING`,
      )
      .bind(id, lists, c.number, domain, ...where.binds, id),
    db
      .prepare("UPDATE campaigns SET status = ?, scheduled_at = ?, started_at = ?, next_batch_at = ?, stopped_reason = NULL, updated_at = ? WHERE id = ? AND status = 'draft'")
      .bind(status, later ? opts.at : null, opts.now, later ? opts.at : opts.now, opts.now, id),
  ]);
  if (!updated.meta.changes) return { ok: false, reason: "not_draft" };
  if (!inserted.meta.changes) {
    await db.prepare("UPDATE campaigns SET status = 'draft', started_at = NULL, next_batch_at = NULL, scheduled_at = NULL WHERE id = ?").bind(id).run();
    return { ok: false, reason: "no_recipients" };
  }
  return { ok: true, recipients: inserted.meta.changes, status };
}

/** Pause: the next batch doesn't start (a batch going now finishes its people). */
export const pauseCampaign = async (db: D1Database, id: string, now: number) =>
  (await db.prepare("UPDATE campaigns SET status = 'paused', next_batch_at = NULL, updated_at = ? WHERE id = ? AND status IN ('sending', 'scheduled')").bind(now, id).run()).meta.changes > 0;

/**
 * Resume a paused campaign. Paused before its scheduled time, it's scheduled again for that time; otherwise its next
 * batch is due now. Returns when its next batch is due, or null if it wasn't paused.
 */
export async function resumeCampaign(db: D1Database, id: string, now: number): Promise<number | null> {
  const r = await db
    .prepare(
      `UPDATE campaigns SET
         status = CASE WHEN scheduled_at > ? THEN 'scheduled' ELSE 'sending' END,
         next_batch_at = CASE WHEN scheduled_at > ? THEN scheduled_at ELSE ? END,
         stopped_reason = NULL, updated_at = ?
       WHERE id = ? AND status = 'paused' RETURNING next_batch_at`,
    )
    .bind(now, now, now, now, id)
    .first<{ next_batch_at: number }>();
  return r ? r.next_batch_at : null;
}

/** People put back in line: 'waiting', unless the campaign was cancelled meanwhile ('cancelled' then). */
const BACK_IN_LINE = "status = CASE WHEN (SELECT status FROM campaigns WHERE id = campaign_sends.campaign_id) = 'cancelled' THEN 'cancelled' ELSE 'waiting' END, claimed_at = NULL";

/** Cancel: nobody still waiting gets it. Those already sent stay sent. */
export async function cancelCampaign(db: D1Database, id: string, now: number) {
  const [r] = await db.batch([
    db.prepare("UPDATE campaigns SET status = 'cancelled', next_batch_at = NULL, finished_at = ?, updated_at = ? WHERE id = ? AND status IN ('sending', 'scheduled', 'paused')").bind(now, now, id),
    db.prepare("UPDATE campaign_sends SET status = 'cancelled' WHERE campaign_id = ? AND status = 'waiting' AND (SELECT status FROM campaigns WHERE id = ?) = 'cancelled'").bind(id, id),
  ]);
  return r.meta.changes > 0;
}

type Claimed = {
  subscriber_id: string;
  list_id: string;
  message_id: string;
  email: string;
  first_name: string;
  last_name: string;
  language: string | null;
  fields: string;
  list_name: string;
};

const parseFields = (json: string) => {
  try {
    const v = JSON.parse(json);
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
};

export type BatchResult = {
  /** When the next batch is due; null when there's none (done, paused, cancelled, or stopped). */
  next: number | null;
  sent: number;
  failed: number;
  skipped: number;
  /** People found left "sending" by an earlier batch: never sent again. */
  unknown: number;
};

/** Stops the campaign by itself (the delivery service not connected, no sender…): paused, with the reason shown on its page. */
const stop = (deps: EngineDeps, id: string, reason: string) =>
  deps.db.prepare("UPDATE campaigns SET status = 'paused', stopped_reason = ?, next_batch_at = NULL, updated_at = ? WHERE id = ? AND status = 'sending'").bind(reason, deps.now(), id).run();

/** One batch of a campaign. Safe to run again at any moment: it only ever takes people still waiting. */
export async function runBatch(deps: EngineDeps, id: string): Promise<BatchResult> {
  const { db } = deps;
  const result: BatchResult = { next: null, sent: 0, failed: 0, skipped: 0, unknown: 0 };
  let c = await db.prepare("SELECT * FROM campaigns WHERE id = ?").bind(id).first<Campaign>();
  if (!c) return result;
  // A scheduled campaign starts once its time has come (an early alarm waits for it).
  if (c.status === "scheduled") {
    if ((c.scheduled_at ?? 0) > deps.now()) return { ...result, next: c.scheduled_at };
    await db.prepare("UPDATE campaigns SET status = 'sending', updated_at = ? WHERE id = ? AND status = 'scheduled'").bind(deps.now(), id).run();
    c = { ...c, status: "sending" };
  }
  // Paused, cancelled or done since the alarm was set: nothing to do.
  if (c.status !== "sending") return result;

  // Anyone an earlier batch claimed and never recorded: perhaps sent, perhaps not. Never sent again.
  result.unknown = (
    await db.prepare("UPDATE campaign_sends SET status = 'unknown', error = 'interrupted' WHERE campaign_id = ? AND status = 'sending'").bind(id).run()
  ).meta.changes;

  const pace = await paceOf(db, c);
  const limits = await deps.limits();
  if (!limits) {
    await stop(deps, id, "not_connected");
    return result;
  }
  const size = Math.min(pace.batchSize, Math.max(0, Math.floor(limits.remaining24h)));
  if (size <= 0) {
    // the delivery service's 24-hour quota is used up: try again in an hour.
    const next = deps.now() + QUOTA_WAIT;
    await db.prepare("UPDATE campaigns SET next_batch_at = ? WHERE id = ?").bind(next, id).run();
    return { ...result, next };
  }

  const [sender, mailbox, versions, postal] = await Promise.all([
    c.sender_id ? db.prepare("SELECT email, name FROM senders WHERE id = ? AND status = 'verified'").bind(c.sender_id).first<{ email: string; name: string }>() : null,
    c.reply_mailbox_id ? db.prepare("SELECT address FROM mailboxes WHERE id = ?").bind(c.reply_mailbox_id).first<{ address: string }>() : null,
    db.prepare("SELECT * FROM campaign_versions WHERE campaign_id = ?").bind(id).all<Version>(),
    setting(db, "campaign_postal_address"),
  ]);
  if (!sender) return (await stop(deps, id, "no_sender"), result);
  if (!mailbox) return (await stop(deps, id, "no_reply"), result);
  if (!postal?.trim()) return (await stop(deps, id, "no_postal_address"), result);
  const byLanguage = new Map(versions.results.map((v) => [v.language, v]));
  if (!byLanguage.has(c.default_language)) return (await stop(deps, id, "no_content"), result);

  // Unsubscribe links are signed with SETTINGS_KEY: without it, nothing can go out.
  try {
    await deps.unsubscribeUrl({ subscriberId: "check", listId: "check", campaignId: id });
  } catch {
    return (await stop(deps, id, "no_link_key"), result);
  }

  // Claim the next people still waiting, in order.
  const t = deps.now();
  await db
    .prepare(
      `UPDATE campaign_sends SET status = 'sending', claimed_at = ? WHERE campaign_id = ? AND status = 'waiting'
       AND position IN (SELECT position FROM campaign_sends WHERE campaign_id = ? AND status = 'waiting' ORDER BY position LIMIT ?)`,
    )
    .bind(t, id, id, size)
    .run();
  // Those who left every list, bounced or were put on the do-not-send list since it started are skipped. Not those
  // whose fields changed: who matched the conditions was decided when it started (PRD 19).
  const lists = JSON.stringify((await db.prepare("SELECT list_id FROM campaign_lists WHERE campaign_id = ?").bind(id).all<{ list_id: string }>()).results.map((r) => r.list_id));
  result.skipped = (
    await db
      .prepare(
        `UPDATE campaign_sends SET status = 'skipped', error = 'no longer subscribed' WHERE campaign_id = ? AND status = 'sending'
         AND NOT EXISTS (SELECT 1 FROM subscribers s WHERE s.id = campaign_sends.subscriber_id AND ${RECIPIENT_WHERE})`,
      )
      .bind(id, lists)
      .run()
  ).meta.changes;

  const { results: people } = await db
    .prepare(
      `SELECT cs.subscriber_id, cs.list_id, cs.message_id, s.email, s.first_name, s.last_name, s.language, s.fields, COALESCE(l.name, '') AS list_name
       FROM campaign_sends cs JOIN subscribers s ON s.id = cs.subscriber_id LEFT JOIN lists l ON l.id = cs.list_id
       WHERE cs.campaign_id = ? AND cs.status = 'sending' ORDER BY cs.position`,
    )
    .bind(id)
    .all<Claimed>();

  const spacing = limits.maxPerSecond > 0 ? Math.ceil(1000 / limits.maxPerSecond) : 1000;
  const replyTo = taggedReplyTo(mailbox.address, c.number);
  const languages = [...byLanguage.keys()];
  let next: number | null = deps.now() + pace.intervalMinutes * MINUTE;
  let stoppedAt = people.length;
  const record = (p: Claimed, sql: string, ...binds: unknown[]) =>
    db.prepare(`UPDATE campaign_sends SET ${sql} WHERE campaign_id = ? AND subscriber_id = ? AND status = 'sending'`).bind(...binds, id, p.subscriber_id).run();

  for (let i = 0; i < people.length; i++) {
    const p = people[i];
    if (i > 0) await deps.sleep(spacing);
    const language = versionFor(languages, p.language, c.default_language);
    const v = byLanguage.get(language)!;
    let unsubscribeUrl: string;
    let mail: ReturnType<typeof renderCampaign>;
    try {
      unsubscribeUrl = await deps.unsubscribeUrl({ subscriberId: p.subscriber_id, listId: p.list_id, campaignId: id });
      const footer = deps.footer(p.language, { listName: p.list_name, senderName: sender.name || sender.email, postalAddress: postal, unsubscribeUrl });
      // Opens recorded: the image (or an invisible one) loads from this person's own address. Otherwise the shared one.
      const uploaded = c.header_image && !/^https?:\/\//i.test(c.header_image) ? c.header_image : undefined;
      const own = c.track_opens ? await deps.openUrl({ campaignId: id, subscriberId: p.subscriber_id, ...(uploaded ? { image: uploaded } : {}) }) : "";
      mail = renderCampaign(
        {
          subject: v.subject,
          preview: v.preview,
          html: v.html,
          text: v.text,
          buttonLabel: v.button_label,
          buttonUrl: v.button_url,
          headerImage: c.header_image && own ? own : headerImageUrl(deps.base, c.id, c.header_image),
          pixel: own,
        },
        { email: p.email, first_name: p.first_name, last_name: p.last_name, fields: parseFields(p.fields) },
        footer,
      );
    } catch (e) {
      // This person's email couldn't be made; it was never sent. Counted as failed, and the others go on.
      await record(p, "status = 'failed', error = ?, language = ?", `could not build: ${String(e)}`.slice(0, 300), language);
      result.failed++;
      continue;
    }
    const out: OutgoingMail = {
      from: { address: sender.email, ...(sender.name ? { name: sender.name } : {}) },
      to: p.email,
      replyTo,
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
      headers: {
        // the delivery service may put its own Message-ID in place of ours: replies are matched by the tagged Reply-To first.
        "Message-ID": `<${p.message_id}>`,
        "List-Unsubscribe": `<${unsubscribeUrl}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        "X-GentleMail-Campaign": `c${c.number}`,
      },
    };
    let r;
    try {
      r = await deps.send(out);
    } catch (e) {
      // We can't know whether it left: never sent again.
      r = { ok: false as const, kind: "unavailable" as const, message: String(e).slice(0, 300) };
    }
    if (r.ok) {
      await record(p, "status = 'sent', provider_id = ?, language = ?, sent_at = ?", r.providerId, language, deps.now());
      result.sent++;
      continue;
    }
    if (r.kind === "rejected") {
      await record(p, "status = 'failed', error = ?, language = ?", r.message.slice(0, 300), language);
      result.failed++;
      continue;
    }
    if (r.kind === "unavailable") {
      // It may have gone out before the answer was lost.
      await record(p, "status = 'unknown', error = ?, language = ?", r.message.slice(0, 300), language);
      result.unknown++;
      next = deps.now() + UNAVAILABLE_WAIT;
    } else if (r.kind === "throttled") {
      // the delivery service refused it before sending: this person waits again, first in line.
      await record(p, BACK_IN_LINE);
      next = deps.now() + THROTTLED_WAIT;
    } else {
      // not_connected: nothing left. This person waits again, and the campaign stops until the delivery service is back.
      await record(p, BACK_IN_LINE);
      await stop(deps, id, "not_connected");
      next = null;
    }
    stoppedAt = i + 1;
    break;
  }
  // People claimed but never handed to the delivery service (the batch stopped early) wait again.
  if (stoppedAt < people.length)
    await db.prepare(`UPDATE campaign_sends SET ${BACK_IN_LINE} WHERE campaign_id = ? AND status = 'sending'`).bind(id).run();

  // Done when nobody is waiting; otherwise the next batch, unless it was paused or cancelled meanwhile.
  const after = await db
    .prepare("SELECT c.status, (SELECT COUNT(*) FROM campaign_sends WHERE campaign_id = c.id AND status IN ('waiting', 'sending')) AS left_ FROM campaigns c WHERE c.id = ?")
    .bind(id)
    .first<{ status: string; left_: number }>();
  if (!after || after.status !== "sending") return { ...result, next: null };
  if (!after.left_) {
    await db.prepare("UPDATE campaigns SET status = 'done', finished_at = ?, next_batch_at = NULL, updated_at = ? WHERE id = ? AND status = 'sending'").bind(deps.now(), deps.now(), id).run();
    return { ...result, next: null };
  }
  if (next !== null) await db.prepare("UPDATE campaigns SET next_batch_at = ? WHERE id = ? AND status = 'sending'").bind(next, id).run();
  return { ...result, next };
}

/** A test send to a few addresses (item 21): the default version, with no one's details, marked as a test. */
export async function testSend(deps: Pick<EngineDeps, "db" | "send" | "footer" | "base">, id: string, to: string[], unsubscribeUrl: string): Promise<
  { ok: false; reason: "missing" | "no_sender" | "no_content" } | { ok: true; results: SendResult[] }
> {
  const { db } = deps;
  const c = await db.prepare("SELECT * FROM campaigns WHERE id = ?").bind(id).first<Campaign>();
  if (!c) return { ok: false as const, reason: "missing" as const };
  const [sender, mailbox, v, postal, list] = await Promise.all([
    c.sender_id ? db.prepare("SELECT email, name FROM senders WHERE id = ? AND status = 'verified'").bind(c.sender_id).first<{ email: string; name: string }>() : null,
    c.reply_mailbox_id ? db.prepare("SELECT address FROM mailboxes WHERE id = ?").bind(c.reply_mailbox_id).first<{ address: string }>() : null,
    db.prepare("SELECT * FROM campaign_versions WHERE campaign_id = ? AND language = ?").bind(id, c.default_language).first<Version>(),
    setting(db, "campaign_postal_address"),
    db.prepare("SELECT l.name FROM campaign_lists cl JOIN lists l ON l.id = cl.list_id WHERE cl.campaign_id = ? ORDER BY l.name LIMIT 1").bind(id).first<{ name: string }>(),
  ]);
  if (!sender) return { ok: false as const, reason: "no_sender" as const };
  if (!v) return { ok: false as const, reason: "no_content" as const };
  const results: SendResult[] = [];
  for (const address of to) {
    try {
    const footer = deps.footer(c.default_language, { listName: list?.name ?? "", senderName: sender.name || sender.email, postalAddress: postal ?? "", unsubscribeUrl });
    const mail = renderCampaign(
      { subject: v.subject, preview: v.preview, html: v.html, text: v.text, buttonLabel: v.button_label, buttonUrl: v.button_url, headerImage: headerImageUrl(deps.base, c.id, c.header_image) },
      { email: address },
      footer,
    );
    results.push(
      await deps.send({
        from: { address: sender.email, ...(sender.name ? { name: sender.name } : {}) },
        to: address,
        ...(mailbox ? { replyTo: taggedReplyTo(mailbox.address, c.number) } : {}),
        subject: `[Test] ${mail.subject}`,
        html: mail.html,
        text: mail.text,
        // No List-Unsubscribe: a test has nobody to unsubscribe, and mail apps would offer it.
        headers: { "X-GentleMail-Campaign": `c${c.number}` },
      }),
    );
    } catch (e) {
      results.push({ ok: false, kind: "unavailable", message: String(e instanceof Error ? e.message : e).slice(0, 300) });
    }
  }
  return { ok: true as const, results };
}
