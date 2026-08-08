#!/usr/bin/env node

/**
 * Instagram Smart Collect
 * =======================
 *
 * Collects YOUR followers by searching alphabetically (a-z, 0-9, _).
 * Uses Instagram's followers ?query= API with 2–3 letter prefix dig — no
 * dialog scrolling. Falls back to typing in the search box if needed.
 *
 * If the UI approach fails, it falls back to Instagram's internal API (same
 * as the Quick Connect API mode) — so you always get your data.
 *
 * USAGE:
 *   node scripts/collect-followers.mjs
 *
 * OUTPUT:
 *   Emits SSE events on stdout:
 *     event: log       { text: "..." }
 *     event: progress  { count: 123, letter: "a" }
 *     event: done      { followers: [...], count: 3105 }
 *     event: error     { message: "..." }
 */

import { chromium } from "playwright";
import { existsSync, writeFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { execSync } from "child_process";

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUTPUT_FILE = join(__dirname, ".smart-collect-output.json");
const APP_ID = "936619743392459";

// ── SSE helpers ──
function send(type, data) {
  process.stdout.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
}

function log(msg) {
  send("log", { text: `[${new Date().toLocaleTimeString("en-IN")}] ${msg}` });
}

// ── Find browser (Brave first, then Chrome) ──
function getBrowserInfo() {
  const username = process.env.USERNAME || "Default";
  const home = `C:\\Users\\${username}`;

  const braveDir = `${home}\\AppData\\Local\\BraveSoftware\\Brave-Browser\\User Data`;
  if (existsSync(`${braveDir}\\Default`)) {
    return {
      name: "Brave",
      userDataDir: braveDir,
      exe: "C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe",
      altExe: `${home}\\AppData\\Local\\BraveSoftware\\Brave-Browser\\Application\\brave.exe`,
    };
  }

  const chromeDir = `${home}\\AppData\\Local\\Google\\Chrome\\User Data`;
  if (existsSync(`${chromeDir}\\Default`)) {
    return { name: "Chrome", userDataDir: chromeDir, channel: "chrome" };
  }

  return null;
}

// ── Main ──
async function main() {
  log("🔍 Looking for browser profile...");
  const browserInfo = getBrowserInfo();
  if (!browserInfo) {
    send("error", { message: "Could not find Brave or Chrome profile." });
    process.exit(1);
  }
  log(`📁 Found ${browserInfo.name} profile`);

  // ── Close running browser instances ──
  log(`🔌 Closing running ${browserInfo.name} instances...`);
  try {
    execSync(`taskkill /F /IM ${browserInfo.name === "Brave" ? "brave.exe" : "chrome.exe"}`, {
      stdio: "pipe", windowsHide: true,
    });
    await new Promise((r) => setTimeout(r, 3000));
  } catch {}

  // ── Launch browser ──
  log(`🚀 Opening ${browserInfo.name} with your profile...`);
  const launchOpts = {
    headless: false,
    args: ["--no-sandbox", "--disable-features=ChromeWhatsNewUI"],
    viewport: { width: 1280, height: 800 },
  };

  if (browserInfo.channel) {
    launchOpts.channel = browserInfo.channel;
  } else if (browserInfo.exe) {
    launchOpts.executablePath = existsSync(browserInfo.exe)
      ? browserInfo.exe
      : browserInfo.altExe;
  }

  let context;
  try {
    context = await chromium.launchPersistentContext(browserInfo.userDataDir, launchOpts);
  } catch (e) {
    log(`⚠️ ${e.message}, trying fallback...`);
    delete launchOpts.channel;
    delete launchOpts.executablePath;
    context = await chromium.launchPersistentContext(browserInfo.userDataDir, launchOpts);
  }

  const page = await context.newPage();
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "webdriver", { get: () => undefined });
  });

  // ── Go to Instagram ──
  log("🌐 Opening Instagram...");
  try {
    await page.goto("https://www.instagram.com/", { waitUntil: "domcontentloaded", timeout: 30000 });
  } catch {}
  await new Promise((r) => setTimeout(r, 4000));

  // ── Check login ──
  const loggedIn = await checkLoggedIn(page);
  if (!loggedIn) {
    log("⚠️ Not logged in. Please log in in the browser window.");
    log("👀 Waiting for you to log in (up to 5 min)...");
    const waited = await waitForLogin(page, 300000);
    if (!waited) {
      send("error", { message: "Login timeout." });
      await context.close();
      process.exit(1);
    }
    log("✅ Logged in!");
  } else {
    log("✅ Already logged in!");
  }

  // Small pause after login
  await new Promise((r) => setTimeout(r, 2000));

  // ── Try Smart Collect (UI) first ──
  let followers = [];
  let usedMethod = "smart-collect";
  let truncated = false;

  const myUsername = await getMyUsername(page);
  if (myUsername) {
    log(`👤 Logged in as @${myUsername}`);

    // Navigate to profile
    log("🌐 Going to your profile...");
    try {
      await page.goto(`https://www.instagram.com/${myUsername}/`, {
        waitUntil: "domcontentloaded", timeout: 20000,
      });
    } catch {}
    await new Promise((r) => setTimeout(r, 4000));

    // Try to click followers dialog
    log("🔍 Looking for Followers button...");
    const followersClicked = await clickFollowers(page);
    await new Promise((r) => setTimeout(r, 3000));

    if (followersClicked) {
      const dialogVisible = await page.evaluate(() => {
        return document.querySelectorAll('div[role="dialog"]').length > 0;
      });

      if (dialogVisible) {
        log("✅ Followers dialog opened! Starting smart collect...");
        log("⏳ Searching a–z / 0–9 (no scroll) — may take several minutes...");

        const cookies = await context.cookies();
        const csrftoken = cookies.find((c) => c.name === "csrftoken")?.value || "";
        const ds_user_id = cookies.find((c) => c.name === "ds_user_id")?.value || "";
        let userId = ds_user_id;
        if (!userId) {
          try {
            userId = await page.evaluate(async (appId) => {
              const csrf = (document.cookie.match(/csrftoken=([^;]+)/) || [])[1] || "";
              const r = await fetch("https://www.instagram.com/api/v1/users/web_profile_info/", {
                headers: { "x-ig-app-id": appId, "x-csrftoken": csrf },
              });
              const d = await r.json();
              return d.data?.user?.id || null;
            }, APP_ID);
          } catch {}
        }

        const hasSearch = await page.evaluate(() => {
          const dialog = document.querySelector('div[role="dialog"]');
          if (!dialog) return false;
          return dialog.querySelector("input") !== null;
        });

        if (userId) {
          followers = await smartCollect(page, userId, csrftoken, hasSearch);
          log(`✅ Smart Collect complete: ${followers.length} followers`);
        } else if (hasSearch) {
          followers = await smartCollectUi(page);
          log(`✅ Smart Collect (UI) complete: ${followers.length} followers`);
        } else {
          log("⚠️ No user ID / search input — using API fallback...");
        }
      } else {
        log("⚠️ Followers dialog didn't appear after clicking — trying API fallback...");
      }
    } else {
      log("⚠️ Could not click Followers button — trying API fallback...");
    }
  } else {
    log("⚠️ Could not get username — trying API fallback...");
  }

  // ── API Fallback ──
  if (followers.length === 0) {
    usedMethod = "api-fallback";
    log("📡 Falling back to Instagram API...");
    log("ℹ️ This may be slower and could hit rate limits (30s delay between pages)");

    const cookies = await context.cookies();
    const csrftoken = cookies.find(c => c.name === "csrftoken")?.value || "";
    const ds_user_id = cookies.find(c => c.name === "ds_user_id")?.value || "";

    if (cookies.find(c => c.name === "sessionid")?.value) {
      log("🍪 Session cookie found — API fallback ready");
    } else {
      send("error", { message: "No session cookie found. Cannot use API fallback." });
      await context.close();
      process.exit(1);
    }

    // Get user ID if we don't have it
    let userId = ds_user_id;
    if (!userId) {
      try {
        userId = await page.evaluate(async (appId) => {
          const csrf = (document.cookie.match(/csrftoken=([^;]+)/) || [])[1] || "";
          const r = await fetch("https://www.instagram.com/api/v1/users/web_profile_info/", {
            headers: { "x-ig-app-id": appId, "x-csrftoken": csrf },
          });
          const d = await r.json();
          return d.data?.user?.id || null;
        }, APP_ID);
      } catch {}
    }

    if (!userId) {
      send("error", { message: "Could not get user ID for API fallback." });
      await context.close();
      process.exit(1);
    }

    log(`👤 User ID: ${userId}`);
    const apiResult = await apiFetchAll(page, userId, csrftoken);
    followers = apiResult.items;
    if (apiResult.truncated) truncated = true;
  }

  // ── Save to file ──
  if (followers.length === 0) {
    send("error", { message: "No followers collected via any method." });
    await context.close();
    process.exit(1);
  }

  log(`💾 Saving ${followers.length} followers to file...`);
  try {
    writeFileSync(OUTPUT_FILE, JSON.stringify(followers), "utf-8");
    log(`✅ Saved to ${OUTPUT_FILE}`);
  } catch (e) {
    send("error", { message: `Failed to save output file: ${e.message}` });
    await context.close();
    process.exit(1);
  }

  // ── Done ──
  if (usedMethod === "api-fallback") {
    log(`⚠️ Note: Collected via API (may have rate limit gaps for large lists)`);
  }
  log(`✅ ${usedMethod}: Collected ${followers.length} followers!`);
  send("done", { count: followers.length, file: ".smart-collect-output.json", truncated });

  // Keep browser open for 3 seconds so user can see completion
  await new Promise((r) => setTimeout(r, 3000));
  await context.close();
  log("🔒 Browser closed. You can reopen it normally now.");
}

