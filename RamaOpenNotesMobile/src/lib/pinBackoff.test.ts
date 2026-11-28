import { test } from "node:test";
import assert from "node:assert/strict";
import {
  GLOBAL_PIN_BACKOFF_SCOPE,
  PIN_BACKOFF_COOLDOWN_MS,
  PIN_BACKOFF_MAX_WAIT_MS,
  emptyPinBackoff,
  normalizePinBackoff,
  parsePinBackoff,
  pinBackoffDelayMs,
  pinBackoffStorageKey,
  recordPinBackoffFailure,
  remainingPinBackoffMs,
  serializePinBackoff,
} from "./pinBackoff.ts";

const NOW = 1_000_000;

test("backoff escalates 1s, 2s, 4s and caps at 30s", () => {
  assert.deepEqual(
    [1, 2, 3, 4, 5, 6, 7, 100].map(pinBackoffDelayMs),
    [1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000],
  );
  assert.equal(pinBackoffDelayMs(0), 0);
  assert.equal(pinBackoffDelayMs(-1), 0);
  assert.equal(pinBackoffDelayMs(Infinity), 0);
  assert.ok(pinBackoffDelayMs(6) <= PIN_BACKOFF_MAX_WAIT_MS);
});

test("failure increments persisted history and enforces the remaining wait", () => {
  const first = recordPinBackoffFailure(emptyPinBackoff(), NOW);
  assert.deepEqual(first, { failures: 1, lockoutUntil: NOW + 1000, lastFailureAt: NOW });
  assert.equal(remainingPinBackoffMs(first, NOW), 1000);
  assert.equal(remainingPinBackoffMs(first, NOW + 400), 600);
  assert.equal(remainingPinBackoffMs(first, NOW + 1000), 0);

  const second = recordPinBackoffFailure(first, NOW + 1000);
  assert.deepEqual(second, { failures: 2, lockoutUntil: NOW + 3000, lastFailureAt: NOW + 1000 });
  assert.equal(remainingPinBackoffMs(second, NOW + 1000), 2000);
});

test("expired lockout does not reset history until the five-minute cooldown", () => {
  const failed = recordPinBackoffFailure(emptyPinBackoff(), NOW);
  const justBeforeCooldown = normalizePinBackoff(failed, NOW + PIN_BACKOFF_COOLDOWN_MS - 1);
  assert.equal(justBeforeCooldown.failures, 1);
  assert.equal(justBeforeCooldown.lockoutUntil, 0);

  const atCooldown = normalizePinBackoff(failed, NOW + PIN_BACKOFF_COOLDOWN_MS);
  assert.deepEqual(atCooldown, emptyPinBackoff());
  assert.deepEqual(recordPinBackoffFailure(atCooldown, NOW + PIN_BACKOFF_COOLDOWN_MS), {
    failures: 1,
    lockoutUntil: NOW + PIN_BACKOFF_COOLDOWN_MS + 1000,
    lastFailureAt: NOW + PIN_BACKOFF_COOLDOWN_MS,
  });
});

test("success is the only explicit reset and does not mutate other scopes", () => {
  const global = recordPinBackoffFailure(emptyPinBackoff(), NOW);
  const note = recordPinBackoffFailure(emptyPinBackoff(), NOW);
  const reset = emptyPinBackoff();

  assert.deepEqual(reset, { failures: 0, lockoutUntil: 0, lastFailureAt: 0 });
  assert.equal(remainingPinBackoffMs(reset, NOW), 0);
  assert.equal(global.failures, 1);
  assert.equal(note.failures, 1);
  assert.equal(normalizePinBackoff(global, NOW).failures, 1);
});

test("serialization round-trips only versioned coarse state", () => {
  const state = recordPinBackoffFailure(emptyPinBackoff(), NOW);
  const raw = serializePinBackoff(state, NOW);
  assert.deepEqual(JSON.parse(raw), { version: 1, ...state });
  assert.deepEqual(parsePinBackoff(raw, NOW), state);
  assert.doesNotMatch(raw, /pin|passcode|hash|salt|1234/i);
});

test("serialized history survives a fresh read and expires by cooldown", () => {
  const failed = recordPinBackoffFailure(emptyPinBackoff(), NOW);
  const raw = serializePinBackoff(failed, NOW);
  assert.deepEqual(parsePinBackoff(raw, NOW + 500), failed);
  assert.deepEqual(parsePinBackoff(raw, NOW + 1500), {
    failures: 1,
    lockoutUntil: 0,
    lastFailureAt: NOW,
  });
  assert.deepEqual(parsePinBackoff(raw, NOW + PIN_BACKOFF_COOLDOWN_MS), emptyPinBackoff());
});

test("global and note scopes use distinct encoded storage keys", () => {
  const globalKey = pinBackoffStorageKey(GLOBAL_PIN_BACKOFF_SCOPE);
  const noteKey = pinBackoffStorageKey("note:n/1");
  assert.equal(globalKey, "@rama/pin-backoff/v1:global");
  assert.notEqual(globalKey, noteKey);
  assert.match(noteKey, /note%3An%2F1$/);
  assert.equal(pinBackoffStorageKey(""), globalKey);
});

test("malformed, unsupported, and invalid persisted records fail safely", () => {
  for (const raw of [
    null,
    "",
    "not json",
    "null",
    "[]",
    JSON.stringify({ version: 2, failures: 9, lockoutUntil: NOW + 1000, lastFailureAt: NOW }),
    JSON.stringify({ version: 1, failures: -1, lockoutUntil: NOW + 1000, lastFailureAt: NOW }),
    JSON.stringify({ version: 1, failures: 1.5, lockoutUntil: NOW + 1000, lastFailureAt: NOW }),
    JSON.stringify({ version: 1, failures: 1, lockoutUntil: NOW + 1000, lastFailureAt: null }),
  ]) {
    assert.deepEqual(parsePinBackoff(raw, NOW), emptyPinBackoff());
  }
});

test("future timestamps and oversized lockouts are bounded", () => {
  const state = normalizePinBackoff({
    failures: 2,
    lastFailureAt: NOW + 86_400_000,
    lockoutUntil: NOW + 86_400_000 + PIN_BACKOFF_MAX_WAIT_MS,
  }, NOW);
  assert.equal(state.lastFailureAt, NOW);
  assert.equal(state.lockoutUntil, NOW + 2000);

  const oversized = normalizePinBackoff({
    failures: 1,
    lastFailureAt: NOW,
    lockoutUntil: NOW + 86_400_000,
  }, NOW);
  assert.equal(oversized.lockoutUntil, NOW + 1000);
});
