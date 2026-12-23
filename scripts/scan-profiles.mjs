#!/usr/bin/env node
/**
 * Loads post, follower and following counts plus bios for a list of accounts.
 *
 *   node scripts/scan-profiles.mjs accounts.json [--limit 150]
 */

import { runScript } from "./lib/run.mjs";
import { scan } from "./lib/flows.mjs";
import { parseArgs, readAccounts } from "./lib/util.mjs";

const { flags, positional } = parseArgs(process.argv.slice(2), { booleans: ["json"] });
if (!positional[0]) {
  console.log("Usage: node scripts/scan-profiles.mjs <accounts.json> [--limit 150]");
  process.exit(1);
}
const accounts = readAccounts(positional[0]);
await runScript((ig, control) => scan(ig, accounts, { limit: Number(flags.limit) || 150 }, control));
