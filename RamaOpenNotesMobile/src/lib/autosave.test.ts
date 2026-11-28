import { test } from "node:test";
import assert from "node:assert/strict";
import { PendingAutosave, type AutosaveWriter } from "./autosave.ts";

type Patch = { title: string; body: string; tags: string[]; pinned: boolean };

function deferred() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test("coalesces pending fields and keeps the latest value for each", async () => {
  const autosave = new PendingAutosave<Patch>();
  const writes: Partial<Patch>[] = [];
  const write: AutosaveWriter<Patch> = (patch) => { writes.push(patch); };

  autosave.enqueue({ title: "First", body: "Draft", tags: ["work"] });
  autosave.enqueue({ title: "Latest", body: "Revised", pinned: true });
  await autosave.flush(write);

  assert.deepEqual(writes, [{
    title: "Latest",
    body: "Revised",
    tags: ["work"],
    pinned: true,
  }]);
});

test("concurrent flushes share one in-flight write", async () => {
  const autosave = new PendingAutosave<Patch>();
  const gate = deferred();
  let calls = 0;
  const write: AutosaveWriter<Patch> = () => {
    calls += 1;
    return gate.promise;
  };

  autosave.enqueue({ body: "One write" });
  const first = autosave.flush(write);
  const second = autosave.flush(write);

  assert.equal(first, second);
  assert.equal(calls, 1);
  gate.resolve();
  await Promise.all([first, second]);
  assert.equal(calls, 1);
});

test("empty patches do not write, but blank field values still do", async () => {
  const autosave = new PendingAutosave<Patch>();
  const writes: Partial<Patch>[] = [];
  const write: AutosaveWriter<Patch> = (patch) => { writes.push(patch); };

  await autosave.flush(write);
  autosave.enqueue({});
  await autosave.flush(write);
  assert.equal(writes.length, 0);

  autosave.enqueue({ title: "", body: "" });
  await autosave.flush(write);
  assert.deepEqual(writes, [{ title: "", body: "" }]);
});

test("a failed write retains its patch and merges newer edits on retry", async () => {
  const autosave = new PendingAutosave<Patch>();
  const gate = deferred();
  const attempts: Partial<Patch>[] = [];
  const write: AutosaveWriter<Patch> = (patch) => {
    attempts.push(patch);
    return attempts.length === 1 ? gate.promise : undefined;
  };

  autosave.enqueue({ title: "Old", body: "Keep me" });
  const failed = autosave.flush(write);
  autosave.enqueue({ title: "New", tags: ["retry"] });
  gate.reject(new Error("storage unavailable"));

  await assert.rejects(failed, /storage unavailable/);
  assert.equal(autosave.hasPending, true);
  await autosave.flush(write);

  assert.deepEqual(attempts, [
    { title: "Old", body: "Keep me" },
    { title: "New", body: "Keep me", tags: ["retry"] },
  ]);
  assert.equal(autosave.hasPending, false);
});

test("success clears written fields and a later empty flush does not write", async () => {
  const autosave = new PendingAutosave<Patch>();
  let calls = 0;
  const write: AutosaveWriter<Patch> = () => { calls += 1; };

  autosave.enqueue({ body: "Durable" });
  await autosave.flush(write);
  assert.equal(autosave.hasPending, false);
  assert.deepEqual(autosave.snapshot, {});

  await autosave.flush(write);
  assert.equal(calls, 1);
});

test("fields edited during a write survive its successful completion", async () => {
  const autosave = new PendingAutosave<Patch>();
  const gate = deferred();
  const writes: Partial<Patch>[] = [];
  const write: AutosaveWriter<Patch> = (patch) => {
    writes.push(patch);
    return writes.length === 1 ? gate.promise : undefined;
  };

  autosave.enqueue({ title: "Saving" });
  const first = autosave.flush(write);
  autosave.enqueue({ body: "Typed during write" });
  gate.resolve();
  await first;

  assert.equal(autosave.hasPending, true);
  await autosave.flush(write);
  assert.deepEqual(writes, [
    { title: "Saving" },
    { body: "Typed during write" },
  ]);
  assert.equal(autosave.hasPending, false);
});
