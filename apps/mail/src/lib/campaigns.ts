import { campaignsConfigured } from "./send";
import { env } from "cloudflare:workers";
import { type Pace, type PaceSettings, readPaceSettings } from "./campaign-pace";
import { type Condition, conditionsOf, fieldsOf, kindOf, usable } from "./campaign-conditions";
import { countRecipients } from "./campaign-recipients";
import { copyHeaderImage, isUploadedImage } from "./campaign-image";
import { readyTemplate } from "./campaign-templates";
import { type Locale, isLocale } from "./i18n";
import { newId, now } from "./util";

/*
 * Campaigns (PRD 16, phase 3): what's stored and read. Who may do what is checked by the callers (campaignsOnly,
 * adminOnly, mailbox access).
 */

export type CampaignStatus = "draft" | "scheduled" | "sending" | "paused" | "done" | "cancelled";

export type CampaignRow = {
  id: string;
  number: number;
  name: string;
  sender_id: string | null;
  reply_mailbox_id: string | null;
  default_language: string;
  header_image: string;
  /** 1: each email loads its image from its own address, and the first load is recorded (off by default). */
  track_opens: number;
  status: CampaignStatus;
  batch_size: number | null;
  interval_minutes: number | null;
  scheduled_at: number | null;
  started_at: number | null;
  finished_at: number | null;
  next_batch_at: number | null;
  stopped_reason: string | null;
  replies: number;
  created_by: string | null;
  created_at: number;
  updated_at: number;
};

export type VersionRow = {
  campaign_id: string;
  language: string;
  subject: string;
  preview: string;
  html: string;
  text: string;
  button_label: string;
  button_url: string;
  updated_at: number;
};

/** A campaign can be changed only before it starts. */
export const isEditable = (s: CampaignStatus) => s === "draft";

/* ---------- Instance settings (Campaigns → Settings, admins) ---------- */

const POSTAL = "campaign_postal_address";
const PACE = "campaign_pace";
const LANGUAGE = "campaign_language";

export type CampaignSettings = { postalAddress: string; pace: PaceSettings; language: Locale };

export async function campaignSettings(): Promise<CampaignSettings> {
  const { results } = await env.DB.prepare("SELECT key, value FROM settings WHERE key IN (?, ?, ?)").bind(POSTAL, PACE, LANGUAGE).all<{ key: string; value: string }>();
  const get = (k: string) => results.find((r) => r.key === k)?.value ?? null;
  const language = get(LANGUAGE);
  return { postalAddress: get(POSTAL) ?? "", pace: readPaceSettings(get(PACE)), language: isLocale(language) ? language : "en" };
}

const put = (key: string, value: string) =>
  env.DB.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(key, value);

export async function saveCampaignSettings(s: CampaignSettings) {
  await env.DB.batch([put(POSTAL, s.postalAddress), put(PACE, JSON.stringify(s.pace)), put(LANGUAGE, s.language)]);
}

/* ---------- Reading ---------- */

export const getCampaign = (id: string) => env.DB.prepare("SELECT * FROM campaigns WHERE id = ?").bind(id).first<CampaignRow>();

export async function versionsOf(id: string): Promise<VersionRow[]> {
  const { results } = await env.DB.prepare("SELECT * FROM campaign_versions WHERE campaign_id = ? ORDER BY language").bind(id).all<VersionRow>();
  return results;
}

export async function listIdsOf(id: string): Promise<string[]> {
  const { results } = await env.DB.prepare("SELECT list_id FROM campaign_lists WHERE campaign_id = ?").bind(id).all<{ list_id: string }>();
  return results.map((r) => r.list_id);
}

export const PAGE_SIZE = 25;

export type CampaignListItem = CampaignRow & { subject: string; lists: string; sent: number; total: number };

