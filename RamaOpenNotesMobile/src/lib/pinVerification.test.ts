import { test } from "node:test";
import assert from "node:assert/strict";
import type { VerifyResult } from "./cryptoNotes";
import {
  createPinVerificationController,
  PinVerificationBusyError,
} from "./pinVerification.ts";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
const accepted: VerifyResult = { ok: true, needsRehash: false };
const rejected: VerifyResult = { ok: false, needsRehash: false };

test("same-turn submissions coalesce to only the latest PIN", async () => {
  const result = deferred<VerifyResult>();
  const seen: { pin: string; signal: AbortSignal }[] = [];
  const verification = createPinVerificationController(async (pin, _salt, _hash, signal) => {
    seen.push({ pin, signal });
    return result.promise;
  });

  const first = verification.submit("1111", "salt", "hash");
  const firstOutcome = first.then(() => undefined, (error: unknown) => error);
  const latest = verification.submit("2468", "salt", "hash");
  assert.equal((await firstOutcome as { name?: string }).name, "AbortError");

  await flush();
  assert.equal(seen.length, 1);
  assert.equal(seen[0]?.pin, "2468");
  assert.equal(verification.active, true);

  result.resolve(accepted);
  assert.deepEqual(await latest, accepted);
  assert.equal(verification.active, false);
});

test("an active verification blocks another submission and cancellation aborts it", async () => {
  const result = deferred<VerifyResult>();
  let calls = 0;
  let signal: AbortSignal | undefined;
  const verification = createPinVerificationController(async (_pin, _salt, _hash, jobSignal) => {
    calls++;
    signal = jobSignal;
    return result.promise;
  });

  const current = verification.submit("1234", "salt", "hash");
  await flush();
  assert.equal(verification.active, true);
  await assert.rejects(verification.submit("5678", "salt", "hash"), PinVerificationBusyError);
  assert.equal(calls, 1);

  verification.cancel();
  assert.equal(signal?.aborted, true);
  assert.equal(verification.active, false);
  await assert.rejects(current, { name: "AbortError" });

  // A provider that ignores cancellation still cannot publish a stale result.
  result.resolve(accepted);
  await flush();
  assert.equal(verification.active, false);
});

test("cancelling before the scheduled start never invokes the verifier", async () => {
  let calls = 0;
  const verification = createPinVerificationController(async () => {
    calls++;
    return accepted;
  });

  const current = verification.submit("1234", "salt", "hash");
  verification.cancel();
  await assert.rejects(current, { name: "AbortError" });
  await flush();
  assert.equal(calls, 0);
});

test("a stale completion cannot settle or clear a newer verification", async () => {
  const oldResult = deferred<VerifyResult>();
  const newResult = deferred<VerifyResult>();
  let calls = 0;
  const verification = createPinVerificationController(async () => {
    calls++;
    return calls === 1 ? oldResult.promise : newResult.promise;
  });

  const oldAttempt = verification.submit("1111", "salt", "hash");
  await flush();
  verification.cancel();
  await assert.rejects(oldAttempt, { name: "AbortError" });

  const newAttempt = verification.submit("2222", "salt", "hash");
  await flush();
  oldResult.resolve(accepted);
  await flush();
  assert.equal(verification.active, true);

  newResult.resolve(rejected);
  assert.deepEqual(await newAttempt, rejected);
  assert.equal(verification.active, false);
});

test("verifier failures release the single-flight guard", async () => {
  let fail = true;
  const verification = createPinVerificationController(async () => {
    if (fail) throw new Error("provider failed");
    return accepted;
  });

  await assert.rejects(verification.submit("1234", "salt", "hash"), /provider failed/);
  assert.equal(verification.active, false);
  fail = false;
  assert.deepEqual(await verification.submit("1234", "salt", "hash"), accepted);
});
