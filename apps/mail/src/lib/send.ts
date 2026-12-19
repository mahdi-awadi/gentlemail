import { env } from "cloudflare:workers";
import { isBlocked } from "@/lib/do-not-send";

export type OutgoingMail = {
  from: { address: string; name?: string };
  to: string;
  /** Where replies go: for a campaign, its Reply-To mailbox (tagged, hello+c42@…). */
  replyTo?: string;
  subject: string;
  html: string;
  text: string;
  /** Our own headers: List-Unsubscribe, List-Unsubscribe-Post, Message-ID… */
  headers?: Record<string, string>;
};

export type SendResult =
  | { ok: true; providerId: string }
  /** throttled: try later; rejected: this address or message won't go; unavailable: Cloudflare or the network failed; not_connected: no Cloudflare or no verified sender. */
  | { ok: false; kind: "throttled" | "rejected" | "unavailable" | "not_connected"; message: string };

export type Send = (mail: OutgoingMail) => Promise<SendResult>;

const delivery = () => (env as typeof env & { CAMPAIGN_DELIVERY?: Fetcher }).CAMPAIGN_DELIVERY;
export const campaignsConfigured = () => !!delivery();

export const sendCampaign: Send = async (mail) => {
  const service = delivery();
  if (!service) return { ok: false, kind: "not_connected", message: "Campaign delivery is not configured" };
  if (await isBlocked(mail.to)) return { ok: false, kind: "rejected", message: "Address blocked" };
  try {
    const response = await service.fetch("https://campaign.internal/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(mail),
      redirect: "manual",
    });
    if (response.ok) return { ok: true, providerId: response.headers.get("X-Message-ID") || "" };
    const kind =
      response.status === 429
        ? "throttled"
        : response.status === 422
          ? "rejected"
          : [401, 403, 404].includes(response.status)
            ? "not_connected"
            : "unavailable";
    return { ok: false, kind, message: `Delivery service returned ${response.status}` };
  } catch {
    return { ok: false, kind: "unavailable", message: "Delivery service unavailable" };
  }
};

export const sendConfirmation: Send = async (mail) => {
  if (await isBlocked(mail.to)) return { ok: false, kind: "rejected", message: "Address blocked" };
  const active = await env.DB.prepare(
    `SELECT 1 FROM mailboxes m JOIN domains d
    ON d.name = substr(m.address, instr(m.address,'@')+1) COLLATE NOCASE
    WHERE m.address = ? COLLATE NOCASE AND m.active AND d.active`,
  )
    .bind(mail.from.address)
    .first();
  if (!active) return { ok: false, kind: "not_connected", message: "Select an active mailbox" };
  try {
    const result = await env.EMAIL.send({
      from: { email: mail.from.address, name: mail.from.name || mail.from.address },
      to: mail.to,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
      replyTo: mail.replyTo,
      headers: mail.headers,
    });
    return { ok: true, providerId: result.messageId ?? "" };
  } catch (e) {
    const message = e instanceof Error ? e.message : "Delivery failed";
    return { ok: false, kind: /rate limit|quota/i.test(message) ? "throttled" : "unavailable", message };
  }
};