// ── Smart Collect: A–Z query search + prefix dig (no scroll) ──
// Prefer Instagram's followers ?query= API (full match sets per prefix).
// Fall back to typing in the dialog search box if query API fails.
async function smartCollect(page, userId, csrftoken, hasSearch) {
  log("🔎 Searching followers via query API (a–z / 0–9 / _) — no scroll...");
  const viaApi = await searchCollectByQuery(page, userId, csrftoken);
  if (viaApi.length > 0) {
    log(`✅ Query search got ${viaApi.length} followers`);
    return viaApi;
  }

  log("⚠️ Query API returned nothing — trying dialog search box...");
  if (hasSearch) return smartCollectUi(page);
  return [];
}

async function searchCollectByQuery(page, userId, csrftoken) {
  const CHARS = "abcdefghijklmnopqrstuvwxyz0123456789_";
  const SATURATE = 40; // dig when near a full query page
  const MAX_DEPTH = 3;
  const QUERY_WAIT = 900;

  const allItems = [];
  const seen = new Set();
  let apiOk = false;

  async function queryPrefix(prefix) {
    try {
      const result = await page.evaluate(
        async ({ uid, q, csrf, appId }) => {
          const url =
            `https://i.instagram.com/api/v1/friendships/${uid}/followers/` +
            `?count=50&query=${encodeURIComponent(q)}&search_surface=follow_list_page`;
          const res = await fetch(url, {
            headers: {
              "x-ig-app-id": appId,
              "x-csrftoken": csrf,
              referer: "https://www.instagram.com/",
            },
          });
          const text = await res.text();
          if (text.trim().startsWith("<")) return { ok: false, users: [], html: true };
          let d;
          try { d = JSON.parse(text); } catch { return { ok: false, users: [] }; }
          if (d.status === "fail" || d.message === "login_required") {
            return { ok: false, users: [], message: d.message || "fail" };
          }
          return { ok: true, users: d.users || [] };
        },
        { uid: userId, q: prefix, csrf: csrftoken, appId: APP_ID },
      );

      if (!result.ok) {
        if (result.message) log(`⚠️ Query '${prefix}' failed: ${result.message}`);
        return -1;
      }
      apiOk = true;

      let added = 0;
      for (const u of result.users) {
        const username = u.username;
        if (!username || seen.has(username)) continue;
        seen.add(username);
        allItems.push({
          username,
          full_name: u.full_name || "",
          profile_pic_url: u.profile_pic_url || "",
          pk: String(u.pk ?? u.id ?? username),
          source: "query-search",
        });
        added++;
      }
      return { added, hit: result.users.length };
    } catch (e) {
      log(`⚠️ Query error '${prefix}': ${e.message}`);
      return -1;
    }
  }

  async function dig(prefix) {
    if (prefix.length >= MAX_DEPTH) return;
    for (let i = 0; i < CHARS.length; i++) {
      const next = prefix + CHARS[i];
      const result = await queryPrefix(next);
      if (result === -1) return;
      await new Promise((r) => setTimeout(r, QUERY_WAIT + Math.random() * 400));

      if (result.added > 0) {
        send("progress", { letter: next, count: allItems.length, newInLetter: result.added });
        log(`🔤 '${next}': +${result.added} new · ${allItems.length} total`);
      }
      if (result.hit >= SATURATE && next.length < MAX_DEPTH) {
        await dig(next);
      }
    }
  }

  for (let c = 0; c < CHARS.length; c++) {
    const char = CHARS[c];
    const before = allItems.length;
    const result = await queryPrefix(char);
    if (result === -1) {
      // First letter failed hard → abandon query path
      if (!apiOk) return [];
      continue;
    }
    await new Promise((r) => setTimeout(r, QUERY_WAIT + Math.random() * 400));

    send("progress", { letter: char, count: allItems.length, newInLetter: result.added });
    log(`🔤 '${char}': +${result.added} new · ${allItems.length} total`);

    // Dig 2-letter when this letter matched anyone (avoids ~80 visible-only cap)
    if (result.hit > 0) {
      log(`🔎 Digging '${char}*' (2-letter prefixes)...`);
      await dig(char);
    }

    const gained = allItems.length - before;
    if (gained !== result.added) {
      send("progress", { letter: char, count: allItems.length, newInLetter: gained });
    }
  }

  return allItems;
}

