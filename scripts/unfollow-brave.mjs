#!/usr/bin/env node
/**
 * Removes followers from YOUR account, one at a time, and checks each one worked.
 *
 *   node scripts/unfollow-brave.mjs to-unfollow.json [options]
 *
 *   --pace safe|normal|fast|furious   60, 120 or 390 an hour, or no waiting (default: safe)
 *   --daily-limit N                   stop after N removals today (default depends on pace)
 *   --limit N                         stop after N removals in this run
 *   --engine auto|request|click       how to remove (default: auto)
 *   --force                           run even if Instagram limited you in the last 24h
 *
 * Run the same command again to continue: finished accounts are remembered by name,
 * so it's fine if the list changed in between.
 */

import { runScript } from "./lib/run.mjs";
import { remove } from "./lib/flows.mjs";
import { PACES } from "./lib/limits.mjs";
import { parseArgs, readAccounts } from "./lib/util.mjs";

const { flags, positional } = parseArgs(process.argv.slice(2), {
  booleans: ["json", "force", "furious", "help", "resume"],
  aliases: { f: "furious", h: "help", r: "resume" },
});
const pace = flags.furious ? "furious" : flags.pace || "safe";

if (!positional[0] || flags.help || !PACES[pace]) {
  console.log("Usage: node scripts/unfollow-brave.mjs <to-unfollow.json> [--pace safe|normal|fast|furious] [--daily-limit N] [--limit N] [--force]");
  process.exit(flags.help ? 0 : 1);
}
const accounts = readAccounts(positional[0]);
if (!accounts.length) {
  console.log("❌ No usernames found in that file.");
  process.exit(1);
}
const count = (value) => (value === undefined ? undefined : Math.max(0, Math.floor(Number(value)) || 0));

await runScript((ig, control) =>
  remove(ig, accounts, {
    pace,
    engine: flags.engine || "auto",
    force: Boolean(flags.force),
    dailyLimit: count(flags["daily-limit"]),
    limit: count(flags.limit),
  }, control),
);
