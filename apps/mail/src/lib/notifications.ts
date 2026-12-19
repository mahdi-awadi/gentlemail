import { env } from "cloudflare:workers";
import { msg } from "@lingui/core/macro";
import type { MessageRow } from "./db";
import { createI18n, isLocale } from "./i18n";
import { type PushSubscriptionKeys, sendPush, savedVapidKeys } from "./webpush";
import { now } from "./util";

/*
 * Notifications on phones and computers. When a message reaches an inbox, everyone who can open
 * that mailbox and has a device set up is told, unless their rules for it say otherwise.
 *
 * Rules, per person and mailbox: every message, only important ones, or none. Important means
 * from a sender on their list, a word of their list in the subject, or a reply in a conversation
 * the mailbox wrote in. A muted conversation never notifies. Quiet hours (per person, in their
 * time zone) hold back everything but important mail. Spam never notifies.
 */

export type NotifyMode = "all" | "important" | "none";
export const NOTIFY_MODES: NotifyMode[] = ["all", "important", "none"];

export type NotificationPrefs = { preview: boolean; quietStart: number | null; quietEnd: number | null; timeZone: string | null };
export type NotificationRule = { mode: NotifyMode; senders: string[]; keywords: string[]; replies: boolean };

export const DEFAULT_PREFS: NotificationPrefs = { preview: true, quietStart: null, quietEnd: null, timeZone: null };
export const DEFAULT_RULE: NotificationRule = { mode: "all", senders: [], keywords: [], replies: true };
/**
 * An admin can open every mailbox, but on a server with many domains that's every tenant's mail. So an
 * admin is only told about mailboxes they're a member of, unless they choose otherwise for one.
 */
export const NOT_MEMBER_RULE: NotificationRule = { ...DEFAULT_RULE, mode: "none" };
export const defaultRule = (member: boolean) => (member ? DEFAULT_RULE : NOT_MEMBER_RULE);

/** Lines of a list field: trimmed, lower case, no blanks or repeats, 100 at most. */
export const listLines = (s: string) => [...new Set(s.split(/[\n,;]+/).map((l) => l.trim().toLowerCase()).filter(Boolean))].slice(0, 100);

/** A sender line matches a full address (jane@example.com) or a whole domain (@example.com, or example.com). */
export function senderMatches(line: string, from: string) {
  const f = from.toLowerCase();
  if (line.startsWith("@")) return f.endsWith(line);
  if (!line.includes("@")) return f.endsWith(`@${line}`) || f.endsWith(`.${line}`);
  return f === line;
}

/** Why a message is important for this rule, or null. */
export function importantBecause(
  rule: NotificationRule,
  m: { from: string; subject: string; isReply: boolean },
): "sender" | "keyword" | "reply" | null {
  if (rule.senders.some((s) => senderMatches(s, m.from))) return "sender";
  const subject = m.subject.toLowerCase();
  if (rule.keywords.some((k) => subject.includes(k))) return "keyword";
  if (rule.replies && m.isReply) return "reply";
  return null;
}

/** Minutes after midnight in `timeZone` (UTC when it's missing or unknown). */
export function minutesIn(timeZone: string | null, at: number) {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-GB", { timeZone: timeZone || "UTC", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at);
  } catch {
    parts = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at);
  }
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return n("hour") * 60 + n("minute");
}

/** Within quiet hours: start included, end excluded; a range that crosses midnight (22:00 to 07:00) works. */
export function inQuietHours(prefs: NotificationPrefs, at: number) {
  const { quietStart: s, quietEnd: e } = prefs;
  if (s === null || e === null || s === e) return false;
  const m = minutesIn(prefs.timeZone, at);
  return s < e ? m >= s && m < e : m >= s || m < e;
}

/**
 * Whether one person is told about one message, and how loudly. Pure: the caller loads the data.
 * Important mail during quiet hours still notifies; everything else waits until the person looks.
 */
export function decide(
  rule: NotificationRule,
  prefs: NotificationPrefs,
  m: { from: string; subject: string; isReply: boolean; muted: boolean; at: number },
): { notify: false } | { notify: true; important: boolean } {
  if (m.muted || rule.mode === "none") return { notify: false };
  const important = importantBecause(rule, m) !== null;
  if (rule.mode === "important" && !important) return { notify: false };
  if (!important && inQuietHours(prefs, m.at)) return { notify: false };
  return { notify: true, important };
}

