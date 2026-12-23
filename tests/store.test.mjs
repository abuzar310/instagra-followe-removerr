import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

// A browser-like localStorage with a size limit.
let quota = 5_000_000;
const data = new Map();
globalThis.window = {};
globalThis.localStorage = {
  getItem: (k) => data.get(k) ?? null,
  setItem: (k, v) => {
    if (v.length > quota) throw new Error("QuotaExceededError");
    data.set(k, v);
  },
  removeItem: (k) => data.delete(k),
};

const store = await import("../src/lib/store.ts");
const { parseFollowerJson, parseFollowerHtml, toCount } = await import("../src/lib/import-data.ts");

beforeEach(() => {
  quota = 5_000_000;
  store.clearAll();
  store.clearWhitelist();
  store.resetRules();
});

const list = (username, more = {}) => ({ pk: `9${username.length}${username.charCodeAt(0)}`, username, full_name: "Some Name", profile_pic_url: "https://x.cdninstagram.com/a.jpg", has_anonymous_profile_picture: false, is_private: false, is_verified: false, ...more });
const get = (username) => store.getFollowers().find((f) => f.username === username);

test("an ordinary person from the follower list is not flagged just because counts are unknown", () => {
  store.importFollowers([list("priya.sharma")], "t");
  assert.equal(get("priya.sharma").suspicion_score, 0);
  assert.equal(get("priya.sharma").followers_count, null);
  assert.equal(get("priya.sharma").detail, "basic");
});

test("a typical bot scores high once scanned, a quiet real person does not", () => {
  store.importFollowers([
    list("xkrtz83921", { full_name: "", has_anonymous_profile_picture: true }),
    list("quiet_rahul", { is_private: true }),
  ], "t");
  assert.ok(get("xkrtz83921").suspicion_score >= 30);
  store.applyScans([
    { username: "xkrtz83921", profile: { username: "xkrtz83921", followers_count: 3, following_count: 5200, posts_count: 0, biography: "", has_profile_pic: false } },
    { username: "quiet_rahul", profile: { username: "quiet_rahul", full_name: "Rahul", followers_count: 210, following_count: 700, posts_count: 0, biography: "", has_profile_pic: true } },
  ]);
  assert.ok(get("xkrtz83921").suspicion_score >= 60);
  assert.ok(get("quiet_rahul").suspicion_score < 30);
  assert.equal(get("quiet_rahul").detail, "full");
});

test('"equals 0" rules work on numbers', () => {
  store.importFollowers([{ username: "someone", followers_count: 500, following_count: 400, posts_count: 0, biography: "hi" }], "t");
  assert.ok(get("someone").suspicion_reasons.includes("Zero posts"));
});

test("data saved by the old version is repaired", () => {
  const old = { id: "1", username: "old_friend", full_name: "Old Friend", biography: "", followers_count: 0, following_count: 0, posts_count: 0, has_profile_pic: true, profile_pic_url: "x", is_private: false, is_verified: false, is_business: false, account_age_days: null, suspicion_score: 90, suspicion_reasons: ["Zero followers"], reviewed: false, approved: null, notes: "", created_at: "2026-01-01", import_batch: "b" };
  store.importBackup({ version: 1, exportedAt: "", followers: [old], rules: [], batches: [], whitelist: [] });
  assert.equal(get("old_friend").posts_count, null);
  assert.equal(get("old_friend").suspicion_score, 0);
});

test("Instagram's official export works (JSON and HTML)", () => {
  const rows = parseFollowerJson([
    { title: "", media_list_data: [], string_list_data: [{ href: "https://www.instagram.com/first.one", value: "first.one", timestamp: 1700000000 }] },
    { title: "second_one", string_list_data: [{ href: "https://www.instagram.com/_u/second_one", timestamp: 1700000001 }] },
  ]);
  assert.deepEqual(rows.map((r) => r.username), ["first.one", "second_one"]);
  store.importFollowers(rows, "followers_1.json");
  assert.equal(get("first.one").detail, "name");
  assert.equal(get("first.one").suspicion_score, 0);
  assert.equal(get("first.one").followed_at, "2023-11-14T22:13:20.000Z");
  assert.deepEqual(parseFollowerHtml('<a target="_blank" href="https://www.instagram.com/abc_1">abc_1</a>'), [{ username: "abc_1" }]);
  assert.throws(() => parseFollowerJson({ relationships_following: [] }), /people you follow/);
});

test("numbers in files", () => {
  assert.equal(toCount("1,234"), 1234);
  assert.equal(toCount("12.5K"), 12500);
  assert.equal(toCount(""), null);
  assert.equal(toCount("n/a"), null);
});

