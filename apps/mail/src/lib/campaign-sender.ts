import { DurableObject, env } from "cloudflare:workers";
import { type EngineDeps, runBatch } from "./campaign-engine";
import { campaignFooter } from "./campaign-footer";
import { openUrl, unsubscribeUrl } from "./list-links";
import { campaignsConfigured, sendCampaign } from "./send";
import { publicUrl } from "./webhooks";

/** What the engine needs, in the Worker. */
export function engineDeps(): EngineDeps {
  return {
    db: env.DB,
    send: sendCampaign,
    now: () => Date.now(),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    base: publicUrl(),
    openUrl: (c) => openUrl(publicUrl(), c),
    unsubscribeUrl: (c) => unsubscribeUrl(publicUrl(), c),
    footer: campaignFooter,
    limits: async () => campaignsConfigured() ? { maxPerSecond: 1, remaining24h: Number.MAX_SAFE_INTEGER } : null,
  };
}

export class CampaignSender extends DurableObject<Env> {
  /** Starts (or resumes) sending at `at`: its first batch then. */
  async schedule(campaignId: string, at: number) {
    await this.ctx.storage.put("campaign", campaignId);
    await this.ctx.storage.setAlarm(at);
  }

  /** Sets the alarm only if none is set: the cron's sweep (rearmCampaigns) uses it, so it never moves a batch. */
  async wake(campaignId: string, at: number) {
    if ((await this.ctx.storage.getAlarm()) !== null) return;
    await this.ctx.storage.put("campaign", campaignId);
    await this.ctx.storage.setAlarm(at);
  }

  /** Pause or cancel: no next batch. A batch running now finishes its people, then sees the campaign stopped. */
  async stop() {
    await this.ctx.storage.deleteAlarm();
  }

  async alarm() {
    const id = await this.ctx.storage.get<string>("campaign");
    if (!id) return;
    // Throws on a database error: the alarm is retried, and the retry marks anyone left "sending" as unknown.
    try {
      const { next } = await runBatch(engineDeps(), id);
      if (next !== null) await this.ctx.storage.setAlarm(next);
    } catch (e) {
      console.error(`campaign ${id}: batch failed`, e);
      throw e;
    }
  }
}

/** The object of one campaign. */
export const senderOf = (campaignId: string) => env.CAMPAIGN_SENDER.get(env.CAMPAIGN_SENDER.idFromName(campaignId));

/** How late a batch may be before the sweep wakes its campaign up, and how long a claim may last before it's stale. */
const LATE = 10 * 60_000;
const STALE_CLAIM = 30 * 60_000;

/**
 * Cron (every 5 minutes): a campaign sending or scheduled whose next batch is well past due, with no batch running,
 * lost its alarm (a failed alarm, an outage): it gets one again. People left claimed in a campaign that was cancelled
 * or finished meanwhile are counted as unknown, as a batch would.
 */
export async function rearmCampaigns(now: number) {
  const { results } = await env.DB.prepare(
    `SELECT c.id FROM campaigns c WHERE c.status IN ('sending', 'scheduled') AND c.next_batch_at < ?
     AND NOT EXISTS (SELECT 1 FROM campaign_sends cs WHERE cs.campaign_id = c.id AND cs.status = 'sending' AND cs.claimed_at > ?)
     LIMIT 50`,
  )
    .bind(now - LATE, now - STALE_CLAIM)
    .all<{ id: string }>();
  for (const { id } of results) {
    try {
      await senderOf(id).wake(id, now);
    } catch (e) {
      console.error(`campaign ${id}: wake failed`, e);
    }
  }
  await env.DB.prepare(
    `UPDATE campaign_sends SET status = 'unknown', error = 'interrupted' WHERE status = 'sending' AND claimed_at < ?
     AND campaign_id IN (SELECT id FROM campaigns WHERE status IN ('cancelled', 'done'))`,
  )
    .bind(now - STALE_CLAIM)
    .run();
  return results.length;
}
