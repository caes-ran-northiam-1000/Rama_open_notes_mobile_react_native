import type { Note } from "./types.ts";

/**
 * Transport-neutral sync primitives. Operation payloads are plaintext: callers
 * must add encryption/authentication at a file or provider boundary. Checksums
 * detect corruption, not malicious tampering. Nothing here persists or syncs.
 */

export interface Tombstone {
  readonly deletedAt: number;
}

export type NoteOperationKind = "create" | "update" | "delete";

export interface SyncOperation {
  readonly version: 1;
  readonly operationId: string;
  readonly entityId: string;
  readonly deviceId: string;
  /** Epoch milliseconds, used only as a tie-break after the logical revision. */
  readonly timestamp: number;
  /** Lamport-style logical revision; increase past every observed revision. */
  readonly revision: number;
  readonly kind: NoteOperationKind;
  /** Whole-note snapshot for create/update. */
  readonly note?: Note;
  /** Present only for delete. */
  readonly tombstone?: Tombstone;
  /** Non-cryptographic checksum of the canonical payload without this field. */
  readonly checksum: string;
}

interface OperationInputBase {
  readonly operationId: string;
  readonly entityId: string;
  readonly deviceId: string;
  readonly timestamp: number;
  readonly revision: number;
}

export type NoteOperationInput =
  | (OperationInputBase & { readonly kind: "create" | "update"; readonly note: Note })
  | (OperationInputBase & { readonly kind: "delete"; readonly tombstone: Tombstone });

type OperationPayload = Omit<SyncOperation, "checksum">;

export interface SyncPushResult {
  /** Includes operations already stored under the same idempotent operationId. */
  readonly acknowledgedOperationIds: readonly string[];
}

export interface SyncPullPage {
  readonly operations: readonly SyncOperation[];
  /** Opaque cursor to pass to the next pull; its format belongs to the transport. */
  readonly cursor: string;
  readonly hasMore: boolean;
}

export interface SyncTransport {
  /** Must deduplicate by operationId and acknowledge successful/idempotent pushes. */
  push(operations: readonly SyncOperation[]): Promise<SyncPushResult>;
  /** Pull after cursor (null for the beginning), in stable operation order. */
  pull(cursor: string | null, limit?: number): Promise<SyncPullPage>;
}

export interface SyncOutboxOptions {
  readonly maxPending?: number;
  readonly batchSize?: number;
}

export interface SyncDrainResult {
  readonly acknowledgedOperationIds: readonly string[];
  readonly pendingOperationIds: readonly string[];
}

const PAYLOAD_KEYS = new Set([
  "version", "operationId", "entityId", "deviceId", "timestamp", "revision",
  "kind", "note", "tombstone",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function invalid(message: string): never {
  throw new TypeError(`Invalid sync operation: ${message}`);
}

/** JSON with recursively sorted object keys; array order remains significant. */
function canonicalJson(value: unknown, ancestors = new Set<object>()): string {
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) invalid("numbers must be finite");
    return JSON.stringify(value);
  }
  if (typeof value !== "object") invalid("payload must contain only JSON values");
  if (ancestors.has(value)) invalid("payload must not be cyclic");
  if (Object.getOwnPropertySymbols(value).length > 0) invalid("symbol keys are not supported");

  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      const items: string[] = [];
      for (let index = 0; index < value.length; index += 1) {
        items.push(canonicalJson(value[index], ancestors));
      }
      return `[${items.join(",")}]`;
    }
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      invalid("payload objects must be plain objects");
    }
    const record = value as Record<string, unknown>;
    const entries: string[] = [];
    for (const key of Object.keys(record).sort()) {
      const item = record[key];
      // Match JSON object semantics for optional properties explicitly set undefined.
      if (item !== undefined) entries.push(`${JSON.stringify(key)}:${canonicalJson(item, ancestors)}`);
    }
    return `{${entries.join(",")}}`;
  } finally {
    ancestors.delete(value);
  }
}

