/** The four jobs: collect, check, scan and remove. Each one can be stopped and resumed. */

import { join } from "node:path";
import { IgError, STOP_KINDS } from "./instagram.mjs";
import { PACES, cooldownUntil, removedToday } from "./limits.mjs";
import { DATA_DIR, between, emit, log, readJson, sleep, writeJson } from "./util.mjs";

export const REMOVALS_FILE = join(DATA_DIR, "removals.json");
export const COLLECT_FILE = join(DATA_DIR, "followers.json");

/** Waits in short steps so Stop reacts quickly. */
export async function pause(ms, control) {
  const step = 500;
  for (let left = ms; left > 0 && !control.stopping; left -= step) await sleep(Math.min(step, left));
}

// ── Collect ──

export async function collectList(ig, kind, total, control, { people = new Map(), cursor = null } = {}) {
  const continuedAt = cursor;
  let reachedEnd = false;
  let blockedWaits = 0;
  let problem = null;

  while (!control.stopping) {
    let page;
    try {
      page = await ig.listPage(kind, cursor);
    } catch (err) {
      const waits = [60_000, 180_000];
      if (err.kind === "blocked" && blockedWaits < waits.length) {
        const ms = waits[blockedWaits++];
        log(`⏳ Instagram asked to slow down. Waiting ${ms / 60_000} min, then continuing from the same place...`);
        await pause(ms, control);
        continue;
      }
      if (cursor && cursor === continuedAt && !STOP_KINDS.has(err.kind) && err.kind !== "network") {
        log("ℹ️ Can't continue from last time, so I'm starting from the top.");
        cursor = null;
        continue;
      }
      if (people.size === 0) throw err;
      problem = err.message;
      break;
    }
    for (const u of page.users) people.set(u.username, u);
    emit("progress", { phase: kind, current: people.size, total });
    log(`📥 ${people.size}${total ? ` of about ${total}` : ""} ${kind}`);
    if (!page.next || page.next === cursor) {
      reachedEnd = true;
      break;
    }
    cursor = page.next;
    await pause(between(1500, 3500), control);
  }
  return { people, reachedEnd, problem, cursor };
}

/**
 * Instagram's list sometimes ends early. Search a–z to find people it left out.
 * Search returns up to 50 per query, so a full answer means "look deeper".
 */
async function fillGaps(ig, people, total, control) {
  const letters = "abcdefghijklmnopqrstuvwxyz0123456789_.";
  const queue = [...letters];
  while (queue.length && people.size < total && !control.stopping) {
    const prefix = queue.shift();
    const hits = await ig.searchFollowers(prefix);
    const before = people.size;
    for (const u of hits) if (!people.has(u.username)) people.set(u.username, u);
    if (people.size > before) log(`🔎 "${prefix}": ${people.size - before} more · ${people.size} total`);
    emit("progress", { phase: "gaps", current: people.size, total });
    if (hits.length >= 45 && prefix.length < 3) queue.push(...[...letters].map((c) => prefix + c));
    await pause(between(900, 1600), control);
  }
}

/** A list that was cut short less than a day ago: carry on from there instead of asking for it all again. */
function unfinishedList(username) {
  const saved = readJson(COLLECT_FILE);
  if (!saved?.cursor || saved.username !== username || Date.now() - new Date(saved.fetchedAt) > 24 * 3600_000) return undefined;
  // Leave out people removed since then, or they would look like they came back.
  const { accounts } = loadRemovals();
  const still = saved.followers.filter((u) => !(accounts[u.username]?.status !== "failed" && accounts[u.username]?.at > saved.fetchedAt));
  log(`↩️ Continuing last time's list (${still.length} already loaded)`);
  return { cursor: saved.cursor, people: new Map(still.map((u) => [u.username, u])) };
}

/** `total` can include deactivated accounts Instagram never lists, so allow a small gap. */
const looksComplete = (count, total) => total === null || count >= total * 0.95;

