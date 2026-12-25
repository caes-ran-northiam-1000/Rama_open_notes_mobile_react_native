import { test } from "node:test";
import assert from "node:assert/strict";
import {
  completeFocusSession, createFocusSession, normalizeFocusSession,
  pauseFocusSession, remainingFocusSeconds, startFocusSession,
} from "./focusSession.ts";

test("new sessions start paused at their selected duration", () => {
  assert.deepEqual(createFocusSession(1500, 100), {
    version: 1, durationSeconds: 1500, remainingSeconds: 1500,
    status: "paused", deadlineAt: null, updatedAt: 100,
  });
});

test("running sessions derive remaining time from an absolute deadline", () => {
  const running = startFocusSession(createFocusSession(60, 1000), 1000);
  assert.equal(running.deadlineAt, 61000);
  assert.equal(remainingFocusSeconds(running, 20100), 41);
  assert.equal(remainingFocusSeconds(running, 60999), 1);
  assert.equal(remainingFocusSeconds(running, 61000), 0);
});

test("pause preserves the remaining duration and can resume", () => {
  const running = startFocusSession(createFocusSession(120, 10000), 10000);
  const paused = pauseFocusSession(running, 34250);
  assert.equal(paused.status, "paused");
  assert.equal(paused.remainingSeconds, 96);
  assert.equal(paused.deadlineAt, null);
  const resumed = startFocusSession(paused, 50000);
  assert.equal(resumed.deadlineAt, 146000);
});

test("expired sessions complete and a completed session can restart", () => {
  const running = startFocusSession(createFocusSession(60, 0), 0);
  const completed = pauseFocusSession(running, 60000);
  assert.equal(completed.status, "completed");
  assert.equal(remainingFocusSeconds(completed, 60000), 0);
  const restarted = startFocusSession(completed, 90000);
  assert.equal(restarted.remainingSeconds, 60);
  assert.equal(restarted.deadlineAt, 150000);
});

test("malformed, unsupported, and incomplete persisted sessions are rejected", () => {
  assert.equal(normalizeFocusSession(null, 1), null);
  assert.equal(normalizeFocusSession([], 1), null);
  assert.equal(normalizeFocusSession({ version: 2 }, 1), null);
  assert.equal(normalizeFocusSession({ version: 1, status: "running", durationSeconds: 60 }, 1), null);
});

test("persisted session values are bounded", () => {
  const session = normalizeFocusSession({
    version: 1, durationSeconds: 999999, remainingSeconds: 999999,
    status: "paused", deadlineAt: 123, updatedAt: 0,
  }, 100);
  assert.equal(session?.durationSeconds, 3600);
  assert.equal(session?.remainingSeconds, 3600);
  assert.equal(session?.deadlineAt, null);
});

test("completed sessions always have zero remaining time", () => {
  const session = normalizeFocusSession({
    version: 1, durationSeconds: 1500, remainingSeconds: 10,
    status: "completed", deadlineAt: 2000, updatedAt: 1000,
  }, 3000);
  assert.equal(session?.remainingSeconds, 0);
  assert.equal(completeFocusSession(createFocusSession(60, 0), 10).status, "completed");
});