// UI dialog typing fallback — always digs to 2 letters (no scroll)
async function smartCollectUi(page) {
  const CHARS = "abcdefghijklmnopqrstuvwxyz0123456789_";
  const SEARCH_WAIT = 2200;
  const SATURATE = 5;
  const MAX_DEPTH = 3;

  const allItems = [];
  const seen = new Set();
  const dialog = page.locator('div[role="dialog"]');

  let searchInput;
  try {
    searchInput = dialog.locator('input:not([type="hidden"])').first();
    await searchInput.isEnabled({ timeout: 2000 });
  } catch {
    try {
      searchInput = dialog.locator('[contenteditable="true"]').first();
    } catch {
      return allItems;
    }
  }

  async function searchPrefix(prefix) {
    try {
      await searchInput.click({ timeout: 2000 });
      await searchInput.fill("");
      await new Promise((r) => setTimeout(r, 150));
      await searchInput.pressSequentially(prefix, { delay: 60 });
    } catch {
      try {
        await searchInput.fill(prefix);
      } catch {
        return -1;
      }
    }
    await new Promise((r) => setTimeout(r, SEARCH_WAIT + Math.random() * 400));

    const items = await extractVisibleUsers(page);
    let added = 0;
    for (const item of items) {
      if (!seen.has(item.username)) {
        seen.add(item.username);
        allItems.push(item);
        added++;
      }
    }
    return { added, visible: items.length };
  }

  async function dig(prefix) {
    if (prefix.length >= MAX_DEPTH) return;
    for (let i = 0; i < CHARS.length; i++) {
      const next = prefix + CHARS[i];
      const result = await searchPrefix(next);
      if (result === -1) return;

      if (result.added > 0 || result.visible > 0) {
        send("progress", { letter: next, count: allItems.length, newInLetter: result.added });
        log(`🔤 '${next}': +${result.added} new · ${allItems.length} total`);
      }
      if (result.visible >= SATURATE && next.length < MAX_DEPTH) {
        await dig(next);
      }
    }
  }

  for (let c = 0; c < CHARS.length; c++) {
    const char = CHARS[c];
    const before = allItems.length;
    const result = await searchPrefix(char);
    if (result === -1) break;

    send("progress", { letter: char, count: allItems.length, newInLetter: result.added });
    log(`🔤 '${char.toUpperCase()}': +${result.added} new · ${allItems.length} total`);

    // Dig 2-letter whenever anything showed — single-letter visible-only capped ~80
    if (result.visible > 0 || result.added > 0) {
      await dig(char);
    }

    const gained = allItems.length - before;
    if (gained !== result.added) {
      send("progress", { letter: char, count: allItems.length, newInLetter: gained });
    }
  }

  return allItems;
}

