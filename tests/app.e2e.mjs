/**
 * Uses the whole app the way a person would, against the mock Instagram.
 * Run with: npm run test:app   (stop your own "npm run dev" first)
 */

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { GOOD_KEY, startMockAnthropic } from "./mock-anthropic.mjs";
import { makePeople, startMock } from "./mock-instagram.mjs";

const ROOT = join(import.meta.dirname, "..");
const PORT = Number(process.env.PORT) || 3199;
const APP = `http://localhost:${PORT}`;
const SHOTS = process.env.IFR_SHOTS; // folder for screenshots, if wanted

const bots = makePeople(30, { prefix: "bot", startId: 9000 }).map((p, i) => ({
  ...p, username: `xkrtz${80000 + i * 137}`, full_name: "", anonymous: true, followers: i % 7, following: 4000 + i, posts: 0, bio: "",
}));
const friends = makePeople(60, { prefix: "friend" });
// Looks like a bot, but you follow them: must never be picked.
friends[0] = { ...friends[0], username: "bffqqq99999", full_name: "", anonymous: true, posts: 0, followers: 2, following: 3000, bio: "" };

let mock, claude, server, browser, page, dir;
const problems = [];
const removed = () => mock.state.log.filter((l) => l.action === "remove").map((l) => l.username);

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "ifr-app-"));
  mock = await startMock({ followers: [...bots, ...friends], following: friends.slice(0, 20), pageSize: 25 });
  claude = await startMockAnthropic();
  const next = join(ROOT, "node_modules", "next", "dist", "bin", "next");
  server = spawn(process.execPath, [next, process.env.IFR_BUILT ? "start" : "dev", "-H", "localhost", "-p", String(PORT)], {
    cwd: ROOT,
    env: { ...process.env, IFR_BASE_URL: mock.url, IFR_ANTHROPIC_URL: claude.url, IFR_HEADLESS: "1", IFR_SPEED: "0.01", IFR_DATA_DIR: join(dir, "data"), IFR_PROFILE_DIR: join(dir, "profile") },
  });
  let output = "";
  server.stdout.on("data", (d) => (output += d));
  server.stderr.on("data", (d) => (output += d));
  for (let i = 0; ; i++) {
    if (await fetch(APP).then((r) => r.ok, () => false)) break;
    if (i > 60 || server.exitCode !== null) throw new Error(`The app didn't start.\n${output}`);
    await new Promise((r) => setTimeout(r, 500));
  }
  browser = await chromium.launch(process.env.IFR_BROWSER_PATH ? { executablePath: process.env.IFR_BROWSER_PATH } : {});
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  page = await context.newPage();
  page.setDefaultTimeout(15_000);
  page.on("pageerror", (e) => problems.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); });
});

after(async () => {
  await browser?.close();
  server?.kill();
  await mock?.close();
  await claude?.close();
  rmSync(dir, { recursive: true, force: true });
});

const shot = (name) => SHOTS && page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true });
// Every step builds on the one before, so after a failure the rest is skipped.
let broken = false;
const step = (name, fn) => test(name, async (t) => {
  if (broken) return t.skip("an earlier step failed");
  try { await fn(); } catch (err) { broken = true; await shot("failed"); throw err; }
});
const heading = (name) => page.getByRole("heading", { name, exact: true });

step("other websites and other computers can't use the API", async () => {
  const call = (headers) => fetch(`${APP}/api/unfollow/run`, { method: "POST", headers, body: JSON.stringify({ accounts: [{ username: "friend1" }] }) }).then((r) => r.status);
  assert.equal(await call({ origin: "https://evil.example" }), 403);
  assert.equal(await call({ "sec-fetch-site": "cross-site" }), 403);
  assert.equal(removed().length, 0);
});

step("load followers", async () => {
  await page.goto(APP);
  await shot("1-start");
  await page.getByRole("link", { name: "Load my followers" }).click();
  await page.getByRole("button", { name: "Load my followers" }).click();
  await page.getByText("90 new followers added").waitFor();
  await shot("2-loaded");
});

step("scan, then pick by score without touching friends", async () => {
  await page.getByRole("link", { name: "Next: pick by score" }).click();
  await page.getByText("judged on name and photo only").waitFor();
  await page.getByRole("button", { name: "Scan 70" }).click();
  await page.getByText("70 profiles scanned").waitFor();
  await page.getByText("matches 30 people").waitFor();
  await page.getByText("(1 left out now)").waitFor();
  await shot("3-pick");
  await page.getByRole("button", { name: "Choose these 30 for removal" }).click();
  await page.getByText("30 people chosen for removal").waitFor();
});

