import { env } from "cloudflare:workers";
import { normalizeEmail } from "./lists";
import { chunks, now } from "./util";

/*
 * The do-not-send list (PRD 16, phase 0): addresses nothing is sent to, on any list, by any campaign or
 * confirmation email. Filled by Cloudflare's bounce and complaint events and by admins; read before every send.
 */

export type DoNotSendReason = "bounce" | "complaint" | "manual";

/** Which of these addresses are on the list (lowercased). In batches, for D1's 100 bound values. */
export async function blockedAmong(emails: string[]): Promise<Set<string>> {
  const unique = [...new Set(emails.map(normalizeEmail))];
  const blocked = new Set<string>();
  for (const part of chunks(unique)) {
    const { results } = await env.DB.prepare(`SELECT email FROM do_not_send WHERE email IN (${part.map(() => "?").join(", ")})`)
      .bind(...part)
      .all<{ email: string }>();
    for (const r of results) blocked.add(normalizeEmail(r.email));
  }
  return blocked;
}

export const isBlocked = async (email: string) => (await blockedAmong([email])).size > 0;

/** Puts an address on the list; a later reason doesn't replace the first one. */
export const block = (email: string, reason: DoNotSendReason, detail = "") =>
  env.DB.prepare("INSERT INTO do_not_send (email, reason, detail, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(email) DO NOTHING")
    .bind(normalizeEmail(email), reason, detail.slice(0, 500), now())
    .run();

/** Takes an address off the list (an admin, after a bounce that wasn't for good). */
export const unblock = (email: string) => env.DB.prepare("DELETE FROM do_not_send WHERE email = ?").bind(normalizeEmail(email)).run();