// ── Extract visible users from the dialog ──
async function extractVisibleUsers(page) {
  return await page.evaluate(() => {
    const dialog = document.querySelector('div[role="dialog"]');
    if (!dialog) return [];

    const items = [];
    // Broader selector - Instagram uses various link structures
    const links = dialog.querySelectorAll(
      'a[href^="/"]:not([href*="/p/"]):not([href*="/reel/"]):not([href*="/explore/"]):not([href*="/direct/"]):not([href*="/accounts/"]):not([href*="/stories/"]):not([href*="/tags/"])'
    );

    for (const a of links) {
      const href = a.getAttribute("href");
      if (!href || href === "/") continue;
      const username = href.replace(/^\/|\/$/g, "");
      if (!username || username.length < 2 || username.includes("?")) continue;
      // Skip Instagram system pages
      if (["accounts", "direct", "explore", "stories", "login", "settings", "about"].includes(username)) continue;

      let fullName = "";
      const spans = a.querySelectorAll("span");
      for (const s of spans) {
        const t = s.textContent.trim();
        if (t && t !== username && t.length > 0 && t.length < 100) { fullName = t; break; }
      }

      let profilePic = "";
      const img = a.querySelector("img");
      if (img) profilePic = img.getAttribute("src") || "";

      const pkMatch = profilePic.match(/stories%2F([^%]+)/) ||
                      profilePic.match(/\/(\d+)_\d+_\d+/);
      const pk = pkMatch ? pkMatch[1] : username;

      items.push({ username, full_name: fullName, profile_pic_url: profilePic, pk });
    }

    return items;
  });
}