export async function collect(ig, { following = true } = {}, control) {
  const me = await ig.me();
  log(`👤 Logged in as @${me.username}${me.followers !== null ? ` · ${me.followers} followers` : ""}`);

  const { people, reachedEnd, problem, cursor } = await collectList(ig, "followers", me.followers, control, unfinishedList(me.username));
  if (problem) log(`⚠️ The list stopped early: ${problem}`);

  if (reachedEnd && !looksComplete(people.size, me.followers) && !control.stopping) {
    log(`🔎 Instagram listed ${people.size} of ${me.followers}. Searching a–z for the rest...`);
    try {
      await fillGaps(ig, people, me.followers, control);
    } catch (err) {
      log(`⚠️ Search stopped early: ${err.message}`);
    }
  }

  // Knowing who you follow lets the app protect your friends from bulk cleanup.
  let followingComplete = false;
  if (following && !problem && !control.stopping) {
    log("👥 Checking who you follow, so friends are protected...");
    try {
      const mine = await collectList(ig, "following", me.following, control);
      followingComplete = mine.reachedEnd && looksComplete(mine.people.size, me.following);
      for (const u of people.values()) {
        if (mine.people.has(u.username)) u.you_follow = true;
        else if (followingComplete) u.you_follow = false;
      }
    } catch (err) {
      log(`⚠️ Could not load who you follow: ${err.message}`);
    }
  }

  const result = {
    username: me.username,
    total: me.followers,
    complete: reachedEnd && looksComplete(people.size, me.followers),
    followingComplete,
    fetchedAt: new Date().toISOString(),
    cursor: reachedEnd ? null : cursor,
    followers: [...people.values()],
  };
  writeJson(COLLECT_FILE, result);
  log(`✅ ${result.followers.length} followers saved${result.complete ? "" : " (the list may be incomplete)"}`);
  return result;
}

// ── Is search still telling the truth? ──

/**
 * When Instagram throttles an account, search can come back empty without an
 * error, which looks the same as "they left". So look up someone we know follows
 * you: if even they are missing, we're being throttled.
 */
class SearchProbe {
  constructor(ig, avoid) {
    this.ig = ig;
    this.avoid = avoid;
    this.known = null;
  }
  async prepare() {
    this.known = null;
    let cursor = null;
    // Your newest followers may all be junk on the removal list, so look a few pages in.
    for (let i = 0; i < 4 && !this.known; i++) {
      const { users, next } = await this.ig.listPage("followers", cursor);
      this.known = users.find((u) => !this.avoid.has(u.username))?.username ?? null;
      // No one to keep in sight yet: someone still waiting to be removed works for now.
      if (!this.known && (!next || i === 3)) {
        this.known = users.at(-1)?.username ?? null;
        break;
      }
      cursor = next;
    }
  }
  /** Call after a removal, in case it was the person we were using as proof. */
  async removed(username) {
    this.avoid.delete(username);
    if (username === this.known) await this.prepare();
  }
  async assertWorking() {
    if (!this.known) return;
    if (!(await this.ig.findFollower(this.known))) {
      throw new IgError("blocked", "Instagram's follower search stopped answering, which usually means a temporary limit.");
    }
  }
}

// ── Check: who from my saved list still follows me? ──

export async function check(ig, accounts, control) {
  const me = await ig.me();
  log(`👤 Logged in as @${me.username}. Comparing ${accounts.length} saved accounts with your live list...`);
  const { people, reachedEnd, problem } = await collectList(ig, "followers", me.followers, control);
  if (problem) log(`⚠️ The list stopped early: ${problem}`);

  const here = accounts.filter((a) => people.has(a.username)).map((a) => ({ username: a.username, status: "verified" }));
  const missing = accounts.filter((a) => !people.has(a.username));
  emit("checks", { results: here });
  const stats = { verified: here.length, unfollowed: 0, errors: 0 };
  const total = accounts.length;
  emit("progress", { phase: "check", current: here.length, total, ...stats });

  // The list alone can miss people, so look each missing person up before calling them gone.
  const probe = new SearchProbe(ig, new Set(missing.map((m) => m.username)));
  probe.known = people.keys().next().value ?? null;
  let unproven = [];
  const flush = async () => {
    if (!unproven.length) return;
    await probe.assertWorking();
    stats.unfollowed += unproven.length;
    emit("checks", { results: unproven.map((username) => ({ username, status: "unfollowed" })) });
    unproven = [];
  };

  if (missing.length) log(`🔎 ${missing.length} not in the list. Double-checking each one...`);
  let looked = 0;
  for (const { username } of missing) {
    if (control.stopping) break;
    if (await ig.findFollower(username)) {
      stats.verified++;
      emit("checks", { results: [{ username, status: "verified" }] });
    } else {
      unproven.push(username);
      log(`↪️ @${username} no longer follows you`);
      if (unproven.length >= 10) await flush();
    }
    looked++;
    emit("progress", { phase: "check", current: here.length + looked, total, ...stats });
    await pause(between(1000, 2000), control);
  }
  await flush();

  const saved = new Set(accounts.map((a) => a.username));
  const newFollowers = [...people.keys()].filter((u) => !saved.has(u)).length;
  log(`✅ ${stats.verified} still follow you · ${stats.unfollowed} left · ${newFollowers} new since your last import`);
  return { ...stats, newFollowers, complete: reachedEnd && looked === missing.length };
}