/* ---------- Reading and saving settings ---------- */

type PrefsRow = { preview: number; quiet_start: number | null; quiet_end: number | null; time_zone: string | null };
type RuleRow = { mailbox_id: string; mode: NotifyMode; senders: string; keywords: string; replies: number };

const prefsFrom = (r: PrefsRow | null): NotificationPrefs =>
  r ? { preview: !!r.preview, quietStart: r.quiet_start, quietEnd: r.quiet_end, timeZone: r.time_zone } : DEFAULT_PREFS;
const ruleFrom = (r: RuleRow | undefined | null): NotificationRule =>
  r ? { mode: r.mode, senders: listLines(r.senders), keywords: listLines(r.keywords), replies: !!r.replies } : DEFAULT_RULE;

export async function getPrefs(userId: string) {
  return prefsFrom(await env.DB.prepare("SELECT * FROM notification_prefs WHERE user_id = ?").bind(userId).first<PrefsRow>());
}

export async function savePrefs(userId: string, p: NotificationPrefs) {
  await env.DB.prepare(
    `INSERT INTO notification_prefs (user_id, preview, quiet_start, quiet_end, time_zone, updated_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET preview = excluded.preview, quiet_start = excluded.quiet_start, quiet_end = excluded.quiet_end,
       time_zone = excluded.time_zone, updated_at = excluded.updated_at`,
  )
    .bind(userId, p.preview ? 1 : 0, p.quietStart, p.quietEnd, p.timeZone, now())
    .run();
}

/** This person's rules, by mailbox id; mailboxes without a row have the default. */
export async function getRules(userId: string): Promise<Map<string, NotificationRule>> {
  const { results } = await env.DB.prepare("SELECT * FROM notification_rules WHERE user_id = ?").bind(userId).all<RuleRow>();
  return new Map(results.map((r) => [r.mailbox_id, ruleFrom(r)]));
}

export async function saveRule(userId: string, mailboxId: string, r: NotificationRule) {
  await env.DB.prepare(
    `INSERT INTO notification_rules (user_id, mailbox_id, mode, senders, keywords, replies, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, mailbox_id) DO UPDATE SET mode = excluded.mode, senders = excluded.senders, keywords = excluded.keywords,
       replies = excluded.replies, updated_at = excluded.updated_at`,
  )
    .bind(userId, mailboxId, r.mode, r.senders.join("\n"), r.keywords.join("\n"), r.replies ? 1 : 0, now())
    .run();
}

/** Whether one person muted this conversation. False until the notifications migration is applied, so conversations still open. */
export async function isThreadMuted(userId: string, mailboxId: string, threadId: string) {
  try {
    return !!(await env.DB.prepare("SELECT 1 FROM muted_threads WHERE user_id = ? AND mailbox_id = ? AND thread_id = ?")
      .bind(userId, mailboxId, threadId)
      .first());
  } catch (e) {
    if (/no such table/i.test(String(e))) return false;
    throw e;
  }
}

/**
 * Removes every device of this person: their password or two-step was reset, so a lost or stolen phone stops
 * showing their mail. Each browser unsubscribes on its next visit (the device is unknown). Nothing to do before the
 * notifications migration is applied.
 */
export async function forgetAllDevices(userId: string) {
  try {
    await env.DB.prepare("DELETE FROM push_subscriptions WHERE user_id = ?").bind(userId).run();
  } catch (e) {
    if (!/no such table/i.test(String(e))) throw e;
  }
}

export async function setThreadMuted(userId: string, mailboxId: string, threadId: string, muted: boolean) {
  await (muted
    ? env.DB.prepare("INSERT INTO muted_threads (user_id, mailbox_id, thread_id, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING").bind(
        userId,
        mailboxId,
        threadId,
        now(),
      )
    : env.DB.prepare("DELETE FROM muted_threads WHERE user_id = ? AND mailbox_id = ? AND thread_id = ?").bind(userId, mailboxId, threadId)
  ).run();
}

/* ---------- Devices ---------- */

export type DeviceRow = {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  label: string;
  active: number;
  created_at: number;
  last_sent_at: number | null;
  last_error: string | null;
};