// ── Click followers button (multiple strategies) ──
async function clickFollowers(page) {
  try {
    // Strategy 1: Direct href link
    const link = await page.$('a[href*="/followers/"]');
    if (link) {
      log("📌 Found followers link via href");
      await link.click();
      return true;
    }

    // Strategy 2: Look for elements containing follower count text
    const result = await page.evaluate(() => {
      // Try all interactive elements with number+followers text
      const candidates = document.querySelectorAll('a, button, span, div, section, li, p, [role="link"], [role="button"]');
      for (const el of candidates) {
        const txt = (el.textContent || "").trim().toLowerCase();
        // Match patterns like "1,234 followers", "1.2K followers", "3105 followers"
        if (/^[\d,.k]+ ?followers?$/i.test(txt) || /^followers?[\s\S]*[\d,.k]+$/i.test(txt)) {
          const rect = el.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            el.click();
            return { found: true, text: txt, method: "text-match" };
          }
        }
      }
      return { found: false };
    });

    if (result.found) {
      log(`📌 Found followers via text: "${result.text}"`);
      return true;
    }

    // Strategy 3: XPath for links containing "followers"
    try {
      const xpathResult = await page.evaluate(() => {
        const xpath = "//a[contains(translate(text(), 'FOLLOWERS', 'followers'), 'follower')]";
        const result = document.evaluate(xpath, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null);
        const node = result.singleNodeValue;
        if (node) {
          node.click();
          return true;
        }
        return false;
      });
      if (xpathResult) {
        log("📌 Found followers via XPath");
        return true;
      }
    } catch {}

    // Strategy 4: Look for aria-label on parent elements
    const ariaResult = await page.evaluate(() => {
      for (const el of document.querySelectorAll("[aria-label], [title]")) {
        const aria = (el.getAttribute("aria-label") || el.getAttribute("title") || "").toLowerCase();
        if (aria.includes("follower") && !aria.includes("following")) {
          el.click();
          return true;
        }
      }
      return false;
    });
    if (ariaResult) {
      log("📌 Found followers via aria-label");
      return true;
    }

    log("❌ Could not find Followers button with any strategy");
    return false;
  } catch (e) {
    log(`⚠️ Error clicking followers: ${e.message}`);
    return false;
  }
}

