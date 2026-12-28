import { test } from "node:test";
import assert from "node:assert/strict";
import {
  LEGACY_MIGRATION_KEY,
  LEGACY_MIGRATION_COMPLETE,
  NOTE_STORE_KEYS,
  PERSISTENCE_SCHEMA_VERSION,
  SCHEMA_METADATA_KEY,
  SQLitePersistenceError,
  createSQLitePersistence,
  type LegacyAsyncStorage,
  type NoteStoreSnapshot,
  type PersistenceDatabase,
} from "./sqlitePersistence.ts";

const NOTES_KEY = "@rama/notes/v1";
const NOTES_BACKUP_KEY = "@rama/notes/backup";
const FOLDERS_KEY = "@rama/folders/v1";
const PREFS_KEY = "@rama/prefs/v1";
const REVISIONS_KEY = "@rama/revisions/v1";
const VOICE_MEMOS_KEY = "@rama/voice-memos/v1";

type Params = (string | number | null)[];
type Row = Record<string, string | number | null>;

function normalize(sql: string): string {
  return sql.trim().replace(/\s+/g, " ");
}

/** Deterministic in-memory driver with real transaction copy/commit/rollback semantics. */
class FakeDatabase implements PersistenceDatabase {
  private entries = new Map<string, string>();
  private metadata = new Map<string, string>();
  private transactionEntries: Map<string, string> | null = null;
  private transactionMetadata: Map<string, string> | null = null;
  readonly events: string[] = [];
  readonly statements: { sql: string; params: Params }[] = [];
  writeInterceptor: ((sql: string, params: Params) => Promise<void>) | null = null;
  interruptPending: (() => void) | null = null;
  closeCalls = 0;

  get inTransaction(): boolean {
    return this.transactionEntries !== null;
  }

  private currentEntries(): Map<string, string> {
    return this.transactionEntries ?? this.entries;
  }

  private currentMetadata(): Map<string, string> {
    return this.transactionMetadata ?? this.metadata;
  }

  resetLog(): void {
    this.events.length = 0;
    this.statements.length = 0;
  }

  committedEntries(): Record<string, string> {
    return Object.fromEntries(this.entries);
  }

  committedMetadata(): Record<string, string> {
    return Object.fromEntries(this.metadata);
  }

  metadataForTest(key: string, value: string): void {
    this.metadata.set(key, value);
  }

  async execAsync(source: string): Promise<void> {
    const sql = normalize(source);
    if (!sql.startsWith("CREATE TABLE IF NOT EXISTS persistence_metadata")) {
      throw new Error(`Unexpected exec SQL: ${sql}`);
    }
    this.statements.push({ sql, params: [] });
  }

  async runAsync(source: string, params: Params = []): Promise<unknown> {
    const sql = normalize(source);
    this.statements.push({ sql, params: [...params] });
    if (this.writeInterceptor) await this.writeInterceptor(sql, params);

    if (sql.startsWith("INSERT INTO persistence_metadata")) {
      const [key, value] = params;
      if (typeof key !== "string" || typeof value !== "string") throw new Error("Invalid metadata bindings");
      this.currentMetadata().set(key, value);
      return { changes: 1 };
    }
    if (sql.startsWith("INSERT INTO persistence_entries")) {
      const [key, value] = params;
      if (typeof key !== "string" || typeof value !== "string") throw new Error("Invalid entry bindings");
      const target = this.currentEntries();
      if (!sql.includes("ON CONFLICT(key) DO NOTHING") || !target.has(key)) target.set(key, value);
      return { changes: 1 };
    }
    if (sql === "DELETE FROM persistence_entries") {
      this.currentEntries().clear();
      return { changes: 1 };
    }
    throw new Error(`Unexpected run SQL: ${sql}`);
  }

  async getFirstAsync(source: string, params: Params = []): Promise<Row | null> {
    const sql = normalize(source);
    if (sql === "SELECT value FROM persistence_metadata WHERE key = ?") {
      const key = params[0];
      if (typeof key !== "string") throw new Error("Invalid metadata key");
      const value = this.currentMetadata().get(key);
      return value === undefined ? null : { value };
    }
    if (sql.startsWith("SELECT key, value FROM persistence_entries")) {
      const key = params[0];
      if (typeof key !== "string") throw new Error("Invalid entry key");
      const value = this.currentEntries().get(key);
      return value === undefined ? null : { key, value };
    }
    throw new Error(`Unexpected first SQL: ${sql}`);
  }