export async function listDevices(userId: string) {
  return (await env.DB.prepare("SELECT * FROM push_subscriptions WHERE user_id = ? ORDER BY created_at DESC").bind(userId).all<DeviceRow>()).results;
}

/**
 * A short name for a device from its user agent: "Chrome · Android", "Safari · iPhone". Only names of
 * browsers and systems, never a word in a language: "" when neither is known (the page shows a
 * translated "Browser").
 */
export function deviceLabel(ua: string) {
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\/|Opera/.test(ua)
      ? "Opera"
      : /SamsungBrowser/.test(ua)
        ? "Samsung Internet"
        : /Firefox\/|FxiOS/.test(ua)
          ? "Firefox"
          : /Chrome\/|CriOS/.test(ua)
            ? "Chrome"
            : /Safari\//.test(ua)
              ? "Safari"
              : "";
  const os = /iPhone/.test(ua)
    ? "iPhone"
    : /iPad/.test(ua)
      ? "iPad"
      : /Android/.test(ua)
        ? "Android"
        : /Windows/.test(ua)
          ? "Windows"
          : /Mac OS X|Macintosh/.test(ua)
            ? "Mac"
            : /CrOS/.test(ua)
              ? "ChromeOS"
              : /Linux/.test(ua)
                ? "Linux"
                : "";
  return [browser, os].filter(Boolean).join(" · ");
}

/**
 * Turning notifications on (the person pressed the button on this device): saves it, or moves an
 * existing one (same endpoint) to this person. The only way a device is added.
 */
export async function saveDevice(userId: string, sub: PushSubscriptionKeys, label: string) {
  const id = crypto.randomUUID();
  await env.DB.prepare(
    `INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, label, active, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?)
     ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
       label = excluded.label, last_error = NULL`,
  )
    .bind(id, userId, sub.endpoint, sub.p256dh, sub.auth, label.slice(0, 80), now())
    .run();
  return (await env.DB.prepare("SELECT id FROM push_subscriptions WHERE endpoint = ?").bind(sub.endpoint).first<{ id: string }>())!.id;
}

export type DeviceState = { status: "ok"; id: string } | { status: "stale"; id: string } | { status: "unknown" };

/**
 * Whether the server has this browser's subscription for this person, and with the browser's current
 * keys. Only reads: a device is added or updated by turning notifications on, never by a visit.
 */
export async function deviceState(userId: string, sub: PushSubscriptionKeys): Promise<DeviceState> {
  const row = await env.DB.prepare("SELECT id, p256dh, auth FROM push_subscriptions WHERE endpoint = ? AND user_id = ?")
    .bind(sub.endpoint, userId)
    .first<{ id: string; p256dh: string; auth: string }>();
  if (!row) return { status: "unknown" };
  return row.p256dh === sub.p256dh && row.auth === sub.auth ? { status: "ok", id: row.id } : { status: "stale", id: row.id };
}

/** Signing out on a device: its subscription for this person is forgotten. */
export async function forgetDevice(userId: string, endpoint: string) {
  await env.DB.prepare("DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?").bind(endpoint, userId).run();
}

/* ---------- Sending ---------- */

/** What the service worker gets (public/sw.js). Kept small: push services take 4 KB at most. */
export type PushPayload = {
  title: string;
  body: string;
  url: string;
  /** One notification per conversation: a new message replaces the last one of its thread. */
  tag: string;
  /** Inbox unread messages across this person's mailboxes, for the app icon's badge. */
  badge?: number;
  /** Ring even in a quiet moment (important mail). */
  important?: boolean;
  test?: boolean;
};

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

const T = {
  newIn: msg({ id: "notify.new_in", message: "New message in {mailbox}" }),
  noSubject: msg({ id: "common.no_subject", message: "(no subject)" }),
  testTitle: msg({ id: "notify.test_title", message: "Notifications are on" }),
  testBody: msg({ id: "notify.test_body", message: "New mail will show here on this device." }),
};

/** The text of one notification, in the person's language. */
export function notificationText(
  language: string | null,
  preview: boolean,
  m: { fromName: string; fromAddr: string; subject: string; snippet: string; mailbox: string },
) {
  const i18n = createI18n(isLocale(language) ? language : "en");
  if (!preview) return { title: i18n._({ ...T.newIn, values: { mailbox: m.mailbox } }), body: "" };
  const subject = m.subject && m.subject !== "(no subject)" ? m.subject : i18n._(T.noSubject);
  return {
    title: clip(m.fromName || m.fromAddr, 80),
    body: clip(m.snippet ? `${subject}\n${m.snippet}` : subject, 240),
  };
}

