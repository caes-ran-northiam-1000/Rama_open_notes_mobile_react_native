import { test } from "node:test";
import assert from "node:assert/strict";
import {
  compareSyncOperations,
  createNoteOperation,
  mergeNoteChange,
  noteFromOperation,
  parseSyncOperation,
  serializeSyncOperation,
  SyncOutbox,
} from "./sync.ts";
import type {
  NoteOperationKind,
  SyncOperation,
  SyncPushResult,
  SyncTransport,
  Tombstone,
} from "./sync.ts";
import type { Note } from "./types.ts";

function note(overrides: Partial<Note> = {}): Note {
  return {
    id: "note-1",
    title: "Title",
    body: "Body",
    folder: "Notes",
    tags: ["work"],
    color: "blue",
    images: [],
    files: [],
    remindAt: null,
    locked: false,
    pinHash: "",
    pinned: false,
    createdAt: 1,
    updatedAt: 100,
    deletedAt: null,
    archivedAt: null,
    ...overrides,
  };
}

interface OperationOptions {
  operationId?: string;
  entityId?: string;
  deviceId?: string;
  timestamp?: number;
  revision?: number;
  kind?: NoteOperationKind;
  note?: Note;
  tombstone?: Tombstone;
}

function operation(options: OperationOptions = {}): SyncOperation {
  const entityId = options.entityId ?? "note-1";
  const timestamp = options.timestamp ?? 100;
  const base = {
    operationId: options.operationId ?? "op-1",
    entityId,
    deviceId: options.deviceId ?? "device-a",
    timestamp,
    revision: options.revision ?? 1,
  };
  if (options.kind === "delete") {
    return createNoteOperation({
      ...base,
      kind: "delete",
      tombstone: options.tombstone ?? { deletedAt: timestamp },
    });
  }
  return createNoteOperation({
    ...base,
    kind: options.kind ?? "update",
    note: options.note ?? note({ id: entityId }),
  });
}

function copyOperation(value: SyncOperation): SyncOperation {
  return parseSyncOperation(serializeSyncOperation(value));
}

function mergeAll(...operations: SyncOperation[]): SyncOperation {
  return operations.reduce<SyncOperation | null>(
    (current, incoming) => mergeNoteChange(current, incoming),
    null,
  ) as SyncOperation;
}

class MemoryTransport implements SyncTransport {
  readonly pushCalls: (readonly SyncOperation[])[] = [];
  readonly pullCalls: { cursor: string | null; limit: number }[] = [];
  failures = 0;
  acknowledgeOnly: readonly string[] | null = null;
  private readonly stored = new Map<string, SyncOperation>();

  get storedCount(): number {
    return this.stored.size;
  }

  async push(operations: readonly SyncOperation[]): Promise<SyncPushResult> {
    this.pushCalls.push(operations.map(copyOperation));
    if (this.failures > 0) {
      this.failures -= 1;
      throw new Error("offline");
    }
    for (const incoming of operations) {
      const value = copyOperation(incoming);
      const existing = this.stored.get(value.operationId);
      if (existing && serializeSyncOperation(existing) !== serializeSyncOperation(value)) {
        throw new Error("Conflicting payloads use the same operationId");
      }
      this.stored.set(value.operationId, value);
    }
    return {
      acknowledgedOperationIds: operations
        .filter((value) => this.acknowledgeOnly === null || this.acknowledgeOnly.includes(value.operationId))
        .map((value) => value.operationId),
    };
  }

  async pull(cursor: string | null, limit = 50) {
    if (!Number.isSafeInteger(limit) || limit <= 0) throw new RangeError("invalid limit");
    let offset = 0;
    if (cursor !== null) {
      if (!cursor.startsWith("offset:")) throw new Error("invalid cursor");
      offset = Number(cursor.slice("offset:".length));
      if (!Number.isSafeInteger(offset) || offset < 0) throw new Error("invalid cursor");
    }
    this.pullCalls.push({ cursor, limit });
    const ordered = [...this.stored.values()].sort(compareSyncOperations);
    const page = ordered.slice(offset, offset + limit);
    const nextOffset = offset + page.length;
    return {
      operations: page.map(copyOperation),
      cursor: `offset:${nextOffset}`,
      hasMore: nextOffset < ordered.length,
    };
  }
}

