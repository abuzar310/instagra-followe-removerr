/** Speeds and safety limits. Shared by the scripts and the app, so no Node code here. */

/** Hours to stay away after Instagram blocks an action. */
export const COOLDOWN_HOURS = 24;

/**
 * Instagram does not publish limits. These are cautious guesses, slowest first.
 * perDay counts removals over the local calendar day, across runs.
 */
export const PACES = {
  safe: { perHour: 60, perDay: 200 },
  normal: { perHour: 120, perDay: 400 },
  fast: { perHour: 390, perDay: 1000 },
  furious: { perHour: Infinity, perDay: 1000 },
};

/**
 * @typedef {{ status: "removed" | "gone" | "failed", at: string, error?: string }} PastRemoval
 * @typedef {{ accounts: Record<string, PastRemoval>, block: { at: string, reason: string } | null }} RemovalHistory
 */

/** @param {RemovalHistory} history */
export function removedToday(history, now = new Date()) {
  const today = now.toDateString();
  return Object.values(history.accounts).filter(
    (a) => a.status === "removed" && new Date(a.at).toDateString() === today,
  ).length;
}

/** @param {RemovalHistory} history */
export function cooldownUntil(history, now = Date.now()) {
  if (!history.block) return null;
  const until = new Date(history.block.at).getTime() + COOLDOWN_HOURS * 3600_000;
  return until > now ? new Date(until) : null;
}
