/** Common start, stop and error handling for the scripts in this folder. */

import { ensureLogin, openBrowser } from "./browser.mjs";
import { Instagram } from "./instagram.mjs";
import { BASE_URL, emit, log, sleep } from "./util.mjs";

/**
 * A working login: waits for the person to log in, or to finish Instagram's
 * "confirm it's you" step, in the window that is already open.
 */
async function signIn(context, page, control) {
  const deadline = Date.now() + 10 * 60_000;
  let asked = false;
  let session = await ensureLogin(context, page);
  for (;;) {
    const ig = new Instagram(page, session.userId);
    try {
      await ig.me();
      if (asked) log("✅ Confirmed. Carrying on.");
      return ig;
    } catch (err) {
      if (control.stopping || Date.now() > deadline) throw err;
      if (err.kind === "logged_out") {
        // The saved login has expired. Forget it, or we'd keep trusting it.
        await context.clearCookies({ name: "sessionid" });
        session = await ensureLogin(context, page);
      } else if (err.kind === "challenge") {
        if (!asked) {
          asked = true;
          log("🛡️ Instagram wants you to confirm it's you. Finish that in its window and I'll carry on by myself.");
          await page.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded" }).catch(() => {});
        }
        await sleep(8000);
      } else throw err;
    }
  }
}

/**
 * Opens the browser, waits for login, runs `job`, then closes cleanly so the login
 * is saved. Stop with Ctrl+C, or by sending "stop" on stdin (what the app does).
 */
export async function runScript(job) {
  const control = { stopping: false };
  let context = null;
  let working = false;
  const stop = () => {
    if (control.stopping) return;
    control.stopping = true;
    log("⏹️ Stopping after the current step...");
    // Still opening or waiting for login: there is no step to finish.
    if (!working) context?.close().catch(() => {});
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  if (process.argv.includes("--json")) {
    process.stdin.on("data", (d) => { if (String(d).includes("stop")) stop(); });
    // The app was closed: finish the current step and leave, don't run on unseen.
    process.stdin.on("end", stop);
    process.stdout.on("error", stop);
    process.stdin.unref?.();
  }

  let code = 0;
  try {
    const opened = await openBrowser();
    context = opened.context;
    if (control.stopping) await context.close();
    const ig = await signIn(context, opened.page, control);
    working = true;
    const result = await job(ig, control);
    emit("done", { ...result, stopped: control.stopping });
  } catch (err) {
    if (control.stopping) {
      emit("done", { ...(err.stats || {}), stopped: true });
    } else {
      code = 1;
      emit("error", { kind: err.kind || "error", message: err.message, ...(err.stats ? { stats: err.stats } : {}) });
      if (!process.argv.includes("--json")) console.error(`\n❌ ${err.message}`);
    }
  } finally {
    await context?.close().catch(() => {});
  }
  // Let the last lines reach the app before leaving.
  process.stdout.write("", () => process.exit(code));
}