  async getAllAsync(source: string, params: Params = []): Promise<Row[]> {
    const sql = normalize(source);
    if (sql.startsWith("SELECT key, value FROM persistence_entries")) {
      const keys = new Set(params.filter((value): value is string => typeof value === "string"));
      return [...this.currentEntries()]
        .filter(([key]) => keys.has(key))
        .map(([key, value]) => ({ key, value }));
    }
    throw new Error(`Unexpected all SQL: ${sql}`);
  }

  async withTransactionAsync(task: () => Promise<void>): Promise<void> {
    if (this.inTransaction) throw new Error("Nested transaction");
    this.transactionEntries = new Map(this.entries);
    this.transactionMetadata = new Map(this.metadata);
    this.events.push("begin");
    try {
      await task();
      this.entries = this.transactionEntries;
      this.metadata = this.transactionMetadata;
      this.events.push("commit");
    } catch (error) {
      this.events.push("rollback");
      throw error;
    } finally {
      this.transactionEntries = null;
      this.transactionMetadata = null;
    }
  }

  interruptSync(): void {
    this.interruptPending?.();
  }

  async closeAsync(): Promise<void> {
    this.closeCalls++;
  }
}

function makeSnapshot(version = 1): NoteStoreSnapshot {
  const notes = JSON.stringify([{ id: `note-${version}`, title: `Note ${version}`, body: "line 1\nline 2" }]);
  return {
    [NOTES_KEY]: notes,
    [NOTES_BACKUP_KEY]: notes,
    [FOLDERS_KEY]: JSON.stringify([{ name: `folder-${version}` }]),
    [PREFS_KEY]: JSON.stringify({ themeId: `theme-${version}` }),
    [REVISIONS_KEY]: JSON.stringify({ [`note-${version}`]: [{ title: `revision-${version}` }] }),
    [VOICE_MEMOS_KEY]: "[]",
  };
}

function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

class LegacyFixture implements LegacyAsyncStorage {
  readonly values: Map<string, unknown>;
  reads = 0;
  removeCalls = 0;

  constructor(values: Record<string, unknown>) {
    this.values = new Map(Object.entries(values));
  }

  async multiGet(keys: readonly string[]): Promise<readonly (readonly [string, string | null])[]> {
    this.reads++;
    return keys.map((key) => [
      key,
      this.values.has(key) ? this.values.get(key) as string | null : null,
    ] as const);
  }

  async removeItem(key: string): Promise<void> {
    this.removeCalls++;
    this.values.delete(key);
  }

  async clear(): Promise<void> {
    this.removeCalls++;
    this.values.clear();
  }
}

function makePersistence(driver: FakeDatabase, legacyStorage: LegacyAsyncStorage | null = null) {
  return createSQLitePersistence({ databaseFactory: async () => driver, legacyStorage });
}

test("module import is Node-safe and writeSnapshot commits all five bound values together", async () => {
  const driver = new FakeDatabase();
  const persistence = makePersistence(driver);
  await persistence.readSnapshot();
  driver.resetLog();

  const snapshot = makeSnapshot();
  await persistence.writeSnapshot(snapshot);

  assert.deepEqual(driver.events, ["begin", "commit"]);
  assert.equal(driver.inTransaction, false);
  assert.deepEqual(
    driver.statements.filter(({ sql }) => sql.startsWith("INSERT INTO persistence_entries")).map(({ params }) => params[0]),
    [...NOTE_STORE_KEYS],
  );
  assert.ok(driver.statements.every(({ sql }) => !sql.includes("note-1")));
  assert.deepEqual(await persistence.readSnapshot(), snapshot);
  assert.deepEqual(await persistence.readMigrationMarkers(), {
    schemaVersion: PERSISTENCE_SCHEMA_VERSION,
    legacyAsyncStorageMigration: "complete",
  });

  await persistence.close();
  assert.equal(driver.closeCalls, 1);
});

test("a mid-write failure rolls back notes primary, last-good, and every other key", async () => {
  const driver = new FakeDatabase();
  const persistence = makePersistence(driver);
  const previous = makeSnapshot(1);
  await persistence.writeSnapshot(previous);
  driver.resetLog();

  driver.writeInterceptor = async (_sql, params) => {
    if (params[0] === PREFS_KEY) throw new Error("disk full");
  };
  await assert.rejects(persistence.writeSnapshot(makeSnapshot(2)), /disk full/);

  assert.deepEqual(driver.events, ["begin", "rollback"]);
  assert.equal(driver.inTransaction, false);
  assert.deepEqual(await persistence.readSnapshot(), previous);

  driver.writeInterceptor = null;
  await persistence.writeSnapshot(makeSnapshot(2));
  assert.deepEqual(await persistence.readSnapshot(), makeSnapshot(2));
});

