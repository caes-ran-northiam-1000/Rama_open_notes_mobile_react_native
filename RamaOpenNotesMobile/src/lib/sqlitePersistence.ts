export const NOTE_STORE_KEYS = [
  "@rama/notes/v1",
  "@rama/notes/backup",
  "@rama/folders/v1",
  "@rama/prefs/v1",
  "@rama/revisions/v1",
  "@rama/voice-memos/v1",
] as const;

export type NoteStoreKey = (typeof NOTE_STORE_KEYS)[number];
export type NoteStoreSnapshot = Record<NoteStoreKey, string>;
export type NoteStoreSnapshotRead = Partial<NoteStoreSnapshot>;

export const DEFAULT_DATABASE_NAME = "rama-open-notes.sqlite";
export const PERSISTENCE_SCHEMA_VERSION = 1;
export const SCHEMA_METADATA_KEY = "schema_version";
export const LEGACY_MIGRATION_KEY = "legacy_asyncstorage_snapshot_v1";
export const LEGACY_MIGRATION_COMPLETE = "complete";

export interface MigrationMarkers {
  schemaVersion: number;
  legacyAsyncStorageMigration: "pending" | "complete";
}

export interface LegacyAsyncStorage {
  multiGet(keys: readonly string[]): Promise<readonly (readonly [string, string | null])[]>;
}

type DatabaseValue = string | number | null;
type DatabaseRow = Record<string, DatabaseValue>;

/** The small Expo SQLite surface used here; native modules are imported only by the default factory. */
export interface PersistenceDatabase {
  execAsync(source: string): Promise<void>;
  runAsync(source: string, params: DatabaseValue[]): Promise<unknown>;
  getFirstAsync(source: string, params: DatabaseValue[]): Promise<DatabaseRow | null>;
  getAllAsync(source: string, params: DatabaseValue[]): Promise<DatabaseRow[]>;
  withTransactionAsync(task: () => Promise<void>): Promise<void>;
  closeAsync(): Promise<void>;
}

export type DatabaseFactory = (databaseName: string) => Promise<PersistenceDatabase>;

export interface SQLitePersistenceOptions {
  databaseName?: string;
  databaseFactory?: DatabaseFactory;
  /** Use null to disable migration; omit to load AsyncStorage lazily on first use. */
  legacyStorage?: LegacyAsyncStorage | null;
}

export interface SQLitePersistence {
  /** Missing keys are omitted. Values are the original NoteStore JSON strings. */
  readSnapshot(): Promise<NoteStoreSnapshotRead>;
  /** Replaces all entries in one transaction; omitted keys are invalid. */
  writeSnapshot(snapshot: NoteStoreSnapshot): Promise<void>;
  /** Clears entries while retaining schema/migration markers to prevent legacy re-import. */
  clear(): Promise<void>;
  readMigrationMarkers(): Promise<MigrationMarkers>;
  close(): Promise<void>;
}

export type SQLitePersistenceErrorCode =
  | "invalid-snapshot"
  | "invalid-legacy-snapshot"
  | "invalid-database-row"
  | "unsupported-schema";

export class SQLitePersistenceError extends Error {
  readonly name = "SQLitePersistenceError";
  readonly code: SQLitePersistenceErrorCode;