test("importing again keeps decisions and scans, and brings back people who re-followed", () => {
  store.importFollowers([list("aaaa"), list("bbbbb")], "t");
  store.applyScans([{ username: "aaaa", profile: { username: "aaaa", followers_count: 9, following_count: 90, posts_count: 1, biography: "x" } }]);
  store.updateFollower(get("aaaa").id, { notes: "met in Goa" });
  store.markForRemoval([get("bbbbb").id]);
  const inMinutes = (n) => new Date(Date.now() + n * 60_000).toISOString();
  store.applyRemovals([{ username: "bbbbb", status: "removed", at: inMinutes(1) }]);
  assert.equal(store.getAccountsToRemove().length, 0);

  // A list downloaded before the removal says nothing about now.
  store.importFollowers([list("bbbbb")], "old download", inMinutes(0));
  assert.equal(get("bbbbb").removal.status, "removed");

  const r = store.importFollowers([list("aaaa"), list("bbbbb")], "t2", inMinutes(2));
  assert.deepEqual([r.count, r.updated], [0, 2]);
  assert.equal(get("aaaa").followers_count, 9);
  assert.equal(get("aaaa").notes, "met in Goa");
  assert.equal(get("bbbbb").removal, undefined);
  assert.equal(get("bbbbb").approved, null);
});

test("bulk cleanup never touches friends, verified or kept people, and can be undone", () => {
  const junk = { full_name: "", has_anonymous_profile_picture: true };
  store.importFollowers([
    list("bcdfg11111", junk),
    list("friend22222", { ...junk, you_follow: true }),
    list("famous333333", { ...junk, is_verified: true }),
    list("kept4444444444", junk),
  ], "t");
  store.markKeep([get("kept4444444444").id]);
  const { ids } = store.approveAboveScore(30);
  assert.deepEqual(store.getAccountsToRemove().map((f) => f.username), ["bcdfg11111"]);
  assert.equal(store.revertApprovals(ids), 1);
  assert.equal(store.getAccountsToRemove().length, 0);
});

test("a full browser storage drops photo links instead of losing the import", () => {
  const people = Array.from({ length: 300 }, (_, i) => list(`user_name_${i}`, { pk: String(i + 1), profile_pic_url: `https://x.cdninstagram.com/${"a".repeat(400)}` }));
  quota = 220_000;
  store.importFollowers(people, "t");
  assert.equal(store.getFollowers().length, 300);
  assert.equal(get("user_name_5").profile_pic_url, "");
  quota = 1000;
  assert.throws(() => store.importFollowers([list("one_more")], "t"), /storage is full/);
});

test("5,000 bulk decisions are quick", () => {
  store.importFollowers(Array.from({ length: 5000 }, (_, i) => list(`u${i}`, { pk: String(i + 1), profile_pic_url: "" })), "t");
  const start = performance.now();
  store.markForRemoval(store.getFollowers().map((f) => f.id));
  assert.equal(store.getAccountsToRemove().length, 5000);
  assert.ok(performance.now() - start < 2000);
});

test("CSV export cannot smuggle spreadsheet formulas", () => {
  store.importFollowers([list("sneaky", { full_name: '=HYPERLINK("http://x")' })], "t");
  assert.match(store.exportCSV(store.getFollowers()), /"'=HYPERLINK\(""http:\/\/x""\)"/);
});

test("AI answers: fakes can be chosen together, people who look real are left out, and a scan asks again", () => {
  store.importFollowers([list("xkrtz80137", { full_name: "", has_anonymous_profile_picture: true }), list("qwrtp99999", { full_name: "", has_anonymous_profile_picture: true }), list("zzbbnn55555", { you_follow: true, full_name: "" }), list("maria")], "a");
  const say = (username, verdict, confidence, detail = "basic") => store.saveAiAnswers(new Map([[get(username).id, { verdict, confidence, reasoning: "", analyzed_at: "", detail }]]));
  assert.deepEqual(store.getAiQueue().map((f) => f.username).at(-1), "maria", "most suspicious first");
  assert.equal(store.getAiQueue().length, 3, "friends are not sent");

  assert.equal(store.getCleanupCandidates(30).length, 2);
  say("xkrtz80137", "real", 90);
  say("qwrtp99999", "bot", 95);
  say("maria", "bot", 60);
  say("zzbbnn55555", "bot", 99);
  assert.deepEqual(store.getCleanupCandidates(30).map((f) => f.username), ["qwrtp99999"]);
  assert.deepEqual(store.getAiFakes().map((f) => f.username), ["qwrtp99999"], "not when unsure, never a friend");
  assert.equal(store.getAiQueue().length, 0);

  assert.equal(store.approveAiFakes().count, 1);
  assert.deepEqual(store.getAccountsToRemove().map((f) => f.username), ["qwrtp99999"]);
  store.revertApprovals(store.getLastCleanupUndoIds());
  assert.equal(store.getAccountsToRemove().length, 0);

  store.updateFollower(get("maria").id, { detail: "full" });
  assert.deepEqual(store.getAiQueue().map((f) => f.username), ["maria"]);
});