export function testText(language: string | null) {
  const i18n = createI18n(isLocale(language) ? language : "en");
  return { title: i18n._(T.testTitle), body: i18n._(T.testBody) };
}

/**
 * Sends one payload to each device; forgets those the browser dropped, notes errors on the others. The
 * outcomes are written in one batch at the end.
 */
/**
 * How many devices one message may wake, and how many pushes go out at once. Each push is a request from the
 * Worker, which has a limit per invocation (the email handler also makes its own): past the cap the rest are
 * skipped and logged, and the outcomes of those sent are always saved.
 */
const MAX_PUSHES = 200;
const AT_ONCE = 6;

async function deliver(items: { device: DeviceRow; payload: PushPayload; important: boolean }[]) {
  const keys = await savedVapidKeys();
  if (!keys || !items.length) return { sent: 0, failed: items.length };
  if (items.length > MAX_PUSHES) console.warn("push: too many devices for one message, skipped", items.length - MAX_PUSHES);
  const at = now();
  const send = async ({ device: d, payload, important }: (typeof items)[number]) => {
    try {
      const r = await sendPush(d, payload, keys, { urgency: important ? "high" : "normal", topic: payload.tag.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32) });
      if (r.ok) return { ok: true, write: env.DB.prepare("UPDATE push_subscriptions SET last_sent_at = ?, last_error = NULL WHERE id = ?").bind(at, d.id) };
      if (r.gone) {
        console.warn("push subscription gone", r.status, r.error);
        return { ok: false, write: env.DB.prepare("DELETE FROM push_subscriptions WHERE id = ?").bind(d.id) };
      }
      console.error("push failed", r.status, r.error);
      return { ok: false, write: env.DB.prepare("UPDATE push_subscriptions SET last_error = ? WHERE id = ?").bind(r.error.slice(0, 300), d.id) };
    } catch (e) {
      // Out of requests or time, or the push service unreachable: noted on the device, the rest still go.
      console.error("push failed", e);
      return { ok: false, write: env.DB.prepare("UPDATE push_subscriptions SET last_error = ? WHERE id = ?").bind(String(e).slice(0, 300), d.id) };
    }
  };
  const outcomes: Awaited<ReturnType<typeof send>>[] = [];
  const todo = items.slice(0, MAX_PUSHES);
  for (let i = 0; i < todo.length; i += AT_ONCE) outcomes.push(...(await Promise.all(todo.slice(i, i + AT_ONCE).map(send))));
  if (outcomes.length) await env.DB.batch(outcomes.map((o) => o.write));
  const sent = outcomes.filter((o) => o.ok).length;
  return { sent, failed: items.length - sent };
}

/** Sends the same payload to some of one person's devices (the test notification). */
export async function pushToDevices(devices: DeviceRow[], payload: PushPayload, important = false) {
  return deliver(devices.map((device) => ({ device, payload, important })));
}

type Recipient = PrefsRow &
  Omit<RuleRow, "mailbox_id" | "mode"> & { id: string; role: string; language: string | null; mode: NotifyMode | null; muted: number; member: number };

/**
 * After a message reached an inbox: tell everyone who should be told. A fixed number of queries
 * whatever the number of people: the message, who is concerned (with their settings, rule and mute in
 * one query), their devices, their unread counts, then one batch of delivery outcomes. Never throws into
 * mail delivery.
 */
