/** When a clean-up of several days continues, waits or ends. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { afterRun } from "../src/lib/daily.ts";

const now = Date.parse("2026-01-10T12:00:00Z");
const plan = { pace: "normal", perDay: 400, nextAt: "2026-01-11T09:00:00.000Z", job: "a", limited: false };
const hoursAway = (p) => (Date.parse(p.nextAt) - now) / 3600_000;

test("a finished day waits for the next one", () => {
  assert.deepEqual(afterRun(plan, { stoppedBy: "daily" }, now), { ...plan, job: null });
});

test("it ends when everyone is gone, when stopped by hand, or when a person is needed", () => {
  assert.equal(afterRun(plan, { stoppedBy: null }, now), null);
  assert.equal(afterRun(plan, { stopped: true, stoppedBy: "user" }, now), null);
  for (const error of ["challenge", "logged_out", "unsupported", "error"]) assert.equal(afterRun(plan, { error }, now), null);
});

test("after a limit it stays away for over a day, then goes slower, and a second limit ends it", () => {
  const slower = afterRun(plan, { error: "blocked" }, now);
  assert.equal(slower.pace, "safe");
  assert.equal(slower.perDay, 200);
  assert.ok(hoursAway(slower) > 24);
  assert.equal(afterRun(slower, { error: "blocked" }, now), null);

  // A good day in between clears the warning but keeps the lower number.
  const recovered = afterRun(slower, { stoppedBy: "daily" }, now);
  assert.equal(recovered.limited, false);
  assert.equal(recovered.perDay, 200);
  assert.equal(afterRun(recovered, { error: "blocked" }, now).perDay, 100);
  assert.ok(hoursAway(afterRun(plan, { error: "cooldown" }, now)) > 24);
});