/** A page of campaigns, the latest changed first, with their default subject, list names and how many were sent. */
export async function listCampaigns(page: number) {
  const total = (await env.DB.prepare("SELECT COUNT(*) AS n FROM campaigns").first<{ n: number }>())?.n ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const at = Math.min(Math.max(1, Math.floor(page) || 1), pages);
  const { results } = await env.DB.prepare(
    `SELECT c.*,
       COALESCE((SELECT v.subject FROM campaign_versions v WHERE v.campaign_id = c.id AND v.language = c.default_language), '') AS subject,
       COALESCE((SELECT group_concat(l.name, ', ') FROM campaign_lists cl JOIN lists l ON l.id = cl.list_id WHERE cl.campaign_id = c.id), '') AS lists,
       (SELECT COUNT(*) FROM campaign_sends s WHERE s.campaign_id = c.id AND s.status = 'sent') AS sent,
       (SELECT COUNT(*) FROM campaign_sends s WHERE s.campaign_id = c.id) AS total
     FROM campaigns c ORDER BY c.updated_at DESC, c.number DESC LIMIT ? OFFSET ?`,
  )
    .bind(PAGE_SIZE, (at - 1) * PAGE_SIZE)
    .all<CampaignListItem>();
  return { rows: results, total, page: at, pages };
}

/** Whether a person may send campaigns from a sender `s`: not from a mailbox's own address unless they can open that mailbox. Binds: admin (1 or 0), user id. */
const MAY_SEND_FROM = `(s.for_mailbox = 0 OR ? = 1 OR EXISTS (
  SELECT 1 FROM mailboxes m JOIN effective_members mm ON mm.mailbox_id = m.id WHERE m.address = s.email COLLATE NOCASE AND mm.user_id = ?))`;

type Who = { id: string; role: string };
const asBinds = (u: Who) => [u.role === "admin" ? 1 : 0, u.id] as const;

/** Senders verified in Cloudflare that this person may use, the only ones a campaign can go out from. */
export async function verifiedSenders(user: Who) {
  const { results } = await env.DB.prepare(`SELECT s.id, s.email, s.name FROM senders s WHERE s.status = 'verified' AND ${MAY_SEND_FROM} ORDER BY s.email`)
    .bind(...asBinds(user))
    .all<{ id: string; email: string; name: string }>();
  return results;
}

/** Whether this person may send from this sender, verified or not. */
export const maySendFrom = async (user: Who, senderId: string) =>
  !!(await env.DB.prepare(`SELECT 1 FROM senders s WHERE s.id = ? AND ${MAY_SEND_FROM}`).bind(senderId, ...asBinds(user)).first());

/* ---------- Writing ---------- */

export type VersionInput = { language: string; subject: string; preview: string; html: string; text: string; buttonLabel: string; buttonUrl: string };

/** A new draft, from nothing or from a ready template. Returns its id. */
export async function createCampaign(input: { name: string; userId: string; language: string; template?: string | null }): Promise<string> {
  const id = newId();
  const t = now();
  const tpl = input.template ? readyTemplate(input.template) : null;
  const saved = input.template && !tpl
    ? await env.DB.prepare("SELECT * FROM campaign_templates WHERE id = ?").bind(input.template).first<{ subject: string; preview: string; html: string; text: string; button_label: string; button_url: string; header_image: string }>()
    : null;
  const v = tpl
    ? { subject: tpl.subject, preview: tpl.preview, html: tpl.html, text: "", button_label: tpl.buttonLabel, button_url: tpl.buttonUrl, header_image: "" }
    : saved ?? { subject: "", preview: "", html: "", text: "", button_label: "", button_url: "", header_image: "" };
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO campaigns (id, number, name, default_language, header_image, created_by, created_at, updated_at)
       SELECT ?, COALESCE(MAX(number), 0) + 1, ?, ?, ?, ?, ?, ? FROM campaigns`,
    // A saved template can only hold an address: uploaded images belong to one campaign.
    ).bind(id, input.name, input.language, isUploadedImage(v.header_image) ? "" : v.header_image, input.userId, t, t),
    env.DB.prepare(
      "INSERT INTO campaign_versions (campaign_id, language, subject, preview, html, text, button_label, button_url, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    ).bind(id, input.language, v.subject, v.preview, v.html, v.text || htmlTextGuess(v.html), v.button_label, v.button_url, t),
  ]);
  return id;
}

/** The plain text of a template's HTML before the composer has written it (paragraphs to lines, tags off). */
const htmlTextGuess = (html: string) =>
  html
    .replace(/<p><br><\/p>/g, "\n")
    .replace(/<\/p>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();

/**
 * A new draft with the same content, lists and settings as this campaign, and its own copy of the header image.
 * Returns its id, or null if the campaign was deleted meanwhile.
 */
export async function duplicateCampaign(id: string, userId: string, name: string): Promise<string | null> {
  const copy = newId();
  const t = now();
  const [made] = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO campaigns (id, number, name, sender_id, reply_mailbox_id, default_language, header_image, track_opens, batch_size, interval_minutes, created_by, created_at, updated_at)
       SELECT ?, (SELECT COALESCE(MAX(number), 0) + 1 FROM campaigns), ?, sender_id, reply_mailbox_id, default_language, header_image, track_opens, batch_size, interval_minutes, ?, ?, ?
       FROM campaigns WHERE id = ?`,
    ).bind(copy, name, userId, t, t, id),
    env.DB.prepare(
      `INSERT INTO campaign_versions (campaign_id, language, subject, preview, html, text, button_label, button_url, updated_at)
       SELECT ?, language, subject, preview, html, text, button_label, button_url, ? FROM campaign_versions
       WHERE campaign_id = ? AND EXISTS (SELECT 1 FROM campaigns WHERE id = ?)`,
    ).bind(copy, t, id, copy),
    env.DB.prepare("INSERT INTO campaign_lists (campaign_id, list_id) SELECT ?, list_id FROM campaign_lists WHERE campaign_id = ? AND EXISTS (SELECT 1 FROM campaigns WHERE id = ?)").bind(
      copy,
      id,
      copy,
    ),
    env.DB.prepare(
      "INSERT INTO campaign_conditions (campaign_id, position, field, operator, value) SELECT ?, position, field, operator, value FROM campaign_conditions WHERE campaign_id = ? AND EXISTS (SELECT 1 FROM campaigns WHERE id = ?)",
    ).bind(copy, id, copy),
  ]);
  if (!made.meta.changes) return null;
  const image = (await env.DB.prepare("SELECT header_image FROM campaigns WHERE id = ?").bind(copy).first<{ header_image: string }>())?.header_image ?? "";
  if (isUploadedImage(image)) await env.DB.prepare("UPDATE campaigns SET header_image = ? WHERE id = ?").bind(await copyHeaderImage(id, copy, image), copy).run();
  return copy;
}