step("add an Anthropic key", async () => {
  await page.getByRole("link", { name: "Add a key" }).click();
  await heading("AI settings").waitFor();
  await page.getByLabel("API key").fill("sk-ant-wrong");
  await page.getByRole("button", { name: "Save and test" }).click();
  await page.getByText("Anthropic didn't accept this key.").waitFor();
  assert.match(problems.pop() ?? "", /401/); // the browser notes the refused request
  await page.getByLabel("API key").fill(GOOD_KEY);
  await page.getByText("Sonnet", { exact: true }).click();
  await page.getByRole("button", { name: "Save and test" }).click();
  await page.getByText("Saved, and Claude Sonnet answered.").waitFor();
  assert.equal(claude.state.requests.at(-1).body.model, "claude-sonnet-5-6");
  await shot("3a-ai-settings");
});

step("Claude checks everyone undecided, and its list can be chosen and undone", async () => {
  await page.getByRole("link", { name: "2. Pick by score" }).click();
  await page.getByRole("button", { name: "Undo last choice" }).click();
  claude.state.requests = [];
  await page.getByRole("button", { name: "Check 70" }).click();
  await page.getByText("70 people checked for").waitFor();
  await page.getByText("Looks fake: 30. Looks real: 40.").waitFor();
  const asked = claude.state.requests.flatMap((r) => r.body.messages[0].content.split("\n").map((l) => JSON.parse(l).username));
  assert.equal(asked.length, 70);
  assert.equal(asked.includes("bffqqq99999"), false, "friends are not sent to the AI");
  await shot("3b-ai-checked");
  await page.getByRole("button", { name: "Choose the 30 that look fake" }).click();
  await page.getByText("Chosen for removal: 30 people.").waitFor();
  assert.equal(removed().length, 0, "the AI must never remove anyone");
});

step("try three first", async () => {
  await page.getByRole("link", { name: "Next: remove 30" }).click();
  await page.getByLabel("Only this many now").fill("3");
  await page.getByRole("button", { name: "Start removing" }).click();
  await shot("4-confirm");
  await page.getByText("Remove 3 people from your followers?").waitFor();
  assert.equal(removed().length, 0, "nothing may happen before confirming");
  await page.getByRole("button", { name: "Yes, remove 3" }).click();
  await page.getByText("3 removed and double-checked.").waitFor();
  assert.equal(removed().length, 3);
  await page.getByText("27 people chosen. Nobody else will be removed.").waitFor();
  await shot("5-three-done");
});

step("a daily clean-up waits for tomorrow, then continues with the choices as they are then", async () => {
  await page.getByLabel("Only this many now").fill("");
  await page.getByLabel("Most per day").fill("5");
  await page.getByLabel("Continue every day by itself").check();
  await page.getByRole("button", { name: "Start removing" }).click();
  await page.getByText("today, then up to 5 a day until all 27 are gone").waitFor();
  await shot("5a-daily-confirm");
  await page.getByRole("button", { name: "Yes, start the daily clean-up" }).click();
  await page.getByText("That's the limit for today.").waitFor();
  await page.getByText("Next run:").waitFor();
  assert.equal(removed().length, 5);
  await shot("5b-daily-waiting");

  // One day later: yesterday's removals are a day old, and one person was spared meanwhile.
  const file = join(dir, "data", "removals.json");
  const history = JSON.parse(readFileSync(file, "utf8"));
  for (const r of Object.values(history.accounts)) r.at = new Date(Date.parse(r.at) - 24 * 3600_000).toISOString();
  writeFileSync(file, JSON.stringify(history));
  const spared = await page.evaluate(() => {
    const list = JSON.parse(localStorage.ifr_followers);
    const f = list.find((x) => x.approved === true && !x.removal);
    f.approved = null;
    localStorage.ifr_followers = JSON.stringify(list);
    localStorage.ifr_daily = JSON.stringify({ ...JSON.parse(localStorage.ifr_daily), nextAt: new Date(Date.now() - 1000).toISOString() });
    return f.username;
  });
  await page.goto(APP); // any page will do
  await page.getByText("Removing followers ·").waitFor();
  await page.getByText("Removing followers ·").waitFor({ state: "detached" });
  assert.equal(removed().length, 10);
  assert.equal(removed().includes(spared), false, "someone un-chosen in between must be left alone");

  await page.getByRole("link", { name: "3. Remove" }).click();
  await page.getByText("Still to go: 19 people.").waitFor();
  await page.getByRole("button", { name: "Turn off" }).click();
  await page.evaluate((name) => {
    const list = JSON.parse(localStorage.ifr_followers);
    list.find((x) => x.username === name).approved = true;
    localStorage.ifr_followers = JSON.stringify(list);
  }, spared);
  await page.reload();
  await page.getByText("20 people chosen. Nobody else will be removed.").waitFor();
});

