#!/usr/bin/env node
/** Opens the app's browser window so you can log in to Instagram once.  node scripts/login.mjs */

import { runScript } from "./lib/run.mjs";
import { log } from "./lib/util.mjs";

await runScript(async (ig) => {
  const me = await ig.me();
  log(`👤 Logged in as @${me.username}`);
  return me;
});