// ── API Fallback: fetch followers using Instagram's internal API ──
async function apiFetchAll(page, userId, csrftoken) {
  const items = [];
  let nextMaxId = null;
  const MAX_PAGES = 30;
  let truncated = false;

  log(`📡 API: Fetching followers via Instagram API...`);

  for (let i = 0; i < MAX_PAGES; i++) {
    let url = `https://i.instagram.com/api/v1/friendships/${userId}/followers/?count=200`;
    if (nextMaxId) url += `&max_id=${encodeURIComponent(nextMaxId)}`;

    try {
      // Playwright page.evaluate only accepts ONE argument — pack into an object
      const result = await page.evaluate(async ({ u, csrf, appId }) => {
        const res = await fetch(u, {
          headers: {
            "x-ig-app-id": appId,
            "x-csrftoken": csrf,
            "referer": "https://www.instagram.com/",
          },
        });
        const d = await res.json();
        return { ok: d.status !== "fail", data: d, status: res.status };
      }, { u: url, csrf: csrftoken, appId: APP_ID });

      if (!result.ok) {
        log(`⚠️ API error on page ${i + 1}: ${result.data?.message || "Unknown"}`);
        break;
      }

      const users = result.data.users || [];
      for (const u of users) {
        items.push({
          username: u.username,
          full_name: u.full_name || "",
          profile_pic_url: u.profile_pic_url || "",
          pk: u.pk || u.id || u.username,
          source: "api",
        });
      }

      log(`📥 API page ${i + 1}: ${items.length} followers`);

      nextMaxId = result.data.next_max_id || null;
      if (!nextMaxId) {
        log("📥 No more pages (reached end)");
        break;
      }

      if (i === MAX_PAGES - 1) {
        truncated = true;
        log(`⚠️ Hit ${MAX_PAGES}-page API cap at ${items.length} followers — list may be incomplete`);
        break;
      }

      // Rate limit safety delay
      const delay = 30000 + Math.random() * 10000;
      log(`⏳ Waiting ${Math.round(delay / 1000)}s before next page (rate limit safety)...`);
      await new Promise((r) => setTimeout(r, delay));
    } catch (e) {
      log(`⚠️ Fetch error on page ${i + 1}: ${e.message}`);
      break;
    }
  }

  return { items, truncated };
}

// ── Check logged in ──
async function checkLoggedIn(page) {
  try {
    // Require real session cookie — csrftoken alone is not logged-in
    const hasSession = await page.evaluate(() => document.cookie.includes("sessionid="));
    if (hasSession) return true;
    const url = page.url();
    if (url.includes("login")) return false;
    const loginForm = await page.$('input[name="username"]');
    if (loginForm) return false;
    return false;
  } catch { return false; }
}

// ── Wait for login ──
async function waitForLogin(page, timeoutMs) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await checkLoggedIn(page)) return true;
    await new Promise((r) => setTimeout(r, 2000));
  }
  return false;
}

// ── Get username ──
async function getMyUsername(page) {
  try {
    const url = page.url();
    const m = url.match(/instagram\.com\/([^\/\?#]+)/);
    if (m && !["accounts","direct","explore","stories","login","settings","about"].includes(m[1])) return m[1];
  } catch {}

  try {
    const cookies = await page.context().cookies();
    const dsUser = cookies.find(c => c.name === "ds_user_id");
    if (dsUser?.value) {
      const username = await page.evaluate(async (appId) => {
        const csrf = (document.cookie.match(/csrftoken=([^;]+)/) || [])[1] || "";
        const r = await fetch("https://www.instagram.com/api/v1/users/web_profile_info/", {
          headers: { "x-ig-app-id": appId, "x-csrftoken": csrf },
        });
        const d = await r.json();
        return d.data?.user?.username || null;
      }, APP_ID);
      if (username) return username;
    }
  } catch {}

  return null;
}

main().catch((err) => {
  send("error", { message: err.message || "Unknown error" });
  process.exit(1);
});