test("serialization is canonical across key order and optional undefined fields", () => {
  const original = note({ body: "Résumé ✍️\nsecond line", tags: ["z", "a"] });
  const first = operation({ note: original });
  const reordered = Object.fromEntries(Object.entries(original).reverse()) as unknown as Note;
  const second = operation({ note: reordered });
  const explicitUndefined = operation({ note: { ...original, remindSilent: undefined, pinSalt: undefined } });

  assert.equal(serializeSyncOperation(first), serializeSyncOperation(second));
  assert.equal(serializeSyncOperation(first), serializeSyncOperation(explicitUndefined));
  assert.match(first.checksum, /^[0-9a-f]{8}$/);
  assert.deepEqual(parseSyncOperation(serializeSyncOperation(first)), first);
  assert.deepEqual(parseSyncOperation(serializeSyncOperation(first)).note?.tags, ["z", "a"]);
});

test("standalone widgets round-trip as part of the note sync payload", () => {
  const widgets = [
    { id: "date-1", type: "date" as const, format: "short" as const },
    {
      id: "tasks-1",
      type: "tasks" as const,
      items: [{
        id: "task-1",
        text: "Ship it",
        done: true,
        notes: "Release checklist",
        createdAt: 1_798_426_492_000,
        completedAt: 1_798_426_500_000,
        sharedFolderName: "Work",
        subtasks: [{ id: "subtask-1", text: "Verify backup", done: false }],
      }],
    },
    { id: "link-1", type: "link" as const, url: "https://example.com" },
  ];
  const restored = parseSyncOperation(serializeSyncOperation(operation({ note: note({ widgets }) })));

  assert.deepEqual(restored.note?.widgets, widgets);
});

test("mini photo card sizes round-trip and reference existing images", () => {
  const original = note({ images: ["file:///photo.jpg"], miniImageIndices: [0] });
  const restored = parseSyncOperation(serializeSyncOperation(operation({ note: original })));

  assert.deepEqual(restored.note?.miniImageIndices, [0]);
  assert.throws(
    () => operation({ note: note({ images: ["file:///photo.jpg"], miniImageIndices: [1] }) }),
    /miniImageIndices/,
  );
});

test("delete tombstones round-trip without a note payload", () => {
  const deleted = operation({ kind: "delete", operationId: "delete-1", timestamp: 1234 });
  const restored = parseSyncOperation(serializeSyncOperation(deleted));

  assert.deepEqual(restored, deleted);
  assert.deepEqual(restored.tombstone, { deletedAt: 1234 });
  assert.equal(restored.note, undefined);
  assert.equal(noteFromOperation(restored), null);
});

test("parser rejects malformed JSON, malformed records, and checksum tampering", () => {
  assert.throws(() => parseSyncOperation("{"), /Invalid sync operation JSON/);
  assert.throws(() => parseSyncOperation("null"), /Invalid sync operation/);

  const valid = operation();
  const record = JSON.parse(serializeSyncOperation(valid)) as {
    note: Note;
    checksum: string;
  };
  record.note.body = "tampered";
  assert.throws(() => parseSyncOperation(JSON.stringify(record)), /checksum mismatch/);
  record.note.body = (valid.note as Note).body;
  record.checksum = "00000000";
  assert.throws(() => parseSyncOperation(JSON.stringify(record)), /checksum mismatch/);
});

test("factory rejects invalid clocks, deleted snapshots, mismatched IDs, and cycles", () => {
  assert.throws(() => operation({ revision: Number.NaN }), /revision/);
  assert.throws(() => operation({ timestamp: -1 }), /timestamp/);
  assert.throws(() => operation({ note: note({ deletedAt: 50 }) }), /deleted notes/);
  assert.throws(() => operation({ entityId: "other", note: note({ id: "note-1" }) }), /note.id must match/);
  assert.throws(
    () => createNoteOperation({
      operationId: "bad-delete",
      entityId: "note-1",
      deviceId: "device-a",
      timestamp: 10,
      revision: 1,
      kind: "delete",
      tombstone: { deletedAt: -1 },
    }),
    /tombstone.deletedAt/,
  );

  const cyclic = note() as Note & { extra?: unknown };
  cyclic.extra = cyclic;
  assert.throws(() => operation({ note: cyclic }), /cyclic/);
});

