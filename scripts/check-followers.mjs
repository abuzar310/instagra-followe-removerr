#!/usr/bin/env node
/**
 * Checks which accounts in a saved list still follow you. Never removes anyone.
 *
 *   node scripts/check-followers.mjs followers.json
 */

import { runScript } from "./lib/run.mjs";
import { check } from "./lib/flows.mjs";
import { parseArgs, readAccounts } from "./lib/util.mjs";

const { positional } = parseArgs(process.argv.slice(2), { booleans: ["json"] });
if (!positional[0]) {
  console.log("Usage: node scripts/check-followers.mjs <followers.json>");
  process.exit(1);
}
const accounts = readAccounts(positional[0]);
await runScript((ig, control) => check(ig, accounts, control));