// ── Scan: load post, follower and bio details so scores mean something ──

export async function scan(ig, accounts, { limit = 150 } = {}, control) {
  const todo = accounts.slice(0, limit);
  log(`🔬 Loading details for ${todo.length} profiles...`);
  let done = 0;
  let failed = 0;
  for (const account of todo) {
    if (control.stopping) break;
    try {
      const profile = await ig.profile({ pk: account.id, username: account.username });
      if (profile) {
        emit("profile", { username: account.username, profile });
        log(`✓ @${account.username} · ${profile.followers_count ?? "?"} followers · ${profile.posts_count ?? "?"} posts`);
      } else {
        emit("profile", { username: account.username, missing: true });
        log(`∅ @${account.username} no longer exists`);
      }
    } catch (err) {
      if (STOP_KINDS.has(err.kind)) throw err;
      failed++;
      log(`⚠️ @${account.username}: ${err.message}`);
      if (failed >= 5 && done === failed - 1) throw err; // nothing works: stop wasting requests
    }
    done++;
    emit("progress", { phase: "scan", current: done, total: todo.length });
    if (done < todo.length) await pause(between(3500, 7000), control);
  }
  return { scanned: done - failed, failed, remaining: accounts.length - done };
}

// ── Remove ──

export function loadRemovals() {
  const saved = readJson(REMOVALS_FILE, {});
  return { accounts: saved?.accounts || {}, block: saved?.block || null };
}

/** Skip people we already dealt with, unless they were seen following you again after that. */
export function pendingAccounts(accounts, history) {
  return accounts.filter((a) => {
    const past = history.accounts[a.username];
    if (!past || past.status === "failed") return true;
    return Boolean(a.seen_at && new Date(a.seen_at) > new Date(past.at));
  });
}

