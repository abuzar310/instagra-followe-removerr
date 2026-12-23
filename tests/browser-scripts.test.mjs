/** The console scripts and the extension, run in a real page of the mock Instagram. */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { chromium } from "playwright";
import { generateScraperScript } from "../src/lib/ig-scraper-script.ts";
import { generateUnfollowScript } from "../src/lib/ig-unfollow-script.ts";
import { parseFollowerJson } from "../src/lib/import-data.ts";
import { makePeople, startMock } from "./mock-instagram.mjs";

const EXTENSION = readFileSync(join(import.meta.dirname, "..", "extension", "content.js"), "utf8");
const FAKE_CHROME = `
  window.chrome = { store: {}, runtime: { sendMessage: async () => {}, onMessage: { addListener: (f) => (window.tell = (m) => new Promise((r) => f(m, {}, r))) } } };
  chrome.storage = { local: { get: async () => ({ ...chrome.store }), set: async (v) => { Object.assign(chrome.store, JSON.parse(JSON.stringify(v))); } } };`;
const fast = { perDay: 200, waitMs: 10 };

let browser;
before(async () => { browser = await chromium.launch(process.env.IFR_BROWSER_PATH ? { executablePath: process.env.IFR_BROWSER_PATH } : {}); });
after(() => browser.close());

async function onInstagram(options, fn) {
  const mock = await startMock(options);
  const context = await browser.newContext();
  const page = await context.newPage();
  const said = [];
  page.on("console", (m) => said.push(m.text()));
  page.on("dialog", (d) => d.accept());
  await page.goto(`${mock.url}/mock/login`);
  await page.goto(`${mock.url}/`);
  try { await fn({ mock, page, said }); } finally { await context.close(); await mock.close(); }
}
const actions = (mock) => mock.state.log.map((l) => `${l.action} ${l.username ?? l.id}`);
async function until(page, check) {
  for (let i = 0; i < 200; i++) {
    const { job } = await page.evaluate(() => window.tell({ action: "status" }));
    if (check(job)) return job;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("Waited 10 seconds for the extension.");
}
const settled = (page) => until(page, (job) => !job.running);

describe("in the browser", { concurrency: 3 }, () => {
  test("console script: saves a list the app can read, with friends marked", () => {
    const followers = makePeople(8);
    return onInstagram({ followers, following: followers.slice(0, 2) }, async ({ page }) => {
      const [download] = await Promise.all([page.waitForEvent("download"), page.evaluate(generateScraperScript())]);
      const rows = parseFollowerJson(JSON.parse(readFileSync(await download.path(), "utf8")));
      assert.equal(rows.length, 8);
      assert.deepEqual(rows.filter((r) => r.you_follow).map((r) => r.username), ["person1", "person2"]);
    });
  });

  test("console script: removes only the chosen followers and never unfollows anyone", () =>
    onInstagram({ followers: makePeople(12) }, async ({ mock, page, said }) => {
      await page.evaluate(generateUnfollowScript([{ username: "Person1" }, { username: "left_me" }, { username: "person3" }], fast));
      assert.deepEqual(actions(mock), ["remove person1", "remove person3"], said.join("\n"));
    }));

  test("console script: stops at the first limit and continues later", () =>
    onInstagram({ followers: makePeople(6), blockAfterRemovals: 1 }, async ({ mock, page, said }) => {
      const script = generateUnfollowScript(makePeople(4), fast);
      await page.evaluate(script);
      assert.deepEqual(actions(mock), ["remove person1"]);
      assert.match(said.join("\n"), /Stopped/);
      mock.state.blockAfterRemovals = null;
      await page.evaluate(script);
      assert.equal(mock.state.followers.length, 2);
    }));

  test("extension: loads the lists, removes the right people, and Stop works", () => {
    const followers = makePeople(12);
    return onInstagram({ followers, following: followers.slice(0, 3) }, async ({ mock, page }) => {
      await page.evaluate(FAKE_CHROME + EXTENSION);
      assert.equal((await page.evaluate(() => window.tell({ action: "status" }))).loggedIn, true);
      await page.evaluate(() => window.tell({ action: "load" }));
      await settled(page);
      const data = await page.evaluate(() => window.tell({ action: "data" }));
      assert.equal(parseFollowerJson(data).filter((r) => r.you_follow).length, 3);

      await page.evaluate((options) => window.tell({ action: "remove", names: ["person1", "nobody", "person5"], options }), fast);
      const job = await settled(page);
      assert.deepEqual(actions(mock), ["remove person1", "remove person5"], JSON.stringify(job));

      await page.evaluate(() => window.tell({ action: "remove", names: ["person6", "person7", "person8"], options: { waitMs: 4000 } }));
      await until(page, (job) => job.removed === 1);
      await page.evaluate(() => window.tell({ action: "stop" }));
      await settled(page);
      assert.equal(mock.state.followers.length, 9);
    });
  });
});