  constructor(code: SQLitePersistenceErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS persistence_metadata (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS persistence_entries (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL
);
`;

const INSERT_METADATA_SQL = `
INSERT INTO persistence_metadata (key, value) VALUES (?, ?)
ON CONFLICT(key) DO UPDATE SET value = excluded.value
`;
const INSERT_LEGACY_ENTRY_SQL = `
INSERT INTO persistence_entries (key, value) VALUES (?, ?)
ON CONFLICT(key) DO NOTHING
`;
const UPSERT_ENTRY_SQL = `
INSERT INTO persistence_entries (key, value) VALUES (?, ?)
ON CONFLICT(key) DO UPDATE SET value = excluded.value
`;
const READ_ENTRIES_SQL = `
SELECT key, value FROM persistence_entries
WHERE key IN (?, ?, ?, ?, ?)
`;

const openNativeDatabase: DatabaseFactory = async (databaseName) => {
  const SQLite = await import("expo-sqlite");
  return SQLite.openDatabaseAsync(databaseName);
};

async function openLegacyAsyncStorage(): Promise<LegacyAsyncStorage> {
  const storage = await import("@react-native-async-storage/async-storage");
  return storage.default;
}

function isNoteStoreKey(key: string): key is NoteStoreKey {
  return (NOTE_STORE_KEYS as readonly string[]).includes(key);
}

function hasOwn(value: object, key: PropertyKey): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function validateSnapshot(snapshot: NoteStoreSnapshot): NoteStoreSnapshot {
  if (snapshot === null || typeof snapshot !== "object" || Array.isArray(snapshot)) {
    throw new SQLitePersistenceError("invalid-snapshot", "Snapshot must be an object");
  }
  for (const key of Object.keys(snapshot)) {
    if (!isNoteStoreKey(key)) {
      throw new SQLitePersistenceError("invalid-snapshot", `Unknown NoteStore key: ${key}`);
    }
  }

  const validated: Partial<NoteStoreSnapshot> = {};
  for (const key of NOTE_STORE_KEYS) {
    const value = (snapshot as Partial<NoteStoreSnapshot>)[key];
    if (!hasOwn(snapshot, key) || typeof value !== "string") {
      throw new SQLitePersistenceError("invalid-snapshot", `Missing or non-string value for ${key}`);
    }
    validated[key] = value;
  }
  return validated as NoteStoreSnapshot;
}

/** AsyncStorage uses null for absence; every present value must still be a string. */
function validateLegacySnapshot(value: unknown): NoteStoreSnapshotRead {
  const invalid = (reason: string): never => {
    throw new SQLitePersistenceError("invalid-legacy-snapshot", `Invalid legacy AsyncStorage snapshot: ${reason}`);
  };
  if (!Array.isArray(value)) return invalid("multiGet did not return an array");

  const seen = new Set<string>();
  const snapshot: NoteStoreSnapshotRead = {};
  for (const pair of value) {
    if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== "string") {
      return invalid("malformed key/value pair");
    }
    const [key, raw] = pair;
    if (!isNoteStoreKey(key)) return invalid(`unknown key ${key}`);
    if (seen.has(key)) return invalid(`duplicate key ${key}`);
    seen.add(key);
    if (raw !== null && typeof raw !== "string") return invalid(`non-string value for ${key}`);
    if (raw !== null) snapshot[key] = raw;
  }
  for (const key of NOTE_STORE_KEYS) {
    if (!seen.has(key)) return invalid(`missing result for ${key}`);
  }
  return snapshot;
}

function validateSchemaVersion(raw: string): number {
  const version = Number(raw);
  if (!Number.isInteger(version) || version < 1) {
    throw new SQLitePersistenceError("unsupported-schema", "Invalid persistence schema version");
  }
  if (version > PERSISTENCE_SCHEMA_VERSION) {
    throw new SQLitePersistenceError("unsupported-schema", `Unsupported persistence schema version: ${raw}`);
  }
  return version;
}

async function readMetadata(db: PersistenceDatabase, key: string): Promise<string | null> {
  const row = await db.getFirstAsync("SELECT value FROM persistence_metadata WHERE key = ?", [key]);
  if (row == null) return null;
  if (typeof row.value !== "string") {
    throw new SQLitePersistenceError("invalid-database-row", `Invalid metadata value for ${key}`);
  }
  return row.value;
}

async function writeMetadata(db: PersistenceDatabase, key: string, value: string): Promise<void> {
  await db.runAsync(INSERT_METADATA_SQL, [key, value]);
}

class SQLitePersistenceAdapter implements SQLitePersistence {
  private readonly databaseName: string;
  private readonly databaseFactory: DatabaseFactory;
  private readonly legacyStorage: LegacyAsyncStorage | null | undefined;
  private databasePromise: Promise<PersistenceDatabase> | null = null;
  private migrationComplete = false;
  private tail: Promise<void> = Promise.resolve();

  constructor(options: SQLitePersistenceOptions) {
    this.databaseName = options.databaseName ?? DEFAULT_DATABASE_NAME;
    this.databaseFactory = options.databaseFactory ?? openNativeDatabase;
    this.legacyStorage = options.legacyStorage;
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.tail.then(operation);
    this.tail = result.then(() => undefined, () => undefined);
    return result;
  }

  private getDatabase(migrateLegacy = true): Promise<PersistenceDatabase> {
    if (!this.databasePromise) {
      this.databasePromise = this.openAndInitialize().catch((error: unknown) => {
        this.databasePromise = null;
        throw error;
      });
    }
    const database = this.databasePromise;
    return migrateLegacy
      ? database.then(async (db) => {
          if (!this.migrationComplete) await this.ensureLegacyMigration(db);
          return db;
        })
      : database;
  }

  private async openAndInitialize(): Promise<PersistenceDatabase> {
    const db = await this.databaseFactory(this.databaseName);
    try {
      await db.execAsync(SCHEMA_SQL);
      await db.withTransactionAsync(async () => {
        const schema = await readMetadata(db, SCHEMA_METADATA_KEY);
        if (schema === null) {
          await writeMetadata(db, SCHEMA_METADATA_KEY, String(PERSISTENCE_SCHEMA_VERSION));
        } else {
          validateSchemaVersion(schema);
        }
      });
      return db;
    } catch (error) {
      try { await db.closeAsync(); } catch { /* Preserve the initialization error. */ }
      throw error;
    }
  }

  private async ensureLegacyMigration(db: PersistenceDatabase): Promise<void> {
    const marker = await readMetadata(db, LEGACY_MIGRATION_KEY);
    if (marker === LEGACY_MIGRATION_COMPLETE) {
      this.migrationComplete = true;
      return;
    }
    if (marker !== null) {
      throw new SQLitePersistenceError("invalid-database-row", "Invalid legacy migration marker");
    }
    if (this.legacyStorage === null) {
      await db.withTransactionAsync(async () => {
        await writeMetadata(db, LEGACY_MIGRATION_KEY, LEGACY_MIGRATION_COMPLETE);
      });
    } else {
      await this.migrateLegacySnapshot(db);
    }
    this.migrationComplete = true;
  }

  private async migrateLegacySnapshot(db: PersistenceDatabase): Promise<void> {
    const storage = this.legacyStorage ?? await openLegacyAsyncStorage();
    // Read and validate the entire batch before starting a transaction or writing a marker.
    const result: unknown = await storage.multiGet([...NOTE_STORE_KEYS]);
    const snapshot = validateLegacySnapshot(result);

    await db.withTransactionAsync(async () => {
      for (const key of NOTE_STORE_KEYS) {
        const value = snapshot[key];
        if (value !== undefined) await db.runAsync(INSERT_LEGACY_ENTRY_SQL, [key, value]);
      }
      // This becomes visible only if every imported entry commits with it.
      await writeMetadata(db, LEGACY_MIGRATION_KEY, LEGACY_MIGRATION_COMPLETE);
    });
  }

  readSnapshot(): Promise<NoteStoreSnapshotRead> {
    return this.enqueue(async () => {
      const db = await this.getDatabase();
      const rows = await db.getAllAsync(READ_ENTRIES_SQL, [...NOTE_STORE_KEYS]);
      const snapshot: NoteStoreSnapshotRead = {};
      for (const row of rows) {
        if (typeof row.key !== "string" || !isNoteStoreKey(row.key) || typeof row.value !== "string") {
          throw new SQLitePersistenceError("invalid-database-row", "Invalid NoteStore entry in SQLite");
        }
        snapshot[row.key] = row.value;
      }
      return snapshot;
    });
  }

  writeSnapshot(snapshot: NoteStoreSnapshot): Promise<void> {
    let validated: NoteStoreSnapshot;
    try {
      validated = validateSnapshot(snapshot);
    } catch (error) {
      return Promise.reject(error);
    }

    return this.enqueue(async () => {
      const db = await this.getDatabase();
      await db.withTransactionAsync(async () => {
        await db.runAsync("DELETE FROM persistence_entries", []);
        for (const key of NOTE_STORE_KEYS) {
          await db.runAsync(UPSERT_ENTRY_SQL, [key, validated[key]]);
        }
      });
    });
  }

  clear(): Promise<void> {
    return this.enqueue(async () => {
      const db = await this.getDatabase();
      await db.withTransactionAsync(async () => {
        await db.runAsync("DELETE FROM persistence_entries", []);
      });
    });
  }

  readMigrationMarkers(): Promise<MigrationMarkers> {
    return this.enqueue(async () => {
      const db = await this.getDatabase(false);
      const schema = await readMetadata(db, SCHEMA_METADATA_KEY);
      if (schema === null) {
        throw new SQLitePersistenceError("invalid-database-row", "Missing persistence schema marker");
      }
      const migration = await readMetadata(db, LEGACY_MIGRATION_KEY);
      if (migration !== null && migration !== LEGACY_MIGRATION_COMPLETE) {
        throw new SQLitePersistenceError("invalid-database-row", "Invalid legacy migration marker");
      }
      return {
        schemaVersion: validateSchemaVersion(schema),
        legacyAsyncStorageMigration: migration === LEGACY_MIGRATION_COMPLETE ? "complete" : "pending",
      };
    });
  }

  close(): Promise<void> {
    return this.enqueue(async () => {
      const pending = this.databasePromise;
      this.databasePromise = null;
      this.migrationComplete = false;
      if (pending) await (await pending).closeAsync();
    });
  }
}

export function createSQLitePersistence(options: SQLitePersistenceOptions = {}): SQLitePersistence {
  return new SQLitePersistenceAdapter(options);
}