export async function remove(ig, accounts, options, control) {
  const { pace = "safe", dailyLimit, limit = Infinity, engine = "auto", force = false } = options;
  const speed = PACES[pace];
  if (!speed) throw new Error(`Unknown pace "${pace}". Use one of: ${Object.keys(PACES).join(", ")}`);
  const maxToday = dailyLimit ?? speed.perDay;

  const history = loadRemovals();
  const until = cooldownUntil(history);
  if (until && !force) {
    throw new IgError("cooldown", `Instagram limited this account recently. Best to wait until ${until.toLocaleString()}.`);
  }
  if (until) log("⚠️ Continuing even though Instagram limited this account recently.");

  const todo = pendingAccounts(accounts, history);
  const stats = { removed: 0, gone: 0, failed: 0 };
  const total = todo.length;
  const alreadyDone = accounts.length - total;
  if (alreadyDone) log(`↩️ Skipping ${alreadyDone} already handled in earlier runs`);
  if (!total) return { ...stats, total, stoppedBy: null };

  const me = await ig.me();
  log(`👤 Logged in as @${me.username}`);
  if (todo.some((a) => a.username === me.username)) throw new Error("Your own account is in the list. Please re-import.");
  log(`🎯 ${total} to remove · pace "${pace}" · up to ${maxToday} a day (${removedToday(history)} so far today)`);
  emit("progress", { phase: "remove", current: 0, total, ...stats, today: removedToday(history), maxToday });

  const probe = new SearchProbe(ig, new Set(todo.map((a) => a.username)));
  await probe.prepare();

  const record = (username, status, extra = {}) => {
    history.accounts[username] = { status, at: new Date().toISOString(), ...extra };
    writeJson(REMOVALS_FILE, history);
    emit("result", { username, status, ...extra });
  };

  // "Gone" results wait here until the probe proves search is working.
  let unproven = [];
  const settleGone = async () => {
    if (!unproven.length) return;
    await probe.assertWorking();
    for (const username of unproven) record(username, "gone");
    unproven = [];
  };

  let useRequest = engine !== "click";
  let processed = 0;
  let failuresInARow = 0;
  let stoppedBy = null;

  const removeVerified = async (person) => {
    if (useRequest) {
      try {
        const confirmed = await ig.removeByRequest(person.pk);
        if (confirmed) return true;
      } catch (err) {
        if (STOP_KINDS.has(err.kind) || engine === "request") throw err;
        // No answer doesn't mean it failed. Look them up before trying anything else.
        if (err.kind === "network") {
          await sleep(3000);
          if (!(await ig.findFollower(person.username))) return true;
        }
        log("ℹ️ Direct removal isn't available, so I'll click through the Followers window instead.");
        useRequest = false;
      }
    }
    if (!useRequest) await ig.removeByClicking(person.username);
    // Never report success on trust: look them up again.
    await sleep(1500);
    if (!(await ig.findFollower(person.username))) {
      await probe.assertWorking();
      return true;
    }
    if (useRequest && engine === "auto") {
      useRequest = false;
      await ig.removeByClicking(person.username);
      await sleep(1500);
      if (!(await ig.findFollower(person.username))) {
        await probe.assertWorking();
        return true;
      }
    }
    return false;
  };

  try {
    for (const { username } of todo) {
      if (control.stopping) { stoppedBy = "user"; break; }
      if (stats.removed >= limit) { stoppedBy = "limit"; break; }
      if (removedToday(history) >= maxToday) { stoppedBy = "daily"; break; }

      const label = `[${processed + 1}/${total}]`;
      let removedOne = false;
      try {
        const person = await ig.findFollower(username);
        if (!person) {
          stats.gone++;
          unproven.push(username);
          log(`${label} ↪️ @${username} already doesn't follow you`);
          if (unproven.length >= 3) await settleGone();
        } else if (await removeVerified(person)) {
          stats.removed++;
          removedOne = true;
          failuresInARow = 0;
          log(`${label} ✅ @${username} removed`);
          record(username, "removed");
          await probe.removed(username);
        } else {
          throw new IgError("unsupported", "Instagram accepted the request but they still follow you.");
        }
      } catch (err) {
        if (STOP_KINDS.has(err.kind) || ig.page.isClosed()) throw err;
        stats.failed++;
        failuresInARow++;
        log(`${label} ❌ @${username}: ${err.message}`);
        record(username, "failed", { error: err.message });
        await ig.closeDialogs().catch(() => {});
        if (failuresInARow >= 5) throw new Error("5 removals failed in a row, so I stopped. Instagram's page may have changed.");
      }
      processed++;
      emit("progress", { phase: "remove", current: processed, total, ...stats, today: removedToday(history), maxToday });

      if (processed < total && !control.stopping) {
        const base = Number.isFinite(speed.perHour) ? 3600_000 / speed.perHour : 1000;
        // Looking someone up is light, so only a real removal gets the full wait.
        await pause(removedOne ? between(base * 0.65, base * 1.35) : between(1500, 3000), control);
      }
    }
    await settleGone();
  } catch (err) {
    stats.gone -= unproven.length;
    if (err.kind === "blocked" || err.kind === "challenge") {
      history.block = { at: new Date().toISOString(), reason: err.message };
      writeJson(REMOVALS_FILE, history);
    }
    err.stats = stats;
    throw err;
  }

  if (history.block && stats.removed > 0) {
    history.block = null;
    writeJson(REMOVALS_FILE, history);
  }
  log(`🏁 ${stats.removed} removed · ${stats.gone} already gone · ${stats.failed} failed · ${total - processed} left`);
  return { ...stats, total, remaining: total - processed, stoppedBy };
}
