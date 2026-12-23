/**
 * Opens a real Brave/Chrome/Edge window with its OWN profile folder.
 *
 * Why not your everyday profile? Since Chrome 136, Chromium browsers ignore
 * remote control of the default profile folder, so that approach hangs or fails.
 * It also meant force-closing your open tabs. With a separate profile you log in
 * to Instagram once in this window, and it stays logged in for later runs.
 * https://developer.chrome.com/blog/remote-debugging-port
 */

import { existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { BASE_URL, PROFILE_DIR, log, sleep } from "./util.mjs";

function candidates() {
  const env = process.env;
  const home = homedir();
  if (process.platform === "win32") {
    const roots = [env.ProgramFiles, env["ProgramFiles(x86)"], env.LOCALAPPDATA].filter(Boolean);
    return [
      ...roots.map((r) => ["Brave", join(r, "BraveSoftware", "Brave-Browser", "Application", "brave.exe")]),
      ...roots.map((r) => ["Chrome", join(r, "Google", "Chrome", "Application", "chrome.exe")]),
      ...roots.map((r) => ["Edge", join(r, "Microsoft", "Edge", "Application", "msedge.exe")]),
    ];
  }
  if (process.platform === "darwin") {
    return ["/Applications", join(home, "Applications")].flatMap((r) => [
      ["Brave", join(r, "Brave Browser.app/Contents/MacOS/Brave Browser")],
      ["Chrome", join(r, "Google Chrome.app/Contents/MacOS/Google Chrome")],
      ["Edge", join(r, "Microsoft Edge.app/Contents/MacOS/Microsoft Edge")],
    ]);
  }
  return [
    ["Brave", "/usr/bin/brave-browser"],
    ["Brave", "/snap/bin/brave"],
    ["Chrome", "/usr/bin/google-chrome"],
    ["Chrome", "/usr/bin/google-chrome-stable"],
    ["Chromium", "/usr/bin/chromium"],
    ["Chromium", "/usr/bin/chromium-browser"],
  ];
}

export function findBrowser() {
  if (process.env.IFR_BROWSER_PATH) return { name: "Browser", path: process.env.IFR_BROWSER_PATH };
  const hit = candidates().find(([, path]) => existsSync(path));
  return hit ? { name: hit[0], path: hit[1] } : null;
}

export async function openBrowser() {
  const browser = findBrowser();
  if (!existsSync(PROFILE_DIR)) mkdirSync(PROFILE_DIR, { recursive: true, mode: 0o700 });
  log(`🚀 Opening ${browser?.name ?? "Chromium"} in its own window (your other tabs are not touched)...`);

  const args = ["--disable-blink-features=AutomationControlled"];
  // Chrome refuses to start as root without this. Never needed on a normal desktop.
  if (process.platform === "linux" && process.getuid?.() === 0) args.push("--no-sandbox");

  let context;
  try {
    context = await chromium.launchPersistentContext(PROFILE_DIR, {
      headless: process.env.IFR_HEADLESS === "1",
      executablePath: browser?.path,
      viewport: { width: 1200, height: 820 },
      locale: "en-US",
      args,
    });
  } catch (err) {
    const msg = String(err?.message || err);
    if (/ProcessSingleton|already in use|existing browser session|profile appears to be in use/i.test(msg)) {
      throw new Error("The app's browser window is still open from an earlier run. Close it and try again.");
    }
    if (!browser) {
      throw new Error("No browser found. Install Brave or Chrome, or run: npx playwright install chromium");
    }
    throw new Error(`Could not open ${browser.name}: ${msg.split("\n")[0]}`);
  }
  const page = context.pages()[0] || (await context.newPage());
  return { context, page };
}

/**
 * Login state comes from the browser's cookie jar. `sessionid` is HttpOnly, so
 * page JavaScript (document.cookie) can never see it.
 */
export async function getSession(context) {
  const cookies = await context.cookies(BASE_URL);
  const value = (name) => cookies.find((c) => c.name === name)?.value || "";
  const userId = value("ds_user_id");
  return value("sessionid") && userId ? { userId } : null;
}

/** Open Instagram and, if needed, wait for the person to log in themselves. */
export async function ensureLogin(context, page, { timeoutMs = 10 * 60_000 } = {}) {
  await page.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  let session = await getSession(context);
  if (session) return session;

  log("🔑 Log in to Instagram in the window that just opened. 2FA works as usual. I'll wait.");
  await page.goto(`${BASE_URL}/accounts/login/`, { waitUntil: "domcontentloaded" }).catch(() => {});
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (page.isClosed()) throw new Error("The browser window was closed before login finished.");
    session = await getSession(context);
    if (session) {
      log("✅ Logged in. You won't need to do this again next time.");
      await sleep(2500);
      await page.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded" }).catch(() => {});
      return session;
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error("Timed out waiting for login. Start again when you're ready.");
}