export type CampaignInput = {
  name: string;
  senderId: string | null;
  replyMailboxId: string | null;
  defaultLanguage: string;
  trackOpens: boolean;
  pace: Partial<Pace> | null;
  listIds: string[];
  /** Only people matching all of these (PRD 19). */
  conditions: Condition[];
  versions: VersionInput[];
};

/**
 * Saves a draft as a whole: its settings, lists and versions (a language left out is removed). Only drafts change.
 * The header image isn't part of it: it's uploaded and removed on its own (setHeaderImage).
 */
export async function saveCampaign(id: string, c: CampaignInput): Promise<boolean> {
  const t = now();
  const langs = JSON.stringify(c.versions.map((v) => v.language));
  const r = await env.DB.batch([
    env.DB.prepare(
      `UPDATE campaigns SET name = ?, sender_id = ?, reply_mailbox_id = ?, default_language = ?, track_opens = ?, batch_size = ?, interval_minutes = ?, updated_at = ?
       WHERE id = ? AND status = 'draft'`,
    ).bind(c.name, c.senderId, c.replyMailboxId, c.defaultLanguage, c.trackOpens ? 1 : 0, c.pace?.batchSize ?? null, c.pace?.intervalMinutes ?? null, t, id),
    // The rest only if that draft is still a draft (the first statement changed it).
    env.DB.prepare("DELETE FROM campaign_lists WHERE campaign_id = ? AND (SELECT status FROM campaigns WHERE id = ?) = 'draft'").bind(id, id),
    env.DB.prepare(
      `INSERT INTO campaign_lists (campaign_id, list_id) SELECT ?, l.id FROM lists l
       WHERE l.id IN (SELECT value FROM json_each(?)) AND (SELECT status FROM campaigns WHERE id = ?) = 'draft'`,
    ).bind(id, JSON.stringify(c.listIds), id),
    env.DB.prepare("DELETE FROM campaign_conditions WHERE campaign_id = ? AND (SELECT status FROM campaigns WHERE id = ?) = 'draft'").bind(id, id),
    ...c.conditions.map((k, i) =>
      env.DB.prepare(
        "INSERT INTO campaign_conditions (campaign_id, position, field, operator, value) SELECT ?, ?, ?, ?, ? WHERE (SELECT status FROM campaigns WHERE id = ?) = 'draft'",
      ).bind(id, i, k.field, k.op, JSON.stringify(k.value), id),
    ),
    env.DB.prepare(
      "DELETE FROM campaign_versions WHERE campaign_id = ? AND language NOT IN (SELECT value FROM json_each(?)) AND (SELECT status FROM campaigns WHERE id = ?) = 'draft'",
    ).bind(id, langs, id),
    ...c.versions.map((v) =>
      env.DB.prepare(
        `INSERT INTO campaign_versions (campaign_id, language, subject, preview, html, text, button_label, button_url, updated_at)
         SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE (SELECT status FROM campaigns WHERE id = ?) = 'draft'
         ON CONFLICT (campaign_id, language) DO UPDATE SET subject = excluded.subject, preview = excluded.preview, html = excluded.html,
           text = excluded.text, button_label = excluded.button_label, button_url = excluded.button_url, updated_at = excluded.updated_at`,
      ).bind(id, v.language, v.subject, v.preview, v.html, v.text, v.buttonLabel, v.buttonUrl, t, id),
    ),
  ]);
  return r[0].meta.changes > 0;
}