function checksumCanonicalJson(json: string): string {
  // FNV-1a over UTF-16 code units: deterministic without native crypto dependencies.
  let hash = 0x811c9dc5;
  for (let index = 0; index < json.length; index += 1) {
    hash ^= json.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function assertString(value: unknown, label: string, nonEmpty = false): void {
  if (typeof value !== "string" || (nonEmpty && value.length === 0)) {
    invalid(`${label} must be ${nonEmpty ? "a non-empty" : "a"} string`);
  }
}

function assertFiniteNumber(value: unknown, label: string, nonNegative = false): void {
  if (typeof value !== "number" || !Number.isFinite(value) || (nonNegative && value < 0)) {
    invalid(`${label} must be a finite${nonNegative ? " non-negative" : ""} number`);
  }
}

function assertNullableTime(value: unknown, label: string): void {
  if (value !== null) assertFiniteNumber(value, label, true);
}

function assertOptionalString(value: unknown, label: string): void {
  if (value !== undefined) assertString(value, label);
}

function assertOptionalBoolean(value: unknown, label: string): void {
  if (value !== undefined && typeof value !== "boolean") invalid(`${label} must be a boolean`);
}

function assertStringArray(value: unknown, label: string): void {
  if (!Array.isArray(value)) invalid(`${label} must be an array`);
  value.forEach((item, index) => assertString(item, `${label}[${index}]`));
}

function assertNote(value: unknown): asserts value is Note {
  if (!isRecord(value)) invalid("note must be an object");
  assertString(value.id, "note.id", true);
  assertString(value.title, "note.title");
  assertString(value.body, "note.body");
  assertString(value.folder, "note.folder");
  assertStringArray(value.tags, "note.tags");
  assertStringArray(value.images, "note.images");
  assertString(value.color, "note.color");
  if (!Array.isArray(value.files)) invalid("note.files must be an array");
  value.files.forEach((file, index) => {
    if (!isRecord(file)) invalid(`note.files[${index}] must be an object`);
    assertString(file.id, `note.files[${index}].id`, true);
    assertString(file.name, `note.files[${index}].name`);
    assertString(file.path, `note.files[${index}].path`);
    assertString(file.mime, `note.files[${index}].mime`);
    assertFiniteNumber(file.size, `note.files[${index}].size`, true);
  });
  assertNullableTime(value.remindAt, "note.remindAt");
  assertOptionalBoolean(value.remindSilent, "note.remindSilent");
  if (value.remindRepeat !== undefined && value.remindRepeat !== null &&
      value.remindRepeat !== "daily" && value.remindRepeat !== "weekly") {
    invalid("note.remindRepeat must be daily, weekly, null, or absent");
  }
  if (typeof value.locked !== "boolean") invalid("note.locked must be a boolean");
  assertString(value.pinHash, "note.pinHash");
  assertOptionalString(value.pinSalt, "note.pinSalt");
  if (typeof value.pinned !== "boolean") invalid("note.pinned must be a boolean");
  assertOptionalString(value.fileName, "note.fileName");
  assertOptionalString(value.filePath, "note.filePath");
  assertOptionalString(value.fileKind, "note.fileKind");
  assertFiniteNumber(value.createdAt, "note.createdAt", true);
  assertFiniteNumber(value.updatedAt, "note.updatedAt", true);
  assertNullableTime(value.deletedAt, "note.deletedAt");
  assertNullableTime(value.archivedAt, "note.archivedAt");
  assertOptionalBoolean(value.incognito, "note.incognito");
}

function assertTombstone(value: unknown): asserts value is Tombstone {
  if (!isRecord(value)) invalid("tombstone must be an object");
  if (Object.keys(value).some((key) => key !== "deletedAt")) invalid("tombstone has unknown fields");
  assertFiniteNumber(value.deletedAt, "tombstone.deletedAt", true);
}

function assertOperationPayload(value: unknown): asserts value is OperationPayload {
  if (!isRecord(value)) invalid("payload must be an object");
  if (Object.keys(value).some((key) => !PAYLOAD_KEYS.has(key))) invalid("payload has unknown fields");
  if (value.version !== 1) invalid("unsupported version");
  assertString(value.operationId, "operationId", true);
  assertString(value.entityId, "entityId", true);
  assertString(value.deviceId, "deviceId", true);
  if (typeof value.timestamp !== "number" || !Number.isSafeInteger(value.timestamp) || value.timestamp < 0) {
    invalid("timestamp must be a non-negative safe integer");
  }
  if (typeof value.revision !== "number" || !Number.isSafeInteger(value.revision) || value.revision < 0) {
    invalid("revision must be a non-negative safe integer");
  }
  if (value.kind === "delete") {
    if (value.note !== undefined) invalid("delete must not contain a note");
    assertTombstone(value.tombstone);
  } else if (value.kind === "create" || value.kind === "update") {
    if (value.tombstone !== undefined) invalid(`${value.kind} must not contain a tombstone`);
    assertNote(value.note);
    if (value.note.id !== value.entityId) invalid("note.id must match entityId");
    if (value.note.deletedAt !== null) invalid("deleted notes must use a delete operation");
  } else {
    invalid("kind must be create, update, or delete");
  }
}

function operationPayload(operation: SyncOperation): OperationPayload {
  const payload = { ...operation } as Record<string, unknown>;
  delete payload.checksum;
  return payload as unknown as OperationPayload;
}

function verifyOperation(value: unknown): SyncOperation {
  if (!isRecord(value)) invalid("record must be an object");
  const payload = { ...value } as Record<string, unknown>;
  const checksum = payload.checksum;
  delete payload.checksum;
  assertOperationPayload(payload);
  const expected = checksumCanonicalJson(canonicalJson(payload));
  if (typeof checksum !== "string" || checksum !== expected) {
    throw new Error("Sync operation checksum mismatch");
  }
  return value as unknown as SyncOperation;
}

function cloneNote(note: Note): Note {
  return {
    ...note,
    tags: [...note.tags],
    images: [...note.images],
    files: note.files.map((file) => ({ ...file })),
  };
}

function cloneOperation(operation: SyncOperation): SyncOperation {
  return parseSyncOperation(serializeSyncOperation(operation));
}

/** Build and checksum a validated operation. The caller owns idempotent IDs and clocks. */
export function createNoteOperation(input: NoteOperationInput): SyncOperation {
  const base = {
    version: 1 as const,
    operationId: input.operationId,
    entityId: input.entityId,
    deviceId: input.deviceId,
    timestamp: input.timestamp,
    revision: input.revision,
  };
  const raw: OperationPayload = input.kind === "delete"
    ? { ...base, kind: input.kind, tombstone: input.tombstone }
    : { ...base, kind: input.kind, note: input.note };
  assertOperationPayload(raw);
  const json = canonicalJson(raw);
  const payload = JSON.parse(json) as unknown;
  assertOperationPayload(payload);
  return { ...payload, checksum: checksumCanonicalJson(json) };
}

/** Canonical serialization, including the checksum, suitable for JSON/file transfer. */
export function serializeSyncOperation(operation: SyncOperation): string {
  return canonicalJson(verifyOperation(operation));
}

/** Parse untrusted JSON and reject malformed records or checksum mismatches. */
export function parseSyncOperation(serialized: string): SyncOperation {
  let value: unknown;
  try {
    value = JSON.parse(serialized);
  } catch {
    throw new SyntaxError("Invalid sync operation JSON");
  }
  return verifyOperation(value);
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/**
 * Stable ascending order: revision, timestamp, deviceId, operationId.
 * String comparisons use UTF-16 code units, identically on every JavaScript runtime.
 */
export function compareSyncOperations(left: SyncOperation, right: SyncOperation): number {
  if (left.revision !== right.revision) return left.revision < right.revision ? -1 : 1;
  if (left.timestamp !== right.timestamp) return left.timestamp < right.timestamp ? -1 : 1;
  const deviceOrder = compareText(left.deviceId, right.deviceId);
  if (deviceOrder !== 0) return deviceOrder;
  return compareText(left.operationId, right.operationId);
}

/**
 * Last-writer-wins for whole-note snapshots using compareSyncOperations.
 * Deletes are absorbing: any observed tombstone defeats create/update, including
 * delayed or higher-revision writes, so a note cannot be silently resurrected.
 * Newer tombstones replace older tombstones by the same LWW order. A future
 * explicit restore operation would be needed to intentionally revive a note.
 */
export function mergeNoteChange(current: SyncOperation | null, incoming: SyncOperation): SyncOperation {
  const next = verifyOperation(incoming);
  if (current === null) return next;
  const previous = verifyOperation(current);
  if (previous.entityId !== next.entityId) throw new Error("Cannot merge different note entities");
  if (previous.operationId === next.operationId) {
    if (canonicalJson(operationPayload(previous)) !== canonicalJson(operationPayload(next))) {
      throw new Error("Conflicting payloads use the same operationId");
    }
    return previous;
  }
  if (previous.tombstone && !next.tombstone) return previous;
  if (!previous.tombstone && next.tombstone) return next;
  return compareSyncOperations(next, previous) > 0 ? next : previous;
}

/** Materialize the winning snapshot, or null when its tombstone wins. */
export function noteFromOperation(operation: SyncOperation): Note | null {
  const verified = verifyOperation(operation);
  return verified.tombstone ? null : cloneNote(verified.note as Note);
}

function positiveInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value <= 0) throw new RangeError(`${label} must be a positive integer`);
}

/** In-memory FIFO-by-logical-order outbox. Persistence/backoff remain caller concerns. */
export class SyncOutbox {
  private readonly pending = new Map<string, SyncOperation>();
  private readonly transport: SyncTransport;
  private readonly maxPending: number;
  private readonly batchSize: number;

  constructor(transport: SyncTransport, options: SyncOutboxOptions = {}) {
    this.transport = transport;
    this.maxPending = options.maxPending ?? 100;
    this.batchSize = options.batchSize ?? 50;
    positiveInteger(this.maxPending, "maxPending");
    positiveInteger(this.batchSize, "batchSize");
  }

  get size(): number {
    return this.pending.size;
  }

  /** Returns false for an identical duplicate; conflicting reuse of an ID throws. */
  enqueue(operation: SyncOperation): boolean {
    const copy = cloneOperation(operation);
    const existing = this.pending.get(copy.operationId);
    if (existing) {
      if (canonicalJson(operationPayload(existing)) !== canonicalJson(operationPayload(copy))) {
        throw new Error("Conflicting payloads use the same operationId");
      }
      return false;
    }
    if (this.pending.size >= this.maxPending) throw new RangeError("Sync outbox is full");
    this.pending.set(copy.operationId, copy);
    return true;
  }

  pendingOperations(): readonly SyncOperation[] {
    return [...this.pending.values()].sort(compareSyncOperations).map(cloneOperation);
  }

  /**
   * Push one bounded batch. Only acknowledged IDs are removed. A rejected push
   * leaves every operation queued; calling drain again retries the same IDs.
   * Partial acknowledgements likewise retry only the unacknowledged remainder.
   */
  async drain(batchSize = this.batchSize): Promise<SyncDrainResult> {
    positiveInteger(batchSize, "batchSize");
    const batch = this.pendingOperations().slice(0, batchSize);
    if (batch.length === 0) return { acknowledgedOperationIds: [], pendingOperationIds: [] };

    const receipt = await this.transport.push(batch);
    if (!receipt || !Array.isArray(receipt.acknowledgedOperationIds)) {
      throw new TypeError("Invalid sync push receipt");
    }
    const requested = new Set(batch.map((operation) => operation.operationId));
    const acknowledged = new Set<string>();
    for (const id of receipt.acknowledgedOperationIds) {
      if (typeof id !== "string" || !requested.has(id)) {
        throw new TypeError("Push receipt acknowledged an unknown operationId");
      }
      acknowledged.add(id);
    }
    for (const id of acknowledged) this.pending.delete(id);
    return {
      acknowledgedOperationIds: [...acknowledged],
      pendingOperationIds: this.pendingOperations().map((operation) => operation.operationId),
    };
  }
}
