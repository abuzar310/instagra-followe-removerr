/** Runs the real scripts in a real browser against the mock Instagram. */

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { makePeople, startMock } from "./mock-instagram.mjs";

const SCRIPTS = join(import.meta.dirname, "..", "scripts");

async function scenario(options, fn) {
  const mock = await startMock(options);
  const dir = mkdtempSync(join(tmpdir(), "ifr-test-"));
  const run = (script, args = [], { onEvent, accounts, speed = "0" } = {}) =>
    new Promise((resolve, reject) => {
      const list = join(dir, "list.json");
      if (accounts) writeFileSync(list, JSON.stringify(accounts));
      const child = spawn(process.execPath, [join(SCRIPTS, script), ...(accounts ? [list] : []), ...args, "--json"], {
        env: { ...process.env, IFR_BASE_URL: mock.url, IFR_HEADLESS: "1", IFR_SPEED: speed, IFR_DATA_DIR: join(dir, "data"), IFR_PROFILE_DIR: join(dir, "profile") },
      });
      const events = [];
      let buffer = "", stderr = "";
      child.stderr.on("data", (d) => (stderr += d));
      child.stdout.on("data", (d) => {
        buffer += d;
        const lines = buffer.split("\n");
        buffer = lines.pop();
        for (const line of lines) {
          if (!line.startsWith("@@ifr ")) continue;
          const event = JSON.parse(line.slice(6));
          events.push(event);
          onEvent?.(event, child);
        }
      });
      child.on("error", reject);
      child.on("close", (code) => {
        const of = (type) => events.filter((e) => e.type === type);
        resolve({ code, events, of, stderr, done: of("done")[0], error: of("error")[0], logs: of("log").map((l) => l.text).join("\n") });
      });
    });
  const file = (name) => JSON.parse(readFileSync(join(dir, "data", name), "utf8"));
  try {
    await fn({ mock, run, file });
  } finally {
    await mock.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

const names = (people) => people.map((p) => ({ username: p.username }));
const removedNames = (mock) => mock.state.log.filter((l) => l.action === "remove").map((l) => l.username);

describe("scripts", { concurrency: 4 }, () => {
  test("login: waits for the person, reads their real username, and stays logged in", () =>
    scenario({}, async ({ run }) => {
      const first = await run("login.mjs");
      assert.equal(first.done?.username, "testme", first.logs + first.stderr);
      assert.match(first.logs, /Log in to Instagram/);
      const second = await run("login.mjs");
      assert.equal(second.done?.username, "testme");
      assert.doesNotMatch(second.logs, /Log in to Instagram/);
    }));

  test("login: recovers from an expired login and from \"confirm it's you\"", () =>
    scenario({}, async ({ mock, run }) => {
      await run("login.mjs");
      mock.state.expired = true;
      const again = await run("login.mjs");
      assert.equal(again.done?.username, "testme", again.logs + again.stderr);
      mock.state.challenges = 3;
      const confirmed = await run("login.mjs");
      assert.equal(confirmed.done?.username, "testme", confirmed.logs + confirmed.stderr);
      assert.match(confirmed.logs, /confirm it's you/);
    }));

  test("collect: gets every page, and marks people you follow", () => {
    const followers = makePeople(120);
    return scenario({ followers, following: followers.slice(0, 7) }, async ({ run, file }) => {
      const r = await run("collect-followers.mjs");
      assert.equal(r.done?.count, 120, r.logs + r.stderr);
      assert.equal(r.done.complete, true);
      const saved = file("followers.json").followers;
      assert.equal(saved.filter((f) => f.you_follow === true).length, 7);
      assert.equal(saved.filter((f) => f.you_follow === false).length, 113);
      assert.equal(saved[0].pk, "5000");
    });
  });

  test("collect: finds people the list left out by searching", () =>
    scenario({ followers: [...makePeople(40), ...makePeople(20, { prefix: "zed", startId: 7000 })], listEndsAfter: 40 }, async ({ run }) => {
      const r = await run("collect-followers.mjs", ["--no-following"]);
      assert.equal(r.done?.count, 60, r.logs + r.stderr);
      assert.equal(r.done.complete, true);
    }));

  test("collect: after a limit, the next try continues instead of starting over", () => {
    const followers = makePeople(120);
    return scenario({ followers, pageSize: 20, listBlocksAfter: 3 }, async ({ mock, run, file }) => {
      const first = await run("collect-followers.mjs");
      assert.equal(file("followers.json").followers.length, 60, first.logs);
      assert.equal(file("followers.json").complete, false);

      mock.state.listBlocksAfter = null;
      await run("unfollow-brave.mjs", [], { accounts: names([followers[5]]) });
      assert.deepEqual(removedNames(mock), ["person6"]);
      mock.state.pagesServed = [];
      const second = await run("collect-followers.mjs");
      assert.deepEqual(mock.state.pagesServed.filter((p) => p.startsWith("followers")), ["followers:60", "followers:80", "followers:100"], second.logs);
      const saved = file("followers.json").followers.map((f) => f.username);
      assert.equal(saved.includes("person6"), false, "someone removed in between must not come back");
      assert.ok(saved.length >= 118, `${saved.length} loaded`);

      // A complete list is not continued: the next load is a fresh one.
      mock.state.pagesServed = [];
      await run("collect-followers.mjs");
      assert.equal(mock.state.pagesServed[0], "followers:0");
    });
  });

  test("remove: removes exactly the chosen people and nobody else", () => {
    // person1 is also the start of person10..person19: search returns them all.
    const followers = makePeople(30);
    const targets = [followers[0], followers[4], followers[11]];
    return scenario({ followers }, async ({ mock, run, file }) => {
      const r = await run("unfollow-brave.mjs", [], { accounts: names(targets) });
      assert.equal(r.done?.removed, 3, r.logs + r.stderr);
      assert.deepEqual(removedNames(mock).sort(), ["person1", "person12", "person5"]);
      assert.equal(mock.state.followers.length, 27);
      assert.equal(mock.state.log.some((l) => l.action === "UNFOLLOW"), false);
      assert.equal(file("removals.json").accounts.person5.status, "removed");
    });
  });

  test("remove: clicks through the Followers window when the direct request is gone", () => {
    const followers = makePeople(30);
    return scenario({ followers, removeRequest: "missing" }, async ({ mock, run }) => {
      const r = await run("unfollow-brave.mjs", [], { accounts: names([followers[0], followers[2]]) });
      assert.equal(r.done?.removed, 2, r.logs + r.stderr);
      assert.deepEqual(removedNames(mock), ["person1", "person3"]);
      assert.ok(mock.state.log.every((l) => l.via === "click"));
    });
  });

  test("remove: copes when Instagram keeps redrawing the Followers window", () => {
    const followers = makePeople(30);
    return scenario({ followers, removeRequest: "missing", redraws: 20 }, async ({ mock, run }) => {
      const r = await run("unfollow-brave.mjs", [], { accounts: names([followers[0], followers[2], followers[8]]) });
      assert.equal(r.done?.removed, 3, r.logs + r.stderr);
      assert.deepEqual(removedNames(mock), ["person1", "person3", "person9"]);
    });
  });

  test("remove: backs out if the clicked row turns into someone else", () => {
    const followers = makePeople(6);
    return scenario({ followers, removeRequest: "missing", reusesRows: true }, async ({ mock, run }) => {
      const r = await run("unfollow-brave.mjs", [], { accounts: names([followers[1]]) });
      assert.equal(r.done?.failed, 1, r.logs + r.stderr);
      assert.match(r.logs, /backed out/);
      assert.equal(mock.state.followers.length, 6);
    });
  });

  test("remove: does not believe an 'ok' that changed nothing", () => {
    const followers = makePeople(6);
    return scenario({ followers, removeRequest: "lies" }, async ({ mock, run }) => {
      const r = await run("unfollow-brave.mjs", ["--engine", "request"], { accounts: names([followers[0]]) });
      assert.equal(r.done?.removed, 0, r.logs + r.stderr);
      assert.equal(r.done.failed, 1);
      assert.equal(mock.state.followers.length, 6);
    });
  });

  test("remove: if the confirm popup never shows, nobody is removed", () => {
    const followers = makePeople(6);
    return scenario({ followers, removeRequest: "missing", confirmPopup: false }, async ({ mock, run }) => {
      const r = await run("unfollow-brave.mjs", [], { accounts: names([followers[3]]) });
      assert.equal(r.done?.failed, 1, r.logs + r.stderr);
      assert.match(r.logs, /popup did not appear/);
      assert.equal(mock.state.followers.length, 6);
    });
  });

  test("remove: stops at the first block, remembers progress, and continues later by name", () => {
    const followers = makePeople(8);
    const targets = names(followers.slice(0, 5));
    return scenario({ followers, blockAfterRemovals: 2 }, async ({ mock, run }) => {
      const first = await run("unfollow-brave.mjs", [], { accounts: targets });
      assert.equal(first.error?.kind, "blocked", first.logs + first.stderr);
      assert.equal(first.error.stats.removed, 2);

      const tooSoon = await run("unfollow-brave.mjs", [], { accounts: targets });
      assert.equal(tooSoon.error?.kind, "cooldown");
      assert.equal(removedNames(mock).length, 2);

      mock.state.blockAfterRemovals = null;
      // Order changed and the finished ones are gone from the front: must still work.
      const later = await run("unfollow-brave.mjs", ["--force"], { accounts: [...targets].reverse() });
      assert.equal(later.done?.removed, 3, later.logs + later.stderr);
      assert.deepEqual(removedNames(mock).sort(), ["person1", "person2", "person3", "person4", "person5"]);
    });
  });

  test("remove: quiet throttling is not mistaken for people having left", () => {
    const followers = makePeople(20);
    return scenario({ followers, searchGoesQuietAfter: 2 }, async ({ run, file }) => {
      const r = await run("unfollow-brave.mjs", [], { accounts: names(followers.slice(0, 10)) });
      assert.equal(r.error?.kind, "blocked", r.logs + r.stderr);
      const saved = Object.values(file("removals.json").accounts);
      assert.equal(saved.filter((a) => a.status === "gone").length, 0);
    });
  });

  test("remove: people who already left are skipped without stopping the run", () => {
    const followers = makePeople(6);
    const accounts = [...["left1", "left2", "left3", "left4", "left5"].map((username) => ({ username })), { username: "person2" }];
    return scenario({ followers }, async ({ run }) => {
      const r = await run("unfollow-brave.mjs", [], { accounts });
      assert.equal(r.done?.gone, 5, r.logs + r.stderr);
      assert.equal(r.done.removed, 1);
    });
  });

  test("remove: respects the daily limit across runs, and Stop finishes cleanly", () => {
    const followers = makePeople(10);
    return scenario({ followers }, async ({ mock, run }) => {
      const r = await run("unfollow-brave.mjs", ["--daily-limit", "2"], { accounts: names(followers) });
      assert.equal(r.done?.stoppedBy, "daily", r.logs + r.stderr);
      const again = await run("unfollow-brave.mjs", ["--daily-limit", "2"], { accounts: names(followers) });
      assert.equal(again.done?.removed, 0);
      assert.equal(mock.state.followers.length, 8);

      const stopped = await run("unfollow-brave.mjs", ["--pace", "safe"], {
        accounts: names(followers), speed: "1",
        onEvent: (e, child) => { if (e.type === "result") child.stdin.write("stop\n"); },
      });
      assert.equal(stopped.done?.stopped, true, stopped.logs + stopped.stderr);
      assert.equal(stopped.done.removed, 1);
      assert.equal(stopped.code, 0);
    });
  });

  test("check: tells who left, and doesn't trust gaps in the list", () =>
    scenario({ followers: makePeople(60), listEndsAfter: 50 }, async ({ run }) => {
      const r = await run("check-followers.mjs", [], { accounts: [{ username: "person1" }, { username: "person59" }, { username: "left_me" }] });
      const status = Object.fromEntries(r.of("checks").flatMap((e) => e.results).map((x) => [x.username, x.status]));
      assert.deepEqual(status, { person1: "verified", person59: "verified", left_me: "unfollowed" }, r.logs + r.stderr);
    }));

  test("scan: loads real counts, even when the saved id is wrong", () =>
    scenario({ followers: makePeople(3) }, async ({ run }) => {
      const accounts = [{ username: "person1", id: "5000" }, { username: "person2", id: "5002" }, { username: "deleted_one", id: "77" }];
      const r = await run("scan-profiles.mjs", [], { accounts });
      const got = Object.fromEntries(r.of("profile").map((e) => [e.username, e]));
      assert.equal(got.person1?.profile.followers_count, 200, r.logs + r.stderr);
      assert.equal(got.person2.profile.followers_count, 201);
      assert.equal(got.deleted_one.missing, true);
    }));
});