/**
 * Records a draft's new header image (an uploaded image's id, or '' for none), if the image is still the one the
 * caller saw. False when the campaign started meanwhile or someone else changed its image.
 */
export async function setHeaderImage(id: string, from: string, to: string): Promise<boolean> {
  const r = await env.DB.prepare("UPDATE campaigns SET header_image = ?, updated_at = ? WHERE id = ? AND status = 'draft' AND header_image = ?").bind(to, now(), id, from).run();
  return r.meta.changes > 0;
}

/** Deletes a campaign that isn't going out. Replies already received stay in their mailbox, unlabelled. */
export async function deleteCampaign(id: string): Promise<boolean> {
  const r = await env.DB.batch([
    env.DB.prepare("UPDATE messages SET campaign_id = NULL, campaign_subscriber_id = NULL WHERE campaign_id = ? AND (SELECT status FROM campaigns WHERE id = ?) NOT IN ('sending', 'scheduled', 'paused')").bind(id, id),
    env.DB.prepare("DELETE FROM campaigns WHERE id = ? AND status NOT IN ('sending', 'scheduled', 'paused')").bind(id),
  ]);
  return r[1].meta.changes > 0;
}

/* ---------- Before sending ---------- */

export type SendProblem =
  | "no_lists"
  | "no_recipients"
  /** People are on the lists, but none matches the conditions. */
  | "no_match"
  /** A condition on a field of these lists has no value, or one that doesn't fit (it would be ignored: more people). */
  | "condition_incomplete"
  /** A condition on a field none of these lists has any more (a list unticked, a field deleted). */
  | "condition_field_gone"
  | "no_sender"
  | "no_reply"
  | "no_subject"
  | "no_content"
  | "no_delivery"
  | "no_postal_address";

/** What stops this campaign from being sent, in the order to fix it. Empty when it's ready. */
export async function sendProblems(c: CampaignRow, settings?: CampaignSettings): Promise<{ problems: SendProblem[]; recipients: number }> {
  const [listIds, conditions, versions, s, sender, reply] = await Promise.all([
    listIdsOf(c.id),
    conditionsOf(env.DB, c.id),
    versionsOf(c.id),
    settings ?? campaignSettings(),
    c.sender_id ? env.DB.prepare("SELECT 1 AS ok FROM senders WHERE id = ? AND status = 'verified'").bind(c.sender_id).first() : null,
    c.reply_mailbox_id ? env.DB.prepare("SELECT 1 AS ok FROM mailboxes WHERE id = ?").bind(c.reply_mailbox_id).first() : null,
  ]);
  const recipients = await countRecipients(env.DB, listIds, conditions);
  const fields = conditions.length ? await fieldsOf(env.DB, listIds) : [];
  const problems: SendProblem[] = [];
  if (!listIds.length) problems.push("no_lists");
  else if (!recipients) {
    const narrowed = conditions.some((k) => usable(k, fields));
    problems.push(narrowed && (await countRecipients(env.DB, listIds)) ? "no_match" : "no_recipients");
  }
  // A condition that can't be used would be left out, and the campaign would reach more people than meant: half
  // written, or on a field these lists don't have any more, it stops the send until it's fixed or removed.
  if (conditions.some((k) => kindOf(k.field, fields) && !usable(k, fields))) problems.push("condition_incomplete");
  if (conditions.some((k) => !kindOf(k.field, fields))) problems.push("condition_field_gone");
  if (!sender) problems.push("no_sender");
  if (!reply) problems.push("no_reply");
  if (!versions.length || versions.some((v) => !v.subject.trim())) problems.push("no_subject");
  if (!versions.length || versions.some((v) => !v.text.trim() && !/<img\b/i.test(v.html))) problems.push("no_content");
  if (!s.postalAddress.trim()) problems.push("no_postal_address");
  if (!campaignsConfigured()) problems.push("no_delivery");
  return { problems, recipients };
}

