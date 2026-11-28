import { test } from "node:test";
import assert from "node:assert/strict";
import { PersistenceQueue, settleAll } from "./persistenceQueue.ts";

function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test("success waits for every write to settle", async () => {
  const first = deferred();
  const second = deferred();
  const completed: string[] = [];
  let done = false;

  const run = settleAll([
    first.promise.then(() => { completed.push("first"); }),
    second.promise.then(() => { completed.push("second"); }),
  ]).then(() => { done = true; });

  first.resolve();
  await Promise.resolve();
  assert.equal(done, false);
  assert.deepEqual(completed, ["first"]);

  second.resolve();
  await run;
  assert.equal(done, true);
  assert.deepEqual(completed, ["first", "second"]);
});

test("a rejection still waits for slow siblings and is propagated", async () => {
  const failed = deferred();
  const slow = deferred();
  const failure = new Error("write failed");
  let slowSettled = false;
  let observed: unknown;

  const run = settleAll([
    failed.promise,
    slow.promise.then(() => { slowSettled = true; }),
  ]);
  const observedRun = run.catch((error: unknown) => { observed = error; });

  failed.reject(failure);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(observed, undefined);
  assert.equal(slowSettled, false);

  slow.resolve();
  await observedRun;
  assert.equal(slowSettled, true);
  assert.equal(observed, failure);
});

test("the first rejection in job order is deterministic", async () => {
  const first = deferred();
  const second = deferred();
  const firstFailure = new Error("first job failed");
  const secondFailure = new Error("second job failed");
  const run = settleAll([first.promise, second.promise]);
  const observedRun = assert.rejects(run, (error: unknown) => error === firstFailure);

  second.reject(secondFailure);
  first.reject(firstFailure);
  await observedRun;
});

test("sequential queued operations never overlap", async () => {
  const queue = new PersistenceQueue();
  const gate = deferred();
  const events: string[] = [];
  let active = 0;
  let maxActive = 0;

  const first = queue.enqueue(async () => {
    active++;
    maxActive = Math.max(maxActive, active);
    events.push("first:start");
    await gate.promise;
    events.push("first:end");
    active--;
  });
  const second = queue.enqueue(async () => {
    active++;
    maxActive = Math.max(maxActive, active);
    events.push("second");
    active--;
  });

  await Promise.resolve();
  assert.deepEqual(events, ["first:start"]);

  gate.resolve();
  await Promise.all([first, second]);
  await queue.whenIdle();
  assert.equal(maxActive, 1);
  assert.deepEqual(events, ["first:start", "first:end", "second"]);
});

test("a failed queued run settles its writes before a retry starts", async () => {
  const queue = new PersistenceQueue();
  const slow = deferred();
  const failure = new Error("transient write failure");
  let retryStarted = false;

  const first = queue.enqueue(() => settleAll([
    Promise.reject(failure),
    slow.promise,
  ]));
  const observedFirst = first.catch((error: unknown) => error);
  const retry = queue.enqueue(async () => { retryStarted = true; });

  await Promise.resolve();
  await Promise.resolve();
  assert.equal(retryStarted, false);

  slow.resolve();
  assert.equal(await observedFirst, failure);
  await retry;
  assert.equal(retryStarted, true);
});