test("operation ordering is revision then timestamp then device then operation ID", () => {
  const olderRevision = operation({ operationId: "a", revision: 1, timestamp: 999 });
  const newerRevision = operation({ operationId: "b", revision: 2, timestamp: 1 });
  assert.ok(compareSyncOperations(newerRevision, olderRevision) > 0);

  const olderTime = operation({ operationId: "c", revision: 2, timestamp: 1 });
  const newerTime = operation({ operationId: "d", revision: 2, timestamp: 2 });
  assert.ok(compareSyncOperations(newerTime, olderTime) > 0);

  const deviceA = operation({ operationId: "z", deviceId: "device-a", revision: 2, timestamp: 2 });
  const deviceB = operation({ operationId: "a", deviceId: "device-b", revision: 2, timestamp: 2 });
  assert.ok(compareSyncOperations(deviceB, deviceA) > 0);

  const opA = operation({ operationId: "op-a", deviceId: "device-b", revision: 2, timestamp: 2 });
  const opZ = operation({ operationId: "op-z", deviceId: "device-b", revision: 2, timestamp: 2 });
  assert.ok(compareSyncOperations(opZ, opA) > 0);
  assert.equal(compareSyncOperations(opZ, opZ), 0);
});

test("duplicate operation IDs are idempotent but conflicting reuse is rejected", () => {
  const original = operation({ operationId: "same", note: note({ body: "one" }) });
  const duplicate = copyOperation(original);
  const conflict = operation({ operationId: "same", note: note({ body: "two" }) });

  assert.deepEqual(mergeNoteChange(original, duplicate), original);
  assert.throws(() => mergeNoteChange(original, conflict), /same operationId/);
});

test("create/update conflicts use deterministic whole-note last-writer-wins", () => {
  const created = operation({
    operationId: "create",
    kind: "create",
    revision: 1,
    note: note({ title: "Created", body: "old" }),
  });
  const updated = operation({
    operationId: "update",
    revision: 2,
    timestamp: 50,
    note: note({ title: "Updated", body: "new" }),
  });

  assert.deepEqual(mergeNoteChange(created, updated), updated);
  assert.deepEqual(mergeNoteChange(updated, created), updated);
  assert.deepEqual(noteFromOperation(mergeAll(created, updated)), updated.note);
});

test("concurrent update ties are broken by device ID and then operation ID", () => {
  const left = operation({
    operationId: "left",
    deviceId: "device-a",
    revision: 4,
    note: note({ body: "left" }),
  });
  const right = operation({
    operationId: "right",
    deviceId: "device-b",
    revision: 4,
    note: note({ body: "right" }),
  });
  assert.deepEqual(mergeAll(left, right), right);
  assert.deepEqual(mergeAll(right, left), right);

  const opA = operation({ operationId: "op-a", deviceId: "device-b", revision: 4, note: note({ body: "a" }) });
  const opZ = operation({ operationId: "op-z", deviceId: "device-b", revision: 4, note: note({ body: "z" }) });
  assert.deepEqual(mergeAll(opA, opZ), opZ);
  assert.deepEqual(mergeAll(opZ, opA), opZ);
});

test("a tombstone absorbs stale, concurrent, and higher-revision create/update operations", () => {
  const created = operation({ operationId: "create", kind: "create", revision: 1 });
  const deleted = operation({ operationId: "delete", kind: "delete", revision: 1 });
  const concurrent = operation({ operationId: "concurrent", revision: 1, note: note({ body: "racing" }) });
  const muchNewer = operation({ operationId: "newer", revision: 999, timestamp: 9999 });

  for (const operations of [
    [created, deleted],
    [deleted, created],
    [concurrent, deleted],
    [deleted, muchNewer],
    [muchNewer, deleted],
  ]) {
    const winner = mergeAll(...operations);
    assert.ok(winner.tombstone);
    assert.equal(noteFromOperation(winner), null);
  }
});

test("newer tombstones replace older tombstones by LWW", () => {
  const older = operation({ operationId: "delete-old", kind: "delete", revision: 1, timestamp: 100 });
  const newer = operation({ operationId: "delete-new", kind: "delete", revision: 2, timestamp: 50 });

  assert.deepEqual(mergeAll(older, newer), newer);
  assert.deepEqual(mergeAll(newer, older), newer);
});