export async function notifyNewMessage(messageId: string) {
  if (!(await savedVapidKeys())) return; // Nobody has turned notifications on yet.
  const msgRow = await env.DB.prepare(
    "SELECT m.*, b.address AS mailbox_address FROM messages m JOIN mailboxes b ON b.id = m.mailbox_id WHERE m.id = ?",
  )
    .bind(messageId)
    .first<MessageRow & { mailbox_address: string }>();
  if (!msgRow || msgRow.folder !== "inbox") return;

  // Members of the mailbox, and admins who chose to be told about it, with a device turned on.
  const { results: people } = await env.DB.prepare(
    `SELECT u.id, u.role, u.language,
            p.preview, p.quiet_start, p.quiet_end, p.time_zone,
            r.mode, r.senders, r.keywords, r.replies,
            (mt.thread_id IS NOT NULL) AS muted, (mm.user_id IS NOT NULL) AS member
     FROM users u
     LEFT JOIN effective_members mm ON mm.user_id = u.id AND mm.mailbox_id = ?1
     LEFT JOIN notification_rules r ON r.user_id = u.id AND r.mailbox_id = ?1
     LEFT JOIN notification_prefs p ON p.user_id = u.id
     LEFT JOIN muted_threads mt ON mt.user_id = u.id AND mt.mailbox_id = ?1 AND mt.thread_id = ?2
     WHERE EXISTS (SELECT 1 FROM push_subscriptions s WHERE s.user_id = u.id AND s.active = 1)
       AND (mm.user_id IS NOT NULL OR (u.role = 'admin' AND r.mode IS NOT NULL AND r.mode != 'none'))`,
  )
    .bind(msgRow.mailbox_id, msgRow.thread_id)
    .all<Recipient>();
  if (!people.length) return;

  // A reply in a conversation this mailbox wrote in.
  const isReply = !!(await env.DB.prepare("SELECT 1 FROM messages WHERE thread_id = ? AND mailbox_id = ? AND direction = 'out' LIMIT 1")
    .bind(msgRow.thread_id, msgRow.mailbox_id)
    .first());
  const at = now();

  const told = people.flatMap((p) => {
    const prefs = p.preview === null ? DEFAULT_PREFS : prefsFrom(p);
    const rule = p.mode === null ? defaultRule(!!p.member) : ruleFrom({ ...p, mailbox_id: msgRow.mailbox_id, mode: p.mode });
    const verdict = decide(rule, prefs, { from: msgRow.from_addr, subject: msgRow.subject, isReply, muted: !!p.muted, at });
    return verdict.notify ? [{ person: p, prefs, important: verdict.important }] : [];
  });
  if (!told.length) return;
  const ids = JSON.stringify(told.map((x) => x.person.id));

  const [{ results: devices }, unread] = await Promise.all([
    env.DB.prepare("SELECT * FROM push_subscriptions WHERE active = 1 AND user_id IN (SELECT value FROM json_each(?))").bind(ids).all<DeviceRow>(),
    unreadCounts(ids, told.some((x) => x.person.role === "admin")),
  ]);

  const items = told.flatMap(({ person, prefs, important }) => {
    const payload: PushPayload = {
      ...notificationText(person.language, prefs.preview, {
        fromName: msgRow.from_name,
        fromAddr: msgRow.from_addr,
        subject: msgRow.subject,
        snippet: msgRow.snippet,
        mailbox: msgRow.mailbox_address,
      }),
      // A path, not a full address: the service worker opens it on the webmail's own origin,
      // whatever PUBLIC_URL says (a wrong one would make the tap do nothing).
      url: `/mb/${msgRow.mailbox_id}/thread/${msgRow.thread_id}`,
      tag: `thread-${msgRow.thread_id}`,
      badge: person.role === "admin" ? unread.admin : (unread.members.get(person.id) ?? 0),
      important,
    };
    return devices.filter((d) => d.user_id === person.id).map((device) => ({ device, payload, important }));
  });
  await deliver(items);
}

/**
 * Inbox unread messages across the mailboxes each person can open, for the app icon's badge: every
 * mailbox for an admin (one count shared by all of them), the ones they're a member of otherwise.
 */
async function unreadCounts(ids: string, anyAdmin: boolean) {
  const [members, admin] = await Promise.all([
    env.DB.prepare(
      `SELECT mm.user_id, COUNT(x.id) AS n FROM effective_members mm
       LEFT JOIN messages x ON x.mailbox_id = mm.mailbox_id AND x.folder = 'inbox' AND x.is_read = 0
       WHERE mm.user_id IN (SELECT value FROM json_each(?)) GROUP BY mm.user_id`,
    )
      .bind(ids)
      .all<{ user_id: string; n: number }>(),
    anyAdmin ? env.DB.prepare("SELECT COUNT(*) AS n FROM messages WHERE folder = 'inbox' AND is_read = 0").first<{ n: number }>() : null,
  ]);
  return { members: new Map(members.results.map((r) => [r.user_id, r.n])), admin: admin?.n ?? 0 };
}
