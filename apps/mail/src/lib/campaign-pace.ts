/*
 * How fast a campaign goes out (PRD 16, decision 4): a batch of people, then a wait. Admins set the instance's
 * default and the limits no campaign may pass; a campaign may go slower, never faster. The delivery service can further limit throughput. Pure, so the tests run it directly.
 */

export type Pace = { batchSize: number; intervalMinutes: number };
/** The fastest a campaign may go: at most `maxBatch` people a batch, at least `minInterval` minutes between batches. */
export type PaceLimits = { maxBatch: number; minInterval: number };
export type PaceSettings = { pace: Pace; limits: PaceLimits };

/** 100 is the largest batch whatever admins say: one batch must fit in one alarm. */
export const HARD_MAX_BATCH = 100;
/** One minute between batches is the shortest whatever admins say. */
export const HARD_MIN_INTERVAL = 1;
/** A week between batches is the longest. */
export const MAX_INTERVAL = 7 * 24 * 60;

export const DEFAULT_PACE_SETTINGS: PaceSettings = {
  pace: { batchSize: 50, intervalMinutes: 15 },
  limits: { maxBatch: HARD_MAX_BATCH, minInterval: HARD_MIN_INTERVAL },
};

const int = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && /^\s*\d+\s*$/.test(v) ? Number(v) : NaN);

/** Reads saved settings, whatever they hold, into settings that keep the rules (limits within the hard ones, the default within the limits). */
export function readPaceSettings(json: string | null | undefined): PaceSettings {
  let raw: any = {};
  try {
    raw = json ? JSON.parse(json) : {};
  } catch {}
  const maxBatch = Math.min(HARD_MAX_BATCH, Math.max(1, int(raw?.limits?.maxBatch) || DEFAULT_PACE_SETTINGS.limits.maxBatch));
  const minInterval = Math.min(MAX_INTERVAL, Math.max(HARD_MIN_INTERVAL, int(raw?.limits?.minInterval) || DEFAULT_PACE_SETTINGS.limits.minInterval));
  const limits = { maxBatch, minInterval };
  return { limits, pace: clampPace({ batchSize: int(raw?.pace?.batchSize) || 50, intervalMinutes: int(raw?.pace?.intervalMinutes) || 15 }, limits) };
}

/** Checks admin settings as typed. Returns what's wrong, or the settings. */
export function checkPaceSettings(input: { batchSize: unknown; intervalMinutes: unknown; maxBatch: unknown; minInterval: unknown }):
  | { ok: true; settings: PaceSettings }
  | { ok: false; problem: "max_batch" | "min_interval" | "batch" | "interval" } {
  const maxBatch = int(input.maxBatch);
  const minInterval = int(input.minInterval);
  const batchSize = int(input.batchSize);
  const intervalMinutes = int(input.intervalMinutes);
  if (!Number.isInteger(maxBatch) || maxBatch < 1 || maxBatch > HARD_MAX_BATCH) return { ok: false, problem: "max_batch" };
  if (!Number.isInteger(minInterval) || minInterval < HARD_MIN_INTERVAL || minInterval > MAX_INTERVAL) return { ok: false, problem: "min_interval" };
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > maxBatch) return { ok: false, problem: "batch" };
  if (!Number.isInteger(intervalMinutes) || intervalMinutes < minInterval || intervalMinutes > MAX_INTERVAL) return { ok: false, problem: "interval" };
  return { ok: true, settings: { pace: { batchSize, intervalMinutes }, limits: { maxBatch, minInterval } } };
}

/**
 * A campaign's own pace as typed: each field empty means the default for it (null when both are); a problem when
 * one is faster than the limits.
 */
export function checkCampaignPace(batch: unknown, interval: unknown, limits: PaceLimits):
  | { ok: true; pace: Partial<Pace> | null }
  | { ok: false; problem: "batch" | "interval" } {
  const emptyB = batch === null || batch === undefined || String(batch).trim() === "";
  const emptyI = interval === null || interval === undefined || String(interval).trim() === "";
  if (emptyB && emptyI) return { ok: true, pace: null };
  const pace: Partial<Pace> = {};
  if (!emptyB) {
    const batchSize = int(batch);
    if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > limits.maxBatch) return { ok: false, problem: "batch" };
    pace.batchSize = batchSize;
  }
  if (!emptyI) {
    const intervalMinutes = int(interval);
    if (!Number.isInteger(intervalMinutes) || intervalMinutes < limits.minInterval || intervalMinutes > MAX_INTERVAL) return { ok: false, problem: "interval" };
    pace.intervalMinutes = intervalMinutes;
  }
  return { ok: true, pace };
}

/** A pace kept within the limits: never more people a batch, never less time between batches. */
export function clampPace(pace: Pace, limits: PaceLimits): Pace {
  return {
    batchSize: Math.max(1, Math.min(Math.floor(pace.batchSize) || 1, limits.maxBatch, HARD_MAX_BATCH)),
    intervalMinutes: Math.min(MAX_INTERVAL, Math.max(Math.floor(pace.intervalMinutes) || 0, limits.minInterval, HARD_MIN_INTERVAL)),
  };
}

/** The pace a campaign goes at: its own, or the default, and never faster than the limits. */
export const effectivePace = (own: Partial<Pace> | null, settings: PaceSettings): Pace =>
  clampPace({ batchSize: own?.batchSize ?? settings.pace.batchSize, intervalMinutes: own?.intervalMinutes ?? settings.pace.intervalMinutes }, settings.limits);

/** When the last of `remaining` people should be sent, at this pace, the first batch going at `from`. */
export const expectedEnd = (remaining: number, pace: Pace, from: number) =>
  remaining <= 0 ? from : from + (Math.ceil(remaining / pace.batchSize) - 1) * pace.intervalMinutes * 60_000;