test("merge rejects operations for different entities", () => {
  assert.throws(
    () => mergeNoteChange(operation({ entityId: "note-1" }), operation({ entityId: "note-2" })),
    /different note entities/,
  );
});

test("cursor pull is stable, non-overlapping, and transport push deduplicates IDs", async () => {
  const transport = new MemoryTransport();
  const third = operation({ operationId: "third", revision: 3 });
  const first = operation({ operationId: "first", revision: 1 });
  const second = operation({ operationId: "second", revision: 2 });

  await transport.push([third, first]);
  const duplicateReceipt = await transport.push([first]);
  await transport.push([second]);
  assert.deepEqual(duplicateReceipt.acknowledgedOperationIds, ["first"]);
  assert.equal(transport.storedCount, 3);

  const page1 = await transport.pull(null, 2);
  const page2 = await transport.pull(page1.cursor, 2);
  const page3 = await transport.pull(page2.cursor, 2);
  assert.deepEqual([page1.hasMore, page2.hasMore, page3.hasMore], [true, false, false]);
  assert.deepEqual(transport.pullCalls.map((call) => call.cursor), [null, page1.cursor, page2.cursor]);
  const pulled = [...page1.operations, ...page2.operations, ...page3.operations];
  assert.deepEqual(pulled.map((value) => value.operationId), ["first", "second", "third"]);
  assert.equal(new Set(pulled.map((value) => value.operationId)).size, 3);

  const empty = await new MemoryTransport().pull(null, 2);
  assert.deepEqual(empty.operations, []);
  assert.equal(empty.hasMore, false);
});

test("transport rejects conflicting reuse of an idempotent operation ID", async () => {
  const transport = new MemoryTransport();
  const original = operation({ operationId: "same", note: note({ body: "one" }) });
  const conflict = operation({ operationId: "same", note: note({ body: "two" }) });

  await transport.push([original]);
  await transport.push([original]);
  assert.equal(transport.storedCount, 1);
  await assert.rejects(transport.push([conflict]), /same operationId/);
});

test("outbox enqueue deduplicates, orders logically, and enforces its pending bound", () => {
  const outbox = new SyncOutbox(new MemoryTransport(), { maxPending: 2 });
  const newer = operation({ operationId: "newer", revision: 2 });
  const older = operation({ operationId: "older", revision: 1 });

  assert.equal(outbox.enqueue(newer), true);
  assert.equal(outbox.enqueue(older), true);
  assert.equal(outbox.enqueue(copyOperation(older)), false);
  assert.deepEqual(outbox.pendingOperations().map((value) => value.operationId), ["older", "newer"]);
  assert.throws(
    () => outbox.enqueue(operation({ operationId: "older", note: note({ body: "conflict" }) })),
    /same operationId/,
  );
  assert.throws(() => outbox.enqueue(operation({ operationId: "overflow", revision: 3 })), /outbox is full/);
  assert.equal(outbox.size, 2);
});

test("outbox drain respects batch bounds and removes only acknowledged operations", async () => {
  const transport = new MemoryTransport();
  const outbox = new SyncOutbox(transport, { maxPending: 3, batchSize: 2 });
  const third = operation({ operationId: "third", revision: 3 });
  const first = operation({ operationId: "first", revision: 1 });
  const second = operation({ operationId: "second", revision: 2 });
  outbox.enqueue(third);
  outbox.enqueue(first);
  outbox.enqueue(second);

  const firstDrain = await outbox.drain();
  assert.deepEqual(firstDrain.acknowledgedOperationIds, ["first", "second"]);
  assert.deepEqual(firstDrain.pendingOperationIds, ["third"]);
  assert.equal(transport.pushCalls[0].length, 2);

  const secondDrain = await outbox.drain(1);
  assert.deepEqual(secondDrain.acknowledgedOperationIds, ["third"]);
  assert.deepEqual(secondDrain.pendingOperationIds, []);
  assert.equal(outbox.size, 0);
  await outbox.drain();
  assert.equal(transport.pushCalls.length, 2);
});

