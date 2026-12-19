/*
 * Replies to campaigns (PRD 16, item 25). Each campaign email has a Message-ID unique to the campaign and the person,
 * and a tagged Reply-To (hello+c42@example.com). A reply is matched by either, only in the campaign's own Reply-To
 * mailbox, and labelled with the campaign and the subscriber. Out-of-office and other automatic replies are labelled
 * too but not counted. No Worker imports: it takes the database, so the tests run it directly.
 */

/**
 * hello+c42@example.com → hello@example.com and campaign 42; team+news+c42@… → team+news@… (the last +c<number>
 * is the tag). Null for any other address.
 */
export function campaignTag(address: string): { base: string; number: number } | null {
  const m = /^([^@\s]+)\+c(\d{1,9})@([^@\s]+)$/i.exec(address.trim());
  return m ? { base: `${m[1]}@${m[3]}`.toLowerCase(), number: Number(m[2]) } : null;
}

/**
 * An automatic answer: Auto-Submitted other than "no" (RFC 3834), Precedence auto_reply, bulk or junk, or the
 * headers out-of-office tools add.
 */
export function isAutoReply(headers: { key: string; value: string }[]): boolean {
  const get = (k: string) => headers.find((h) => h.key.toLowerCase() === k)?.value.trim().toLowerCase() ?? "";
  const auto = get("auto-submitted");
  if (auto && auto !== "no") return true;
  if (/^(auto_reply|auto-reply|bulk|junk|list)$/.test(get("precedence"))) return true;
  return !!(get("x-autoreply") || get("x-autorespond"));
}

export type ReplyMatch = {
  campaignId: string;
  campaignName: string;
  subscriberId: string;
  email: string;
  firstName: string;
  lastName: string;
  /** False when someone else wrote it (a forwarded copy, answered): labelled with the campaign, never counted. */
  fromSubscriber: boolean;
};

/**
 * The campaign and the person a message answers, if any: first by the tag it was sent to and the sender's address, then
 * by the Message-IDs it replies to (ours, or the provider's). Only campaigns whose replies go to this mailbox, and people they were sent to.
 */
export async function matchReply(db: D1Database, m: { mailboxId: string; ids: string[]; number: number | null; from: string }): Promise<ReplyMatch | null> {
  const cols = `c.id AS campaignId, c.name AS campaignName, cs.subscriber_id AS subscriberId, s.email, s.first_name AS firstName, s.last_name AS lastName
    FROM campaign_sends cs JOIN campaigns c ON c.id = cs.campaign_id JOIN subscribers s ON s.id = cs.subscriber_id`;
  // First the tag it was sent to (hello+c42@…), from the person it was sent to.
  if (m.number !== null && m.from) {
    const hit = await db
      .prepare(`SELECT ${cols} WHERE c.number = ? AND c.reply_mailbox_id = ? AND s.email = ? AND cs.status IN ('sent', 'unknown') LIMIT 1`)
      .bind(m.number, m.mailboxId, m.from.trim().toLowerCase())
      .first<Omit<ReplyMatch, "fromSubscriber">>();
    if (hit) return { ...hit, fromSubscriber: true };
  }
  // Accept full provider IDs and older messages whose provider stored only the local part.
  const ids = [...new Set(m.ids.filter(Boolean))].slice(0, 32);
  if (ids.length) {
    const providerIds = [...ids, ...ids.filter(id => /@[a-z0-9.-]*amazonses\.com$/i.test(id)).map(id => id.slice(0,id.lastIndexOf("@")))];
    const marks = (n: number) => Array.from({ length: n }, () => "?").join(", ");
    const hit = await db
      .prepare(`SELECT ${cols} WHERE c.reply_mailbox_id = ? AND (cs.message_id IN (${marks(ids.length)}) OR cs.provider_id IN (${marks(providerIds.length)})) LIMIT 1`)
      .bind(m.mailboxId, ...ids, ...providerIds)
      .first<Omit<ReplyMatch, "fromSubscriber">>();
    if (hit) return { ...hit, fromSubscriber: hit.email.toLowerCase() === m.from.trim().toLowerCase() };
  }
  return null;
}

/**
 * Labels the message with its campaign and subscriber. A person's reply is counted (their first one marks their row);
 * an automatic one isn't. One from someone else (answering a forwarded copy) is labelled with the campaign only, and
 * not counted either. Returns whether it was counted.
 */
export async function recordReply(db: D1Database, messageId: string, match: ReplyMatch, auto: boolean, now: number): Promise<boolean> {
  const label = db
    .prepare("UPDATE messages SET campaign_id = ?, campaign_subscriber_id = ? WHERE id = ?")
    .bind(match.campaignId, match.fromSubscriber ? match.subscriberId : null, messageId);
  if (auto || !match.fromSubscriber) {
    await label.run();
    return false;
  }
  await db.batch([
    label,
    db.prepare("UPDATE campaigns SET replies = replies + 1 WHERE id = ?").bind(match.campaignId),
    db.prepare("UPDATE campaign_sends SET replied_at = COALESCE(replied_at, ?) WHERE campaign_id = ? AND subscriber_id = ?").bind(now, match.campaignId, match.subscriberId),
  ]);
  return true;
}