step("reload in the middle, stop, and continue", async () => {
  await page.getByLabel("Only this many now").fill("");
  await page.getByRole("button", { name: "Start removing" }).click();
  await page.getByRole("button", { name: "Yes, remove 20" }).click();
  await page.getByText("Removing followers…").waitFor();
  await page.waitForFunction(() => /\[3\/20\]/.test(document.body.innerText));
  await page.reload();
  await page.getByText("Removing followers…").waitFor();
  await shot("6-running");
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await page.getByText(/^Stopped\. \d+ removed/).waitFor();
  const now = removed().length;
  assert.ok(now > 10 && now < 30, `${now} removed`);

  // Another page: the results must still be saved.
  await page.getByText(`${30 - now} people chosen`).waitFor();
  await page.getByRole("button", { name: "Start removing" }).click();
  await page.getByRole("button", { name: /^Yes, remove/ }).click();
  await page.getByText("Removing followers…").waitFor();
  await page.getByRole("link", { name: "Dashboard" }).click();
  await page.getByText("Removing followers ·").waitFor();
  await page.getByText("Removing followers ·").waitFor({ state: "detached" });
  await shot("7-dashboard");
  assert.deepEqual(removed().sort(), bots.map((b) => b.username).sort());
  assert.equal(mock.state.log.some((l) => l.action === "UNFOLLOW"), false);
  assert.equal(mock.state.followers.length, 60);
  await page.getByRole("link", { name: "3. Remove" }).click();
  await page.getByText("Nobody is chosen for removal.").waitFor();
});

step("review with the keyboard, and undo", async () => {
  await page.getByRole("link", { name: "Review one by one" }).first().click();
  await heading("Review one by one").waitFor();
  await page.getByRole("button", { name: "@bffqqq99999" }).click();
  await page.getByRole("dialog").waitFor();
  await shot("8-review");
  await page.keyboard.press("k");
  await page.getByText("Keeping @bffqqq99999").waitFor();
  await page.getByRole("dialog").waitFor(); // moved on to the next person
  await page.keyboard.press("x");
  await page.getByText("chosen for removal").waitFor();
  await page.keyboard.press("z");
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await page.getByRole("link", { name: "Kept accounts" }).click();
  await page.getByText("@bffqqq99999").waitFor();
});

step("see who left", async () => {
  mock.state.followers = mock.state.followers.filter((f) => f.username !== "friend9");
  await page.getByRole("link", { name: "Who still follows" }).click();
  await page.getByRole("button", { name: "Check now" }).click();
  await page.getByText("59 still follow you, 31 no longer do.").waitFor();
  await page.getByLabel("Show").selectOption("unfollowed");
  await page.getByLabel("Search").fill("friend9");
  await page.getByText("Left", { exact: true }).waitFor();
  await shot("9-check");
});

step("a limit from Instagram stops the run and is explained", async () => {
  mock.state.blockAfterRemovals = removed().length;
  await page.getByRole("link", { name: "Review one by one" }).first().click();
  await page.getByRole("button", { name: "Remove friend30", exact: true }).click();
  await page.getByRole("link", { name: "Next: remove 1" }).click();
  await page.getByRole("button", { name: "Start removing" }).click();
  await page.getByRole("button", { name: "Yes, remove 1" }).click();
  await page.getByText("Instagram put a temporary limit on your account.").waitFor();
  await page.getByText("Instagram limited your account recently.").waitFor();
  await page.getByText("25 / 200").waitFor();
  await shot("10-limit");
});

step("import Instagram's own export", async () => {
  const file = join(dir, "followers_1.json");
  writeFileSync(file, JSON.stringify([{ title: "", string_list_data: [{ href: "https://www.instagram.com/brand_new", value: "brand_new", timestamp: 1700000000 }] }]));
  await page.getByRole("link", { name: "Import a file" }).click();
  await page.locator("input[type=file][multiple]").setInputFiles(file);
  await page.getByText("1 accounts found").waitFor();
  await page.getByRole("button", { name: "Import 1" }).click();
  await page.getByText("1 new followers added").waitFor();
});

step("the other pages open, and nothing complained along the way", async () => {
  for (const [path, title] of [["/rules", "Scoring rules"], ["/settings", "AI settings"], ["/connect", "Load your followers"]]) {
    await page.goto(APP + path);
    await heading(title).waitFor();
    await shot(`11${path.replace("/", "-")}`);
  }
  assert.deepEqual(problems, []);
});

step("every page fits on a phone", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ["/", "/connect", "/cleanup", "/review", "/unfollow", "/import", "/cross-check", "/whitelist", "/rules", "/settings"]) {
    await page.goto(APP + path);
    await page.locator("h1").waitFor();
    const extra = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(extra <= 0, `${path} is ${extra}px too wide`);
    await shot(`12-phone${path.replace("/", "-")}`);
  }
  await page.goto(`${APP}/review`);
  const keep = await page.getByRole("button", { name: /^Keep / }).first().boundingBox();
  assert.ok(keep.x + keep.width <= 390, "the Keep button is cut off");
});