test("failed pushes remain queued and retry with identical operation IDs", async () => {
  const transport = new MemoryTransport();
  transport.failures = 1;
  const outbox = new SyncOutbox(transport);
  const value = operation({ operationId: "retry-me" });
  outbox.enqueue(value);

  await assert.rejects(outbox.drain(), /offline/);
  assert.equal(outbox.size, 1);
  assert.deepEqual(outbox.pendingOperations().map((item) => item.operationId), ["retry-me"]);

  const retried = await outbox.drain();
  assert.deepEqual(retried.acknowledgedOperationIds, ["retry-me"]);
  assert.equal(outbox.size, 0);
  assert.deepEqual(
    transport.pushCalls.map((batch) => batch.map((item) => item.operationId)),
    [["retry-me"], ["retry-me"]],
  );
  assert.equal(transport.storedCount, 1);
});

test("partial acknowledgements retry only the remainder and remain idempotent", async () => {
  const transport = new MemoryTransport();
  transport.acknowledgeOnly = ["first"];
  const outbox = new SyncOutbox(transport);
  outbox.enqueue(operation({ operationId: "first", revision: 1 }));
  outbox.enqueue(operation({ operationId: "second", revision: 2 }));

  const partial = await outbox.drain();
  assert.deepEqual(partial.acknowledgedOperationIds, ["first"]);
  assert.deepEqual(partial.pendingOperationIds, ["second"]);
  assert.equal(transport.storedCount, 2);

  transport.acknowledgeOnly = null;
  const retried = await outbox.drain();
  assert.deepEqual(retried.acknowledgedOperationIds, ["second"]);
  assert.equal(outbox.size, 0);
  assert.equal(transport.storedCount, 2);
});

test("outbox validates capacities and batch sizes", async () => {
  const transport = new MemoryTransport();
  assert.throws(() => new SyncOutbox(transport, { maxPending: 0 }), /maxPending/);
  assert.throws(() => new SyncOutbox(transport, { batchSize: 1.5 }), /batchSize/);
  const outbox = new SyncOutbox(transport);
  outbox.enqueue(operation());
  await assert.rejects(outbox.drain(0), /batchSize/);
  assert.equal(outbox.size, 1);
});

test("operations enqueued during an in-flight drain are not accidentally removed", async () => {
  let complete: (result: SyncPushResult) => void = () => {
    throw new Error("push not started");
  };
  const transport: SyncTransport = {
    push: () => new Promise<SyncPushResult>((resolve) => {
      complete = resolve;
    }),
    pull: async () => {
      throw new Error("unused");
    },
  };
  const outbox = new SyncOutbox(transport);
  outbox.enqueue(operation({ operationId: "in-flight", revision: 1 }));
  const draining = outbox.drain();
  outbox.enqueue(operation({ operationId: "added-later", revision: 2 }));
  complete({ acknowledgedOperationIds: ["in-flight"] });

  const result = await draining;
  assert.deepEqual(result.acknowledgedOperationIds, ["in-flight"]);
  assert.deepEqual(result.pendingOperationIds, ["added-later"]);
  assert.equal(outbox.size, 1);
});

test("invalid push receipts leave all operations available for retry", async () => {
  const transport: SyncTransport = {
    push: async () => ({ acknowledgedOperationIds: ["unknown"] }),
    pull: async () => ({ operations: [], cursor: "unused", hasMore: false }),
  };
  const outbox = new SyncOutbox(transport);
  outbox.enqueue(operation({ operationId: "known" }));

  await assert.rejects(outbox.drain(), /unknown operationId/);
  assert.equal(outbox.size, 1);
  assert.deepEqual(outbox.pendingOperations().map((value) => value.operationId), ["known"]);
});

test("outbox and materialized notes do not expose mutable internal snapshots", () => {
  const outbox = new SyncOutbox(new MemoryTransport());
  const original = operation({ note: note({ body: "original", files: [{ id: "f1", name: "a", path: "file://a", mime: "text/plain", size: 1 }] }) });
  outbox.enqueue(original);
  (original.note as Note).body = "caller mutation";
  assert.equal(outbox.pendingOperations()[0].note?.body, "original");

  const pending = outbox.pendingOperations()[0];
  (pending.note as Note).body = "pending mutation";
  (pending.note?.files[0] as { name: string }).name = "changed";
  assert.equal(outbox.pendingOperations()[0].note?.body, "original");
  assert.equal(outbox.pendingOperations()[0].note?.files[0].name, "a");

  const stable = outbox.pendingOperations()[0];
  const materialized = noteFromOperation(stable) as Note;
  materialized.tags.push("mutation");
  assert.deepEqual(noteFromOperation(stable)?.tags, ["work"]);
});
