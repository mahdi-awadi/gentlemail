"use server";

import { env } from "cloudflare:workers";
import { requestInfo, serverAction } from "rwsdk/worker";
import { type ActionResult, campaignsOnly, fail, ok } from "@/app/actions/guards";
import { cancelCampaign, pauseCampaign, resumeCampaign, startCampaign, testSend } from "@/lib/campaign-engine";
import { campaignFooter } from "@/lib/campaign-footer";
import { senderOf } from "@/lib/campaign-sender";
import { senderNotYours } from "@/app/actions/campaign-sending-errors";
import { getCampaign, maySendFrom, sendProblems } from "@/lib/campaigns";
import { normalizeEmail } from "@/lib/lists";
import { sendCampaign } from "@/lib/send";
import { isEmail } from "@/lib/util";
import { publicUrl } from "@/lib/webhooks";
import { plural, t } from "@lingui/core/macro";

/*
 * Sending campaigns: test sends, start (now or at a time), pause, resume, cancel. Every function checks the Campaigns
 * right (campaignsOnly). The database says what state a campaign is in; its Durable Object only holds the alarm for
 * the next batch. Campaigns go through the dedicated delivery binding.
 */

const gone = () => fail(t({ id: "campaigns.gone", message: "This campaign no longer exists." }));
const changed = () => fail(t({ id: "campaigns.state_changed", message: "This campaign changed meanwhile. Reload the page." }));

/** At most 5 addresses for a test. */
const TEST_MAX = 5;

export const testSendAction = serverAction([
  campaignsOnly,
  async (id: string, addresses: string): Promise<ActionResult> => {
    const c = await getCampaign(id);
    if (!c) return gone();
    if (c.sender_id && !(await maySendFrom(requestInfo.ctx.user!, c.sender_id))) return fail(senderNotYours());
    const to = [...new Set(String(addresses ?? "").split(/[\s,;]+/).map(normalizeEmail).filter(Boolean))];
    if (!to.length || to.some((a) => !isEmail(a))) return fail(t({ id: "campaigns.test_invalid", message: "Enter one or more valid email addresses." }));
    if (to.length > TEST_MAX) return fail(t({ id: "campaigns.test_too_many", message: `A test goes to ${TEST_MAX} addresses at most.` }));
    const r = await testSend({ db: env.DB, send: sendCampaign, footer: campaignFooter, base: publicUrl() }, id, to, `${publicUrl()}/campaigns/${id}`);
    if (!r.ok)
      return fail(
        r.reason === "no_sender"
          ? t({ id: "campaigns.problem_sender", message: "Choose who it's from: a sender on an active domain." })
          : t({ id: "campaigns.problem_content", message: "Write the message of every language version." }),
      );
    const failed = r.results.find((x) => !x.ok);
    if (failed && !failed.ok) {
      return fail(
        failed.kind === "not_connected"
          ? t({ id: "campaigns.test_not_connected", message: "Campaign delivery is unavailable. Check the delivery service binding." })
          : t({ id: "campaigns.test_failed", message: `The delivery service didn't send it: ${failed.message}` }),
      );
    }
    return ok(t({ id: "campaigns.test_sent", message: plural(to.length, { one: "Test sent to # address.", other: "Test sent to # addresses." }) }));
  },
]);

/** Starts a draft now, or at `at` (milliseconds). Refused while anything it needs is missing. */
export const startCampaignAction = serverAction([
  campaignsOnly,
  async (id: string, at: number | null): Promise<ActionResult> => {
    const c = await getCampaign(id);
    if (!c) return gone();
    if (c.status !== "draft") return changed();
    if (c.sender_id && !(await maySendFrom(requestInfo.ctx.user!, c.sender_id))) return fail(senderNotYours());
    const { problems } = await sendProblems(c);
    if (problems.length) return fail(t({ id: "campaigns.not_ready", message: "This campaign isn't ready to send: see what's missing above the editor." }));
    const now = Date.now();
    const when = typeof at === "number" && Number.isFinite(at) && at > now ? Math.min(at, now + 365 * 86_400_000) : now;
    const r = await startCampaign(env.DB, id, { at: when, now });
    if (!r.ok) return r.reason === "no_recipients" ? fail(t({ id: "campaigns.problem_recipients", message: "Nobody on these lists can receive it yet." })) : changed();
    await senderOf(id).schedule(id, when);
    return ok(
      r.status === "scheduled"
        ? t({ id: "campaigns.scheduled_toast", message: "Scheduled. It starts at the time you chose." })
        : t({ id: "campaigns.started_toast", message: "Sending has started." }),
    );
  },
]);

export const pauseCampaignAction = serverAction([
  campaignsOnly,
  async (id: string): Promise<ActionResult> => {
    if (!(await getCampaign(id))) return gone();
    if (!(await pauseCampaign(env.DB, id, Date.now()))) return changed();
    await senderOf(id).stop();
    return ok(t({ id: "campaigns.paused_toast", message: "Paused. Nobody else gets it until you resume." }));
  },
]);

export const resumeCampaignAction = serverAction([
  campaignsOnly,
  async (id: string): Promise<ActionResult> => {
    const c = await getCampaign(id);
    if (!c) return gone();
    if (c.sender_id && !(await maySendFrom(requestInfo.ctx.user!, c.sender_id))) return fail(senderNotYours());
    const now = Date.now();
    const next = await resumeCampaign(env.DB, id, now);
    if (next === null) return changed();
    await senderOf(id).schedule(id, next);
    return ok(
      next > now
        ? t({ id: "campaigns.resumed_scheduled_toast", message: "Resumed. It starts at the time you chose." })
        : t({ id: "campaigns.resumed_toast", message: "Resumed." }),
    );
  },
]);

export const cancelCampaignAction = serverAction([
  campaignsOnly,
  async (id: string): Promise<ActionResult> => {
    if (!(await getCampaign(id))) return gone();
    if (!(await cancelCampaign(env.DB, id, Date.now()))) return changed();
    await senderOf(id).stop();
    return ok(t({ id: "campaigns.cancelled_toast", message: "Cancelled. Those still waiting won't get it." }));
  },
]);
