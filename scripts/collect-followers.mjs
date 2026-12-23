#!/usr/bin/env node
/**
 * Downloads your follower list to .ifr-data/followers.json (import it in the app).
 *
 *   node scripts/collect-followers.mjs [--no-following]
 *
 * --no-following  skip loading who you follow (used to protect your friends)
 */

import { runScript } from "./lib/run.mjs";
import { COLLECT_FILE, collect } from "./lib/flows.mjs";
import { log, parseArgs } from "./lib/util.mjs";

const { flags } = parseArgs(process.argv.slice(2), { booleans: ["json", "no-following"] });
await runScript(async (ig, control) => {
  const result = await collect(ig, { following: !flags["no-following"] }, control);
  if (!flags.json) log(`💾 ${COLLECT_FILE}`);
  const { followers, ...summary } = result;
  return { ...summary, count: followers.length, file: COLLECT_FILE };
});