test("interrupting the last-good write rolls back the already-written notes primary", { timeout: 5000 }, async () => {
  const driver = new FakeDatabase();
  const persistence = makePersistence(driver);
  const previous = makeSnapshot(1);
  await persistence.writeSnapshot(previous);
  driver.resetLog();

  const started = deferred();
  const blocked = deferred();
  driver.writeInterceptor = async (_sql, params) => {
    if (params[0] === NOTES_BACKUP_KEY) {
      driver.interruptPending = () => blocked.reject(new Error("SQLITE_INTERRUPT"));
      started.resolve();
      try { await blocked.promise; } finally { driver.interruptPending = null; }
    }
  };

  const writing = persistence.writeSnapshot(makeSnapshot(2));
  await started.promise;
  assert.equal(driver.inTransaction, true);
  driver.interruptSync();
  await assert.rejects(writing, /SQLITE_INTERRUPT/);

  assert.deepEqual(driver.events, ["begin", "rollback"]);
  assert.deepEqual(await persistence.readSnapshot(), previous);

  driver.writeInterceptor = null;
  await persistence.writeSnapshot(makeSnapshot(2));
  assert.deepEqual(await persistence.readSnapshot(), makeSnapshot(2));
});

test("legacy migration validates the whole batch, retains source data, and is idempotent", async () => {
  const driver = new FakeDatabase();
  const legacy = new LegacyFixture(makeSnapshot());
  const original = [...legacy.values];
  const persistence = makePersistence(driver, legacy);

  assert.deepEqual(await persistence.readSnapshot(), makeSnapshot());
  assert.equal(legacy.reads, 1);
  assert.deepEqual(await persistence.readSnapshot(), makeSnapshot());
  assert.equal(legacy.reads, 1);
  assert.equal(legacy.removeCalls, 0);
  assert.deepEqual([...legacy.values], original);
  assert.equal(driver.committedMetadata()[LEGACY_MIGRATION_KEY], LEGACY_MIGRATION_COMPLETE);
});

test("malformed legacy values do not write entries or mark migration complete", async () => {
  const driver = new FakeDatabase();
  const legacy = new LegacyFixture({ ...makeSnapshot(), [PREFS_KEY]: 42 });
  const persistence = makePersistence(driver, legacy);

  await assert.rejects(
    persistence.readSnapshot(),
    (error: unknown) => error instanceof SQLitePersistenceError && error.code === "invalid-legacy-snapshot",
  );
  assert.deepEqual(driver.committedEntries(), {});
  assert.deepEqual(driver.events, ["begin", "commit"]);
  assert.deepEqual(await persistence.readMigrationMarkers(), {
    schemaVersion: PERSISTENCE_SCHEMA_VERSION,
    legacyAsyncStorageMigration: "pending",
  });
  assert.equal(legacy.removeCalls, 0);
  assert.equal(legacy.values.get(PREFS_KEY), 42);

  legacy.values.set(PREFS_KEY, makeSnapshot()[PREFS_KEY]);
  assert.deepEqual(await persistence.readSnapshot(), makeSnapshot());
  assert.equal(legacy.reads, 2);
  assert.equal((await persistence.readMigrationMarkers()).legacyAsyncStorageMigration, "complete");
});

test("an incomplete legacy multiGet batch is rejected before a migration transaction", async () => {
  const driver = new FakeDatabase();
  const complete = NOTE_STORE_KEYS.map((key) => [key, makeSnapshot()[key]] as const);
  let reads = 0;
  const legacy: LegacyAsyncStorage = {
    async multiGet() {
      reads++;
      return complete.slice(0, -1);
    },
  };
  const persistence = makePersistence(driver, legacy);
  await persistence.readMigrationMarkers();
  driver.resetLog();

  await assert.rejects(persistence.readSnapshot(), /missing result/);
  assert.equal(reads, 1);
  assert.deepEqual(driver.events, []);
  assert.deepEqual(driver.committedEntries(), {});
  assert.equal(driver.committedMetadata()[LEGACY_MIGRATION_KEY], undefined);
});