/* ---------- Progress (item 24) ---------- */

export type Progress = {
  total: number;
  waiting: number;
  sent: number;
  failed: number;
  skipped: number;
  unknown: number;
  cancelled: number;
  /** People who left the list they got it from after it started. */
  unsubscribed: number;
  /** Per version: how many were sent, of how many it goes to. */
  languages: { language: string; sent: number; total: number }[];
};

/** Where a campaign stands: who got it, who didn't and why, by language. Three queries, whatever its size. */
export async function campaignProgress(c: CampaignRow): Promise<Progress> {
  const versions = JSON.stringify((await versionsOf(c.id)).map((v) => v.language));
  const [byStatus, byLanguage, left] = await env.DB.batch([
    env.DB.prepare("SELECT status, COUNT(*) AS n FROM campaign_sends WHERE campaign_id = ? GROUP BY status").bind(c.id),
    // The version each person gets: theirs if it was written, the default otherwise (or the one they were sent).
    env.DB.prepare(
      `SELECT COALESCE(cs.language, CASE WHEN s.language IN (SELECT value FROM json_each(?)) THEN s.language ELSE ? END) AS language,
         SUM(cs.status = 'sent') AS sent, COUNT(*) AS total
       FROM campaign_sends cs JOIN subscribers s ON s.id = cs.subscriber_id
       WHERE cs.campaign_id = ? AND cs.status NOT IN ('skipped', 'cancelled') GROUP BY 1 ORDER BY 1`,
    ).bind(versions, c.default_language, c.id),
    env.DB.prepare(
      `SELECT COUNT(*) AS n FROM campaign_sends cs JOIN list_members lm ON lm.subscriber_id = cs.subscriber_id AND lm.list_id = cs.list_id
       WHERE cs.campaign_id = ? AND lm.status = 'unsubscribed' AND lm.left_at >= ?`,
    ).bind(c.id, c.started_at ?? 0),
  ]);
  const n = (s: string) => (byStatus.results as { status: string; n: number }[]).find((r) => r.status === s)?.n ?? 0;
  const statuses = ["waiting", "sending", "sent", "failed", "skipped", "unknown", "cancelled"];
  return {
    total: statuses.reduce((a, s) => a + n(s), 0),
    waiting: n("waiting") + n("sending"),
    sent: n("sent"),
    failed: n("failed"),
    skipped: n("skipped"),
    unknown: n("unknown"),
    cancelled: n("cancelled"),
    unsubscribed: (left.results[0] as { n: number } | undefined)?.n ?? 0,
    languages: (byLanguage.results as { language: string; sent: number; total: number }[]).map((r) => ({ language: r.language, sent: r.sent ?? 0, total: r.total })),
  };
}

/** The latest replies to a campaign, in the mailboxes this person can open. */
export async function latestReplies(c: CampaignRow, mailboxIds: string[], limit = 10) {
  if (!mailboxIds.length) return [];
  const { results } = await env.DB.prepare(
    `SELECT m.id, m.mailbox_id, m.thread_id, m.folder, m.subject, m.date, m.from_addr, m.from_name, s.first_name, s.last_name
     FROM messages m LEFT JOIN subscribers s ON s.id = m.campaign_subscriber_id
     WHERE m.campaign_id = ? AND m.mailbox_id IN (SELECT value FROM json_each(?)) AND m.folder != 'trash'
     ORDER BY m.date DESC LIMIT ?`,
  )
    .bind(c.id, JSON.stringify(mailboxIds), limit)
    .all<{ id: string; mailbox_id: string; thread_id: string; folder: string; subject: string; date: number; from_addr: string; from_name: string; first_name: string | null; last_name: string | null }>();
  return results;
}