test("an interrupted migration rolls back imported entries and its completion marker", { timeout: 5000 }, async () => {
  const driver = new FakeDatabase();
  const legacy = new LegacyFixture(makeSnapshot());
  const persistence = makePersistence(driver, legacy);
  await persistence.readMigrationMarkers();
  driver.resetLog();

  const started = deferred();
  const blocked = deferred();
  driver.writeInterceptor = async (_sql, params) => {
    if (params[0] === PREFS_KEY) {
      driver.interruptPending = () => blocked.reject(new Error("SQLITE_INTERRUPT"));
      started.resolve();
      try { await blocked.promise; } finally { driver.interruptPending = null; }
    }
  };

  const reading = persistence.readSnapshot();
  await started.promise;
  driver.interruptSync();
  await assert.rejects(reading, /SQLITE_INTERRUPT/);

  assert.deepEqual(driver.events, ["begin", "rollback"]);
  assert.deepEqual(driver.committedEntries(), {});
  assert.equal(driver.committedMetadata()[LEGACY_MIGRATION_KEY], undefined);
  assert.equal((await persistence.readMigrationMarkers()).legacyAsyncStorageMigration, "pending");
  assert.equal(legacy.removeCalls, 0);

  driver.writeInterceptor = null;
  assert.deepEqual(await persistence.readSnapshot(), makeSnapshot());
  assert.equal(legacy.reads, 2);
  assert.equal(driver.committedMetadata()[LEGACY_MIGRATION_KEY], LEGACY_MIGRATION_COMPLETE);
});

test("missing legacy keys remain missing rather than receiving synthesized values", async () => {
  const driver = new FakeDatabase();
  const legacy = new LegacyFixture({
    [NOTES_KEY]: makeSnapshot()[NOTES_KEY],
    [FOLDERS_KEY]: makeSnapshot()[FOLDERS_KEY],
  });
  const persistence = makePersistence(driver, legacy);

  assert.deepEqual(await persistence.readSnapshot(), {
    [NOTES_KEY]: makeSnapshot()[NOTES_KEY],
    [FOLDERS_KEY]: makeSnapshot()[FOLDERS_KEY],
  });
  assert.equal((await persistence.readMigrationMarkers()).legacyAsyncStorageMigration, "complete");
});

test("clear commits an empty entry set but keeps migration markers and retained legacy data", async () => {
  const driver = new FakeDatabase();
  const legacy = new LegacyFixture(makeSnapshot(1));
  const persistence = makePersistence(driver, legacy);
  await persistence.writeSnapshot(makeSnapshot(2));
  assert.equal(legacy.reads, 1);
  driver.resetLog();

  await persistence.clear();

  assert.deepEqual(driver.events, ["begin", "commit"]);
  assert.deepEqual(await persistence.readSnapshot(), {});
  assert.deepEqual(await persistence.readMigrationMarkers(), {
    schemaVersion: PERSISTENCE_SCHEMA_VERSION,
    legacyAsyncStorageMigration: "complete",
  });
  assert.equal(driver.committedMetadata()[SCHEMA_METADATA_KEY], String(PERSISTENCE_SCHEMA_VERSION));
  assert.equal(legacy.reads, 1);
  assert.equal(legacy.removeCalls, 0);
});

test("invalid snapshots are rejected before opening native storage", async () => {
  let factoryCalls = 0;
  const persistence = createSQLitePersistence({
    databaseFactory: async () => {
      factoryCalls++;
      throw new Error("native storage should not open");
    },
    legacyStorage: null,
  });

  await assert.rejects(
    persistence.writeSnapshot({ [NOTES_KEY]: "[]" } as NoteStoreSnapshot),
    (error: unknown) => error instanceof SQLitePersistenceError && error.code === "invalid-snapshot",
  );
  await assert.rejects(
    persistence.writeSnapshot({ ...makeSnapshot(), unexpected: "value" } as NoteStoreSnapshot),
    /Unknown NoteStore key/,
  );
  assert.equal(factoryCalls, 0);
});

test("schema markers reject a newer database instead of modifying it", async () => {
  const driver = new FakeDatabase();
  const persistence = makePersistence(driver);
  await persistence.readMigrationMarkers();
  driver.metadataForTest(SCHEMA_METADATA_KEY, "999");
  driver.resetLog();
  const reopened = makePersistence(driver);

  await assert.rejects(
    reopened.readSnapshot(),
    (error: unknown) => error instanceof SQLitePersistenceError && error.code === "unsupported-schema",
  );
  assert.deepEqual(driver.events, ["begin", "rollback"]);
  assert.equal(driver.closeCalls, 1);
});
