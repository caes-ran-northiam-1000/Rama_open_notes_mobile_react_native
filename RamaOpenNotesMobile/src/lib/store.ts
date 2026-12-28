import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import { saveImageToDisk, deleteFileIfLocal, deleteNoteArtifacts, noteArtifactPaths } from "./fileNotes";
import { scheduleReminder, cancelReminder } from "./notifications";
import { Note, Folder, NoteRevision, NoteWidget, Preferences, SortOption, NoteCollection, CollectionNote, PencilNote, PencilStroke, VoiceMemo, MAX_NOTES_PER_COLLECTION, DEFAULT_COLLECTION_NAME } from "./types";
import { uid } from "./id";
import CryptoJS from "crypto-js";
import { encryptField, decryptField, newPinSalt } from "./cryptoNotes.ts";
import { BACKUP_LIMITS, BackupError, parseBackupPayload, planRestore, sanitizePrefs, type BackupPayload } from "./backup.ts";
import { BACKUP_CIPHER, decryptBackupValue, deriveBackupKey, encryptBackupValue } from "./backupCrypto.ts";
import { getDeviceBackupKey, legacyBackupKeys, rememberLegacyBackupKey } from "./backupKeys.ts";
import { recordDiagnostic } from "./diagnostics.ts";
import { PersistenceQueue, settleAll } from "./persistenceQueue.ts";
import { searchNotes } from "./search.ts";
import { filterSearchCandidates, matchesQuotedPhrases, parseAdvancedSearch } from "./advancedSearch.ts";
import { normalizeReviewSettings } from "./review.ts";
import { canonicalizeTag, normalizeTags, renameTagTree, removeTagTree } from "./tags.ts";
import { normalizeSmartCollections } from "./smartCollections.ts";
import { DEFAULT_THEME_ID, normalizeCustomThemes, normalizeThemeId } from "./shellTheme.ts";
import { normalizeCustomTemplates } from "./templates.ts";
import { normalizeSavedSearches } from "./savedSearches.ts";
import {
  createSQLitePersistence,
  NOTE_STORE_KEYS,
  type NoteStoreSnapshot,
  type SQLitePersistence,
} from "./sqlitePersistence.ts";
import { syncWidgetData } from "./widgetBridge";
import { extractInlineWidgets } from "./widgets";
import { buildFolderTree, normalizeFolderName, validateFolderMove, validateFolderName, type FolderTreeNode } from "./folderModel.ts";
import { noteHasMedia } from "./noteMedia.ts";
import { htmlToMarkdownWithImages, looksLikeHtml } from "./htmlMd.ts";

const NOTES_KEY = "@rama/notes/v1";
const NOTES_BACKUP_KEY = "@rama/notes/backup";
const FOLDERS_KEY = "@rama/folders/v1";
const PREFS_KEY = "@rama/prefs/v1";
const REVISIONS_KEY = "@rama/revisions/v1";
const VOICE_MEMOS_KEY = "@rama/voice-memos/v1";
const BACKUP_FORMAT_VERSION = 3;

const defaultPrefs: Preferences = {
  themeId: DEFAULT_THEME_ID, filterId: "none", sortBy: "updated",
  sortAsc: false, pinnedFirst: true, viewMode: "grid", passcodeHash: "", defaultFolder: "", haptics: true,     lastExportAt: 0, customTemplates: [], customThemes: [], savedSearches: [], translucency: 0, highContrast: false, wordGoal: 0, fontFamily: "", fontWeight: 400, language: "en",
  autoCorrect: true, shareToJournal: false, journalPrompt: false,
  pinSalt: "", appLockTimeout: 0, dailyNoteAuto: false, streakFreeze: false, autoBackup: false, backupDirUri: "", lastBackupAt: 0,
  lastManualBackupAt: 0, lastManualRestoreAt: 0,
  notifyOnThisDay: true, notifyStreakRisk: true, notifyWeeklyReport: true, notifyReview: true,
  reviewIntervalDays: 7, reviewMinWords: 50, smartCollections: [],
};

function parseJSON<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try { return JSON.parse(raw) as T; } catch { return fallback; }
}

function validPencilStrokes(strokes: readonly PencilStroke[]): boolean {
  if (strokes.length > BACKUP_LIMITS.MAX_PENCIL_STROKES_PER_NOTE) return false;
  let totalBytes = 0;
  return strokes.every((stroke) => {
    if (typeof stroke.points !== "string" || stroke.points.length > BACKUP_LIMITS.MAX_PENCIL_PATH_BYTES ||
        !/^#[\da-f]{6}$/i.test(stroke.color) || !Number.isInteger(stroke.width) || stroke.width < 1 || stroke.width > 64 ||
        (stroke.type !== undefined && stroke.type !== "pen" && stroke.type !== "eraser")) return false;
    totalBytes += stroke.points.length;
    return totalBytes <= BACKUP_LIMITS.MAX_PENCIL_DATA_PER_NOTE;
  });
}

export class NoteStore {
  notes: Note[] = [];
  folders: Folder[] = [];
  prefs: Preferences = defaultPrefs;
  voiceMemos: VoiceMemo[] = [];
  /** noteId → revision snapshots (stored separately from the notes blob) */
  revisionsMap: Record<string, NoteRevision[]> = {};
  /** bumped on every emit — use as a useMemo dep instead of store.notes identity */
  rev = 0;
  private listeners = new Set<() => void>();
  loaded = false;
  persistenceError: string | null = null;
  private loadPromise: Promise<void> | null = null;
  private dirty = new Map<string, number>();
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private persistenceQueue = new PersistenceQueue();
  private sqlite: SQLitePersistence | null = null;

  subscribe(fn: () => void) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  private viewCache: { active: Note[]; archived: Note[]; trashed: Note[] } | null = null;
  private familyCache = new Map<string, Set<string>>();
  private emit() {
    this.rev++;
    this.viewCache = null;
    this.familyCache.clear();
    this.listeners.forEach((f) => f());
    // Sync widget data in the background (non-blocking)
    void syncWidgetData(this.notes).catch(() => {});
  }

  load(): Promise<void> {
    if (this.loadPromise) return this.loadPromise;
    this.loadPromise = this.loadInternal().then(() => {
      this.loaded = true;
      this.emit();
    }).catch((error) => {
      recordDiagnostic({ severity: "error", operation: "store.load", category: "storage", message: "storage.read_failed" });
      this.loadPromise = null;
      throw error;
    });
    return this.loadPromise;
  }

  private markDirty(key: string) {
    this.dirty.set(key, (this.dirty.get(key) ?? 0) + 1);
  }

  private getSQLite(): SQLitePersistence {
    if (!this.sqlite) this.sqlite = createSQLitePersistence({ legacyStorage: AsyncStorage });
    return this.sqlite;
  }

  private reconcileReminder(note: Note): void {
    const shouldSchedule = note.deletedAt == null && note.archivedAt == null &&
      !note.locked && !note.incognito && note.remindAt != null && note.remindAt > Date.now();
    const operation = shouldSchedule ? scheduleReminder(note) : cancelReminder(note.id);
    void operation.catch(() => {});
  }

  private touchesReminderSettings(patch: Partial<Note>): boolean {
    return patch.remindAt !== undefined || patch.remindSilent !== undefined ||
      patch.remindRepeat !== undefined || patch.deletedAt !== undefined ||
      patch.archivedAt !== undefined || patch.locked !== undefined || patch.incognito !== undefined;
  }

  private async readSnapshot(): Promise<Partial<NoteStoreSnapshot>> {
    if (Platform.OS !== "web") return this.getSQLite().readSnapshot();
    const entries = await AsyncStorage.multiGet([...NOTE_STORE_KEYS]);
    return Object.fromEntries(entries.filter((entry): entry is [string, string] => entry[1] !== null)) as Partial<NoteStoreSnapshot>;
  }

  private serializeSnapshot(): NoteStoreSnapshot {
    const notes = JSON.stringify(this.notes.map((n) => n.locked && n.pinHash
      ? {
          ...n,
          title: encryptField(n.title, n.pinHash),
          body: encryptField(n.body, n.pinHash),
          widgets: encryptField(JSON.stringify(n.widgets ?? []), n.pinHash),
          pencilNotes: encryptField(JSON.stringify(n.pencilNotes ?? []), n.pinHash),
        }
      : n));
    const byId = new Map(this.notes.map((n) => [n.id, n]));
    const revisions: Record<string, unknown> = {};
    for (const [nid, revs] of Object.entries(this.revisionsMap)) {
      const n = byId.get(nid);
      revisions[nid] = n?.locked && n.pinHash
        ? revs.map((r) => ({
            ...r,
            title: encryptField(r.title, n.pinHash),
            body: encryptField(r.body, n.pinHash),
            widgets: encryptField(JSON.stringify(r.widgets ?? []), n.pinHash),
          }))
        : revs;
    }
    return {
      [NOTES_KEY]: notes,
      [NOTES_BACKUP_KEY]: notes,
      [FOLDERS_KEY]: JSON.stringify(this.folders),
      [PREFS_KEY]: JSON.stringify(this.prefs),
      [REVISIONS_KEY]: JSON.stringify(revisions),
      [VOICE_MEMOS_KEY]: JSON.stringify(this.voiceMemos),
    };
  }

  private async loadInternal() {
      const snapshot = await this.readSnapshot();
      const nRaw = snapshot[NOTES_KEY] ?? null;
      const fRaw = snapshot[FOLDERS_KEY] ?? null;
      const pRaw = snapshot[PREFS_KEY] ?? null;
      const rRaw = snapshot[REVISIONS_KEY] ?? null;
      const vmRaw = snapshot[VOICE_MEMOS_KEY] ?? null;
      // notes: fall back to last-good backup if the primary blob is corrupt
      let notesParsed: Note[] | null = null;
      try { notesParsed = nRaw ? JSON.parse(nRaw) : null; } catch { notesParsed = null; }
      if (!Array.isArray(notesParsed)) {
        const backup = parseJSON<Note[] | null>(snapshot[NOTES_BACKUP_KEY] ?? null, null);
        if (Array.isArray(backup)) notesParsed = backup;
      }
      let notesMigrated = false;
      if (Array.isArray(notesParsed)) this.notes = notesParsed.map((note) => {
        const tags = normalizeTags(note.tags ?? []);
        if (tags.join("\u0000") !== (note.tags ?? []).join("\u0000")) notesMigrated = true;
        return { ...note, tags };
      });
      const folders = parseJSON<Folder[] | null>(fRaw, null);
      let foldersMigrated = false;
      if (Array.isArray(folders)) this.folders = folders.map((f) => {
        if (f.icon === undefined) foldersMigrated = true;
        return { ...f, icon: f.icon ?? "" };
      });
      const prefs = parseJSON<Preferences | null>(pRaw, null);
      let prefsMigrated = false;
      if (prefs && typeof prefs === "object") {
        const { darkMode: legacyDarkMode, textScale: legacyTextScale, ...storedPrefs } = prefs as Preferences & { darkMode?: unknown; textScale?: unknown };
        if (legacyDarkMode !== undefined || legacyTextScale !== undefined) prefsMigrated = true;
        this.prefs = { ...defaultPrefs, ...storedPrefs };
        const legacyFallbackId = legacyDarkMode === true ? "plain-dark" : DEFAULT_THEME_ID;
        const themeId = normalizeThemeId(this.prefs.themeId, normalizeCustomThemes(this.prefs.customThemes), legacyFallbackId);
        if (themeId !== this.prefs.themeId) prefsMigrated = true;
        const review = normalizeReviewSettings({ intervalDays: this.prefs.reviewIntervalDays, minWords: this.prefs.reviewMinWords });
        if (review.intervalDays !== this.prefs.reviewIntervalDays || review.minWords !== this.prefs.reviewMinWords) {
          prefsMigrated = true;
        }
        const smartCollections = normalizeSmartCollections(this.prefs.smartCollections);
        if (JSON.stringify(smartCollections) !== JSON.stringify(this.prefs.smartCollections)) prefsMigrated = true;
        const customTemplates = normalizeCustomTemplates(this.prefs.customTemplates);
        if (JSON.stringify(customTemplates) !== JSON.stringify(this.prefs.customTemplates)) prefsMigrated = true;
        const customThemes = normalizeCustomThemes(this.prefs.customThemes);
        if (JSON.stringify(customThemes) !== JSON.stringify(this.prefs.customThemes)) prefsMigrated = true;
        const savedSearches = normalizeSavedSearches(this.prefs.savedSearches);
        if (JSON.stringify(savedSearches) !== JSON.stringify(this.prefs.savedSearches)) prefsMigrated = true;
        this.prefs = { ...this.prefs, themeId, reviewIntervalDays: review.intervalDays, reviewMinWords: review.minWords, smartCollections, customTemplates, customThemes, savedSearches };
      }
      // ensure a PIN salt exists once a passcode is set
      if (this.prefs.passcodeHash && !this.prefs.pinSalt) {
        this.prefs.pinSalt = newPinSalt();
        this.markDirty(PREFS_KEY); this.schedulePersist();
      }
      const revs = parseJSON<Record<string, NoteRevision[]> | null>(rRaw, null);
      if (revs && typeof revs === "object") this.revisionsMap = revs;
      const voiceMemos = parseJSON<unknown>(vmRaw, null);
      let voiceMemosMigrated = false;
      if (Array.isArray(voiceMemos)) {
        this.voiceMemos = voiceMemos.flatMap((memo): VoiceMemo[] => {
          if (!memo || typeof memo !== "object" || Array.isArray(memo)) {
            voiceMemosMigrated = true;
            return [];
          }
          const item = memo as Partial<VoiceMemo>;
          if (typeof item.id !== "string" || !item.id || item.id.length > 80 ||
              typeof item.title !== "string" || item.title.length > 500 ||
              typeof item.path !== "string" || !item.path || item.path.length > 4096 ||
              typeof item.mime !== "string" || item.mime.length > 120 ||
              (item.noteId !== undefined && (typeof item.noteId !== "string" || !item.noteId || item.noteId.length > 80)) ||
              !Number.isSafeInteger(item.size) || (item.size ?? -1) < 0 ||
              !Number.isFinite(item.duration) || (item.duration ?? -1) < 0 ||
              !Number.isSafeInteger(item.createdAt) || (item.createdAt ?? -1) < 0) {
            voiceMemosMigrated = true;
            return [];
          }
          return [item as VoiceMemo];
        });
        if (voiceMemosMigrated) this.markDirty(VOICE_MEMOS_KEY);
      } else if (vmRaw !== null) {
        this.voiceMemos = [];
        this.markDirty(VOICE_MEMOS_KEY);
        voiceMemosMigrated = true;
      }
      // decrypt locked-note bodies/titles + their revisions (AES at rest)
      for (const n of this.notes) {
        if (n.locked && n.pinHash) {
          n.title = decryptField(n.title, n.pinHash);
          n.body = decryptField(n.body, n.pinHash);
          const storedWidgets = (n as Note & { widgets?: unknown }).widgets;
          if (typeof storedWidgets === "string") {
            n.widgets = JSON.parse(decryptField(storedWidgets, n.pinHash)) as NoteWidget[];
          }
          const storedPencilNotes = (n as Note & { pencilNotes?: unknown }).pencilNotes;
          if (typeof storedPencilNotes === "string") {
            n.pencilNotes = JSON.parse(decryptField(storedPencilNotes, n.pinHash)) as PencilNote[];
          }
        }
        if (!Array.isArray(n.widgets)) {
          n.widgets = [];
          notesMigrated = true;
        }
        const extracted = extractInlineWidgets(n.body, uid);
        if (extracted.body !== n.body) {
          n.body = extracted.body;
          n.widgets = [...n.widgets, ...extracted.widgets];
          notesMigrated = true;
        }
      }
      for (const [nid, revs] of Object.entries(this.revisionsMap)) {
        const n = this.notes.find((x) => x.id === nid);
        if (n?.locked && n.pinHash) {
          this.revisionsMap[nid] = revs.map((r) => {
            const storedWidgets = (r as NoteRevision & { widgets?: unknown }).widgets;
            return {
              ...r,
              title: decryptField(r.title, n.pinHash),
              body: decryptField(r.body, n.pinHash),
              widgets: typeof storedWidgets === "string"
                ? JSON.parse(decryptField(storedWidgets, n.pinHash)) as NoteWidget[]
                : r.widgets,
            };
          });
        }
      }
      if ([40, 24, 19, 25].includes(this.prefs.translucency)) {
        this.prefs.translucency = 0;
        prefsMigrated = true;
      }
      // auto-purge trash older than 30 days
      const cutoff = Date.now() - 30 * 86400_000;
      const expired = this.notes.filter((n) => n.deletedAt !== null && n.deletedAt < cutoff);
      expired.forEach((n) => cancelReminder(n.id));
      if (expired.length) {
        this.detachVoiceMemosFromNotes(new Set(expired.map((note) => note.id)));
        this.notes = this.notes.filter((n) => !(n.deletedAt !== null && n.deletedAt < cutoff));
        const retained = new Set(this.notes.flatMap(noteArtifactPaths));
        for (const n of expired) {
          await deleteNoteArtifacts(n, retained);
          delete this.revisionsMap[n.id];
        }
        this.markDirty(NOTES_KEY);
        this.markDirty(REVISIONS_KEY);
      }
      // migrate v1 notes: embedded revisions → revisionsMap; strip the field
      let migratedRevs = false;
      for (const n of this.notes as any[]) {
        if (Array.isArray(n.revisions) && n.revisions.length) {
          if (!this.revisionsMap[n.id]) this.revisionsMap[n.id] = n.revisions;
          delete n.revisions;
          migratedRevs = true;
        }
      }
      // migrate: change empty/white notes to blue
      let migratedColors = false;
      for (const n of this.notes) {
        if (n.color === "" || n.color === "white") {
          n.color = "blue";
          migratedColors = true;
        }
      }
      // migrate: create Default collection and migrate subNotes
      let migratedCollections = false;
      for (const n of this.notes) {
        // Migrate existing subNotes to Default collection
        if (n.subNotes && n.subNotes.length > 0 && (!n.collections || n.collections.length === 0)) {
          const defaultCollection: NoteCollection = {
            id: uid(),
            name: DEFAULT_COLLECTION_NAME,
            notes: n.subNotes.map((sn) => ({
              id: sn.id,
              title: sn.title,
              content: sn.content,
              createdAt: sn.createdAt,
              updatedAt: sn.updatedAt,
            })),
            createdAt: Date.now(),
            updatedAt: Date.now(),
          };
          n.collections = [defaultCollection];
          delete n.subNotes;
          migratedCollections = true;
        }
        // Ensure Default collection exists for all notes
        if (!n.collections || n.collections.length === 0) {
          n.collections = [{
            id: uid(),
            name: DEFAULT_COLLECTION_NAME,
            notes: [],
            createdAt: Date.now(),
            updatedAt: Date.now(),
          }];
          migratedCollections = true;
        }
      }
      for (const n of this.notes) {
        if (n.locked || !n.body.trim()) continue;
        const content = looksLikeHtml(n.body) ? htmlToMarkdownWithImages(n.body, n.images ?? []).body : n.body;
        const existingNotes = (n.collections ?? []).flatMap((collection) => collection.notes);
        if (existingNotes.some((collectionNote) => collectionNote.title === n.title && collectionNote.content === content)) {
          n.body = "";
          migratedCollections = true;
          continue;
        }

        const targetCollection = n.collections?.find(
          (collection) => collection.name === DEFAULT_COLLECTION_NAME && collection.notes.length < MAX_NOTES_PER_COLLECTION,
        ) ?? n.collections?.find((collection) => collection.notes.length < MAX_NOTES_PER_COLLECTION);
        const collection = targetCollection ?? {
          id: uid(),
          name: "Main note",
          notes: [],
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        if (!targetCollection) n.collections = [...(n.collections ?? []), collection];
        const now = n.updatedAt || Date.now();
        collection.notes = [...collection.notes, {
          id: uid(),
          title: n.title || "Untitled",
          content,
          createdAt: n.createdAt || now,
          updatedAt: now,
        }];
        n.body = "";
        migratedCollections = true;
      }
      // migrate: move base64 images out of AsyncStorage onto disk (yield periodically)
      let migrated = migratedRevs || migratedColors || migratedCollections;
      let sinceYield = 0;
      for (const n of this.notes) {
        if (!n.images?.length) continue;
        const nextImgs: string[] = [];
        for (const uri of n.images) {
          if (typeof uri === "string" && uri.startsWith("data:image")) {
            try {
              const b64 = uri.split(",")[1] ?? "";
              const ext = uri.includes("png") ? "png" : uri.includes("webp") ? "webp" : uri.includes("gif") ? "gif" : "jpg";
              nextImgs.push(await saveImageToDisk(b64, ext));
              migrated = true;
            } catch { nextImgs.push(uri); }
          } else nextImgs.push(uri);
        }
        n.images = nextImgs;
        if (++sinceYield >= 10) { sinceYield = 0; await new Promise((r) => setTimeout(r, 0)); }
      }
      if (migrated) this.markDirty(NOTES_KEY);
      if (migratedRevs) this.markDirty(REVISIONS_KEY);
      if (migratedColors) this.markDirty(NOTES_KEY);
      if (foldersMigrated) this.markDirty(FOLDERS_KEY);
      if (prefsMigrated) this.markDirty(PREFS_KEY);
      if (notesMigrated) this.markDirty(NOTES_KEY);
      if (migrated || migratedRevs || migratedColors || foldersMigrated || prefsMigrated || notesMigrated || voiceMemosMigrated || expired.length) await this.flushPersist();
  }

  /** Debounced persist — coalesces rapid edits into one write per key. */
  private persist() {
    this.markDirty(NOTES_KEY); this.markDirty(FOLDERS_KEY); this.markDirty(PREFS_KEY);
    this.schedulePersist();
  }
  private persistVoiceMemos() {
    this.markDirty(VOICE_MEMOS_KEY);
    this.schedulePersist();
  }
  private detachVoiceMemosFromNotes(noteIds: ReadonlySet<string>) {
    if (!noteIds.size || !this.voiceMemos.some((memo) => memo.noteId && noteIds.has(memo.noteId))) return;
    this.voiceMemos = this.voiceMemos.map((memo) => {
      if (!memo.noteId || !noteIds.has(memo.noteId)) return memo;
      const detached = { ...memo };
      delete detached.noteId;
      return detached;
    });
    this.persistVoiceMemos();
  }
  private schedulePersist() {
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      void this.flushPersist().catch(() => { this.schedulePersist(); });
    }, 250);
  }
  /** Immediate durable write of dirty keys (also used before app backgrounding). */
  flushPersist(): Promise<void> {
    if (this.persistTimer) { clearTimeout(this.persistTimer); this.persistTimer = null; }
    const run = this.persistenceQueue.enqueue(async () => {
      const versions = new Map(this.dirty);
      if (!versions.size) return;
      const snapshot = this.serializeSnapshot();
      if (Platform.OS !== "web") {
        await this.getSQLite().writeSnapshot(snapshot);
      } else {
        const jobs: Promise<unknown>[] = [];
        for (const key of NOTE_STORE_KEYS) {
          if (versions.has(key) || (key === NOTES_BACKUP_KEY && versions.has(NOTES_KEY))) {
            jobs.push(AsyncStorage.setItem(key, snapshot[key]));
          }
        }
        await settleAll(jobs);
      }
      for (const [key, version] of versions) {
        if (this.dirty.get(key) === version) this.dirty.delete(key);
      }
      if (this.persistenceError) {
        this.persistenceError = null;
        this.emit();
      }
    }).catch((error) => {
      recordDiagnostic({ severity: "error", operation: "store.save", category: "storage", message: "storage.write_failed" });
      this.persistenceError = error instanceof Error ? error.message.slice(0, 300) : "Device storage write failed";
      this.emit();
      throw error;
    });
    return run;
  }
  /** Mark revisions dirty then persist (called by revision writers). */
  private persistRevisions() {
    this.markDirty(REVISIONS_KEY);
    this.schedulePersist();
  }

  setPrefs(patch: Partial<Preferences>) {
    const customThemes = patch.customThemes !== undefined
      ? normalizeCustomThemes(patch.customThemes)
      : this.prefs.customThemes;
    const themeId = normalizeThemeId(patch.themeId ?? this.prefs.themeId, customThemes);
    this.prefs = {
      ...this.prefs,
      ...patch,
      themeId,
      customThemes,
      ...(patch.smartCollections !== undefined ? { smartCollections: normalizeSmartCollections(patch.smartCollections) } : {}),
      ...(patch.customTemplates !== undefined ? { customTemplates: normalizeCustomTemplates(patch.customTemplates) } : {}),
      ...(patch.savedSearches !== undefined ? { savedSearches: normalizeSavedSearches(patch.savedSearches) } : {}),
    };
    this.persist(); this.emit();
  }

  async changePasscode(passcodeHash: string, pinSalt: string) {
    const previousHash = this.prefs.passcodeHash;
    const previousSalt = this.prefs.pinSalt;
    if (previousHash && previousHash !== passcodeHash) await rememberLegacyBackupKey(previousHash);
    this.notes = this.notes.map((n) => n.locked && n.pinHash && !n.pinSalt
      ? { ...n, pinSalt: previousSalt }
      : n);
    this.prefs = { ...this.prefs, passcodeHash, pinSalt };
    this.persist(); this.emit();
  }

  async resetAll() {
    await this.persistenceQueue.whenIdle();
    if (this.persistTimer) { clearTimeout(this.persistTimer); this.persistTimer = null; }
    for (const n of this.notes) { cancelReminder(n.id); void deleteNoteArtifacts(n); }
    for (const memo of this.voiceMemos) void deleteFileIfLocal(memo.path);
    this.notes = []; this.folders = []; this.prefs = defaultPrefs; this.revisionsMap = {}; this.voiceMemos = [];
    this.dirty.clear();
    if (Platform.OS !== "web") await this.getSQLite().clear();
    await settleAll(NOTE_STORE_KEYS.map((key) => AsyncStorage.removeItem(key)));
    this.emit();
  }

  // MARK: notes
  private views() {
    if (!this.viewCache) {
      this.viewCache = {
        active: this.notes.filter((n) => n.deletedAt === null && !n.archivedAt),
        archived: this.notes.filter((n) => n.deletedAt === null && !!n.archivedAt),
        trashed: this.notes.filter((n) => n.deletedAt !== null),
      };
    }
    return this.viewCache;
  }
  activeNotes() { return this.views().active; }
  archivedNotes() { return this.views().archived; }
  trashedNotes() { return this.views().trashed; }
  note(id: string) { return this.notes.find((n) => n.id === id); }

  /** Write an encrypted JSON backup into a chosen SAF or local directory. */
  async backupNow(dirUri?: string, manual = true, encrypt = true): Promise<string | null> {
    const dir = dirUri ?? this.prefs.backupDirUri;
    if (!dir) return null;
    try {
      const inner = JSON.stringify({
        app: "rama-notes", version: 2, exportedAt: new Date().toISOString(),
        notes: this.notes, folders: this.folders, revisions: this.revisionsMap,
        prefs: sanitizePrefs(this.prefs),
      });
      const payload = encrypt
        ? JSON.stringify({
            app: "rama-notes", version: BACKUP_FORMAT_VERSION, enc: 3, kdf: "device-key",
            cipher: BACKUP_CIPHER, ...encryptBackupValue(inner, await getDeviceBackupKey(), "json-backup"),
          })
        : inner;
      const checksum = CryptoJS.SHA256(payload).toString();
      const FileSystem = await import("expo-file-system/legacy");
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      const name = `rama-backup-${stamp}.json`;
      const writePair = async (base: (n: string) => Promise<string> | string) => {
        const fileUri = await base(name);
        await FileSystem.writeAsStringAsync(fileUri, payload);
        const manUri = await base(name + ".sha256");
        await FileSystem.writeAsStringAsync(manUri, checksum);
        return fileUri;
      };
      const uri = dir.startsWith("content://")
        ? await writePair(async (n) => (FileSystem as any).StorageAccessFramework.createFileAsync(dir, n, n.endsWith(".sha256") ? "text/plain" : "application/json"))
        : await (async () => {
          await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
          return writePair(async (n) => `${dir.replace(/\/$/, "")}/${n}`);
        })();
      const now = Date.now();
      this.prefs = { ...this.prefs, lastBackupAt: now, lastBackupError: undefined, ...(manual ? { lastManualBackupAt: now } : {}) };
      this.persist(); this.emit();
      return uri;
    } catch (e) {
      const detail = e instanceof Error ? e.message : String(e);
      recordDiagnostic({ severity: "error", operation: "backup.create", category: "backup", message: "backup.failed" });
      this.prefs = { ...this.prefs, lastBackupError: `Backup failed: ${detail.slice(0, 120)}` };
      this.persist(); this.emit();
      return null;
    }
  }

  revisionsFor(id: string): NoteRevision[] { return this.revisionsMap[id] ?? []; }
  archiveNote(id: string, on = true) {
    if (!this.note(id)) return;
    this.updateNote(id, { archivedAt: on ? Date.now() : null }, { touch: false });
  }
  renameTag(oldTag: string, newTag: string): number {
    const source = canonicalizeTag(oldTag);
    const target = canonicalizeTag(newTag);
    if (!source || !target || source === target) return 0;
    let changed = 0;
    this.notes = this.notes.map((note) => {
      const tags = renameTagTree(note.tags, source, target);
      if (tags.length === note.tags.length && tags.every((tag, index) => tag === note.tags[index])) return note;
      changed += 1;
      return { ...note, tags };
    });
    if (changed) { this.persist(); this.emit(); }
    return changed;
  }

  deleteTag(tag: string): number {
    const target = canonicalizeTag(tag);
    if (!target) return 0;
    let changed = 0;
    this.notes = this.notes.map((note) => {
      const tags = removeTagTree(note.tags, target);
      if (tags.length === note.tags.length && tags.every((value, index) => value === note.tags[index])) return note;
      changed += 1;
      return { ...note, tags };
    });
    if (changed) { this.persist(); this.emit(); }
    return changed;
  }
  moveNoteTo(id: string, toIndex: number) {
    const i = this.notes.findIndex((n) => n.id === id); if (i < 0) return;
    const copy = [...this.notes];
    const [m] = copy.splice(i, 1);
    copy.splice(Math.max(0, Math.min(toIndex, copy.length)), 0, m);
    this.notes = copy; this.persist(); this.emit();
  }
  pinRevision(id: string, ts: number) {
    const list = this.revisionsMap[id];
    if (!list) return;
    this.revisionsMap[id] = list.map((r) => (r.ts === ts ? { ...r, pinned: !r.pinned } : r));
    this.persistRevisions(); this.emit();
  }

  createNote(partial: Partial<Note> = {}): Note {
    const now = Date.now();
    const note: Note = {
      id: uid(), title: "", body: "", widgets: [], folder: partial.folder ?? this.prefs.defaultFolder,
      color: partial.color ?? "blue", images: [], files: [], remindAt: null, locked: false, pinHash: "", pinSalt: "", pinned: false, createdAt: now, updatedAt: now,
      deletedAt: null, archivedAt: null, ...partial, tags: normalizeTags(partial.tags ?? []),
    };
    // Ensure Default collection exists
    if (!note.collections || note.collections.length === 0) {
      note.collections = [{
        id: uid(),
        name: DEFAULT_COLLECTION_NAME,
        notes: [],
        createdAt: now,
        updatedAt: now,
      }];
    }
    this.notes.unshift(note);
    this.persist(); this.emit();
    return note;
  }

  createPencilNote(noteId: string, title: string, strokes: PencilStroke[]): PencilNote | null {
    const note = this.note(noteId);
    if (!note || note.deletedAt !== null || strokes.length === 0 ||
        (note.pencilNotes?.length ?? 0) >= BACKUP_LIMITS.MAX_PENCIL_NOTES_PER_NOTE ||
        !validPencilStrokes(strokes)) return null;
    const now = Date.now();
    const pencilNote: PencilNote = {
      id: uid(),
      title: title.trim().slice(0, 200) || "Untitled Pencil note",
      strokes: [...strokes],
      createdAt: now,
      updatedAt: now,
    };
    this.updateNote(noteId, { pencilNotes: [...(note.pencilNotes ?? []), pencilNote] });
    return pencilNote;
  }

  updatePencilNote(noteId: string, pencilNoteId: string, patch: Partial<Pick<PencilNote, "title" | "strokes">>): boolean {
    const note = this.note(noteId);
    if (!note || note.deletedAt !== null || !note.pencilNotes?.some((item) => item.id === pencilNoteId)) return false;
    if (patch.strokes && !validPencilStrokes(patch.strokes)) return false;
    const now = Date.now();
    const pencilNotes = note.pencilNotes.map((item) => item.id === pencilNoteId
      ? {
          ...item,
          ...(patch.title !== undefined ? { title: patch.title.trim().slice(0, 200) || item.title } : {}),
          ...(patch.strokes !== undefined ? { strokes: [...patch.strokes] } : {}),
          updatedAt: now,
        }
      : item);
    this.updateNote(noteId, { pencilNotes });
    return true;
  }

  deletePencilNote(noteId: string, pencilNoteId: string): boolean {
    const note = this.note(noteId);
    if (!note?.pencilNotes?.some((item) => item.id === pencilNoteId)) return false;
    this.updateNote(noteId, { pencilNotes: note.pencilNotes.filter((item) => item.id !== pencilNoteId) });
    return true;
  }

  addVoiceMemo(memo: Omit<VoiceMemo, "id">): VoiceMemo {
    if (memo.noteId && !this.notes.some((note) => note.id === memo.noteId)) {
      throw new Error("The selected note no longer exists.");
    }
    const saved: VoiceMemo = { ...memo, id: uid() };
    this.voiceMemos = [saved, ...this.voiceMemos];
    this.persistVoiceMemos();
    this.emit();
    return saved;
  }

  setVoiceMemoNote(id: string, noteId: string | null): boolean {
    if (!this.voiceMemos.some((memo) => memo.id === id)) return false;
    if (noteId && !this.notes.some((note) => note.id === noteId)) return false;
    this.voiceMemos = this.voiceMemos.map((memo) => {
      if (memo.id !== id) return memo;
      const updated = { ...memo };
      if (noteId) updated.noteId = noteId;
      else delete updated.noteId;
      return updated;
    });
    this.persistVoiceMemos();
    this.emit();
    return true;
  }

  renameVoiceMemo(id: string, title: string): boolean {
    const clean = title.trim().slice(0, 500);
    if (!clean || !this.voiceMemos.some((memo) => memo.id === id)) return false;
    this.voiceMemos = this.voiceMemos.map((memo) => memo.id === id ? { ...memo, title: clean } : memo);
    this.persistVoiceMemos();
    this.emit();
    return true;
  }

  deleteVoiceMemo(id: string): boolean {
    const memo = this.voiceMemos.find((item) => item.id === id);
    if (!memo) return false;
    this.voiceMemos = this.voiceMemos.filter((item) => item.id !== id);
    const retained = new Set([
      ...this.notes.flatMap(noteArtifactPaths),
      ...this.voiceMemos.map((item) => item.path),
    ]);
    if (!retained.has(memo.path)) void deleteFileIfLocal(memo.path);
    this.persistVoiceMemos();
    this.emit();
    return true;
  }

  /**
   * touch=true bumps updatedAt (user-visible edits: blur, explicit save).
   * touch=false keeps updatedAt stable during autosave bursts.
   */
  updateNote(id: string, patch: Partial<Note>, opts: { touch?: boolean } = {}) {
    const i = this.notes.findIndex((n) => n.id === id);
    if (i < 0) return;
    const prev = this.notes[i];
    const safePatch = { ...patch };
    delete safePatch.id;
    delete safePatch.createdAt;
    const contentChanged = (safePatch.title !== undefined && safePatch.title !== prev.title) ||
                           (safePatch.body !== undefined && safePatch.body !== prev.body) ||
                           (safePatch.widgets !== undefined && JSON.stringify(safePatch.widgets) !== JSON.stringify(prev.widgets));
    if (contentChanged) {
      const list = this.revisionsMap[id] ?? [];
      const latest = list[0];
      const dupOfLatest = latest && latest.title === prev.title && latest.body === prev.body &&
        JSON.stringify(latest.widgets ?? []) === JSON.stringify(prev.widgets ?? []);
      // Skip snapshots identical to the newest revision (autosave bursts).
      if (!dupOfLatest) {
        const entry: NoteRevision = { ts: Date.now(), title: prev.title, body: prev.body, widgets: prev.widgets };
        const merged = [entry, ...list].sort((a, b) => b.ts - a.ts);
        const pinned = merged.filter((r) => r.pinned);
        const rest = merged.filter((r) => !r.pinned);
        // pinned revisions never age out of the cap
        this.revisionsMap[id] = [...pinned, ...rest.slice(0, Math.max(0, 10 - pinned.length))];
        this.persistRevisions();
      }
    }
    const normalizedPatch = safePatch.tags === undefined ? safePatch : { ...safePatch, tags: normalizeTags(safePatch.tags) };
    this.notes[i] = { ...prev, ...normalizedPatch, updatedAt: opts.touch === false ? prev.updatedAt : Date.now() };
    const n = this.notes[i];
    if (this.touchesReminderSettings(safePatch)) this.reconcileReminder(n);
    this.persist(); this.emit();
  }

  /** Sub-note CRUD operations */
  addSubNote(parentId: string, title: string, content: string = ""): string {
    const parent = this.note(parentId);
    if (!parent) return "";
    const newSubNote = {
      id: uid(),
      title,
      content,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    const subNotes = parent.subNotes ?? [];
    this.updateNote(parentId, { subNotes: [...subNotes, newSubNote] }, { touch: true });
    return newSubNote.id;
  }

  updateSubNote(parentId: string, subNoteId: string, patch: Partial<{ title: string; content: string }>) {
    const parent = this.note(parentId);
    if (!parent || !parent.subNotes) return;
    const subNotes = parent.subNotes.map((sn) => {
      if (sn.id === subNoteId) {
        return { ...sn, ...patch, updatedAt: Date.now() };
      }
      return sn;
    });
    this.updateNote(parentId, { subNotes }, { touch: true });
  }

  deleteSubNote(parentId: string, subNoteId: string) {
    const parent = this.note(parentId);
    if (!parent || !parent.subNotes) return;
    const subNotes = parent.subNotes.filter((sn) => sn.id !== subNoteId);
    this.updateNote(parentId, { subNotes }, { touch: true });
  }

  getSubNotes(parentId: string) {
    const parent = this.note(parentId);
    return parent?.subNotes ?? [];
  }

  /** Collection CRUD operations */
  addCollection(parentId: string, name: string): string {
    const parent = this.note(parentId);
    if (!parent) return "";
    const newCollection: NoteCollection = {
      id: uid(),
      name: name.trim(),
      notes: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    const collections = parent.collections ?? [];
    this.updateNote(parentId, { collections: [...collections, newCollection] }, { touch: true });
    return newCollection.id;
  }

  ensureDefaultCollection(parentId: string): string {
    const parent = this.note(parentId);
    if (!parent) return "";
    const collections = parent.collections ?? [];
    const defaultCollection = collections.find((c) => c.name === DEFAULT_COLLECTION_NAME);
    if (defaultCollection) return defaultCollection.id;

    const newDefaultCollection: NoteCollection = {
      id: uid(),
      name: DEFAULT_COLLECTION_NAME,
      notes: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    this.updateNote(parentId, { collections: [...collections, newDefaultCollection] }, { touch: true });
    return newDefaultCollection.id;
  }

  renameCollection(parentId: string, collectionId: string, name: string) {
    const parent = this.note(parentId);
    if (!parent || !parent.collections) return;
    const collections = parent.collections.map((c) => {
      if (c.id === collectionId) {
        return { ...c, name: name.trim(), updatedAt: Date.now() };
      }
      return c;
    });
    this.updateNote(parentId, { collections }, { touch: true });
  }

  deleteCollection(parentId: string, collectionId: string) {
    const parent = this.note(parentId);
    if (!parent || !parent.collections) return;
    const collection = parent.collections.find((c) => c.id === collectionId);
    if (collection?.name === DEFAULT_COLLECTION_NAME) return; // Cannot delete Default collection
    const collections = parent.collections.filter((c) => c.id !== collectionId);
    this.updateNote(parentId, { collections }, { touch: true });
  }

  addNoteToCollection(parentId: string, collectionId: string, title: string, content: string = ""): string {
    const parent = this.note(parentId);
    if (!parent || !parent.collections) return "";
    const collection = parent.collections.find((c) => c.id === collectionId);
    if (!collection) return "";
    if (collection.notes.length >= MAX_NOTES_PER_COLLECTION) return "";

    const newNote: CollectionNote = {
      id: uid(),
      title: title.trim(),
      content: content.trim(),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    const collections = parent.collections.map((c) => {
      if (c.id === collectionId) {
        return { ...c, notes: [...c.notes, newNote], updatedAt: Date.now() };
      }
      return c;
    });
    this.updateNote(parentId, { collections }, { touch: true });
    return newNote.id;
  }

  updateCollectionNote(parentId: string, collectionId: string, noteId: string, patch: Partial<{ title: string; content: string }>) {
    const parent = this.note(parentId);
    if (!parent || !parent.collections) return;
    const collections = parent.collections.map((c) => {
      if (c.id === collectionId) {
        const notes = c.notes.map((n) => {
          if (n.id === noteId) {
            const changed = (patch.title !== undefined && patch.title !== n.title)
              || (patch.content !== undefined && patch.content !== n.content);
            const revisions = changed
              ? [...(n.revisions ?? []), { ts: n.updatedAt, title: n.title, content: n.content }].slice(-10)
              : n.revisions;
            return { ...n, ...patch, ...(changed ? { revisions } : {}), updatedAt: Date.now() };
          }
          return n;
        });
        return { ...c, notes, updatedAt: Date.now() };
      }
      return c;
    });
    this.updateNote(parentId, { collections }, { touch: true });
  }

  deleteCollectionNote(parentId: string, collectionId: string, noteId: string) {
    const parent = this.note(parentId);
    if (!parent || !parent.collections) return;
    const collections = parent.collections.map((c) => {
      if (c.id === collectionId) {
        const notes = c.notes.filter((n) => n.id !== noteId);
        return { ...c, notes, updatedAt: Date.now() };
      }
      return c;
    });
    this.updateNote(parentId, { collections }, { touch: true });
  }

  getCollections(parentId: string): NoteCollection[] {
    const parent = this.note(parentId);
    return parent?.collections ?? [];
  }

  getCollection(parentId: string, collectionId: string): NoteCollection | undefined {
    const parent = this.note(parentId);
    return parent?.collections?.find((c) => c.id === collectionId);
  }

  bulkUpdateNotes(ids: readonly string[], patch: Partial<Note>, opts: { touch?: boolean } = {}): number {
    const selected = new Set(ids);
    if (!selected.size) return 0;
    const now = Date.now();
    const safePatch = { ...patch };
    delete safePatch.id;
    delete safePatch.createdAt;
    const normalizedPatch = safePatch.tags === undefined ? safePatch : { ...safePatch, tags: normalizeTags(safePatch.tags) };
    let changed = 0;
    let revisionsChanged = false;
    this.notes = this.notes.map((note) => {
      if (!selected.has(note.id)) return note;
      const contentChanged = (normalizedPatch.title !== undefined && normalizedPatch.title !== note.title) ||
        (normalizedPatch.body !== undefined && normalizedPatch.body !== note.body) ||
        (normalizedPatch.widgets !== undefined && JSON.stringify(normalizedPatch.widgets) !== JSON.stringify(note.widgets));
      if (contentChanged) {
        const list = this.revisionsMap[note.id] ?? [];
        const latest = list[0];
        if (!latest || latest.title !== note.title || latest.body !== note.body ||
            JSON.stringify(latest.widgets ?? []) !== JSON.stringify(note.widgets ?? [])) {
          const merged = [{ ts: now, title: note.title, body: note.body, widgets: note.widgets }, ...list].sort((a, b) => b.ts - a.ts);
          const pinned = merged.filter((revision) => revision.pinned);
          this.revisionsMap[note.id] = [...pinned, ...merged.filter((revision) => !revision.pinned).slice(0, Math.max(0, 10 - pinned.length))];
          revisionsChanged = true;
        }
      }
      const next = { ...note, ...normalizedPatch, updatedAt: opts.touch === false ? note.updatedAt : now };
      if (this.touchesReminderSettings(safePatch)) this.reconcileReminder(next);
      changed++;
      return next;
    });
    if (!changed) return 0;
    if (revisionsChanged) this.markDirty(REVISIONS_KEY);
    this.persist();
    this.emit();
    return changed;
  }

  bulkAddTag(ids: readonly string[], tag: string): number {
    const clean = canonicalizeTag(tag);
    const selected = new Set(ids);
    if (!clean || !selected.size) return 0;
    let changed = 0;
    this.notes = this.notes.map((note) => {
      if (!selected.has(note.id) || note.tags.includes(clean)) return note;
      changed++;
      return { ...note, tags: normalizeTags([...note.tags, clean]), updatedAt: Date.now() };
    });
    if (changed) { this.persist(); this.emit(); }
    return changed;
  }

  bulkRemoveTag(ids: readonly string[], tag: string): number {
    const selected = new Set(ids);
    if (!selected.size) return 0;
    let changed = 0;
    this.notes = this.notes.map((note) => {
      if (!selected.has(note.id) || !note.tags.includes(tag)) return note;
      changed++;
      return { ...note, tags: note.tags.filter((value) => value !== tag), updatedAt: Date.now() };
    });
    if (changed) { this.persist(); this.emit(); }
    return changed;
  }

  trashNote(id: string) {
    if (!this.note(id)) return;
    this.updateNote(id, { deletedAt: Date.now() });
  }
  restoreNote(id: string) {
    this.updateNote(id, { deletedAt: null });
  }
  deleteNoteForever(id: string) {
    const n = this.note(id);
    const retained = new Set(this.notes.filter((x) => x.id !== id).flatMap(noteArtifactPaths));
    if (n) void deleteNoteArtifacts(n, retained);
    void cancelReminder(id).catch(() => {});
    this.detachVoiceMemosFromNotes(new Set([id]));
    delete this.revisionsMap[id];
    this.persistRevisions();
    this.notes = this.notes.filter((x) => x.id !== id);
    this.persist(); this.emit();
  }
  emptyTrash() {
    const expired = this.notes.filter((n) => n.deletedAt !== null);
    const retained = new Set(this.notes.filter((n) => n.deletedAt === null).flatMap(noteArtifactPaths));
    this.detachVoiceMemosFromNotes(new Set(expired.map((note) => note.id)));
    expired.forEach((n) => {
      void cancelReminder(n.id).catch(() => {});
      void deleteNoteArtifacts(n, retained);
      delete this.revisionsMap[n.id];
    });
    this.notes = this.notes.filter((n) => n.deletedAt === null);
    this.persistRevisions();
    this.persist(); this.emit();
  }

  /** Swap a note one position earlier/later in manual (array) order. */
  moveNote(id: string, dir: -1 | 1) {
    const i = this.notes.findIndex((n) => n.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= this.notes.length) return;
    const copy = [...this.notes];
    [copy[i], copy[j]] = [copy[j], copy[i]];
    this.notes = copy;
    this.persist(); this.emit();
  }

  // MARK: folders
  /** Recursive folder tree for the drawer. */
  folderTree(): FolderTreeNode[] {
    return buildFolderTree(this.folders);
  }
  /** All descendant folder names of `name` (inclusive). Cached per emit. */
  folderFamily(name: string): Set<string> {
    const hit = this.familyCache.get(name);
    if (hit) return hit;
    const out = new Set<string>([name]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const f of this.folders) {
        if (f.parent && out.has(f.parent) && !out.has(f.name)) { out.add(f.name); grew = true; }
      }
    }
    this.familyCache.set(name, out);
    return out;
  }
  folderNames(): string[] {
    return [...new Set(this.folders.map((f) => f.name))].sort();
  }
  /** Folder names are global identities because notes and parent links store names. */
  addFolder(name: string, parent: string | null = null): boolean {
    if (validateFolderName(name, this.folders, parent)) return false;
    this.folders.push({ name: normalizeFolderName(name), parent, createdAt: Date.now(), color: "", icon: "" });
    this.persist(); this.emit();
    return true;
  }
  setFolderColor(name: string, color: string) {
    this.folders = this.folders.map((f) => f.name === name ? { ...f, color } : f);
    this.persist(); this.emit();
  }
  setFolderIcon(name: string, icon: string) {
    this.folders = this.folders.map((f) => f.name === name ? { ...f, icon } : f);
    this.persist(); this.emit();
  }
  moveFolder(name: string, parent: string | null): boolean {
    const folder = this.folders.find((item) => item.name === name);
    if (!folder || validateFolderMove(name, parent, this.folders)) return false;
    if (folder.parent === parent) return true;
    this.folders = this.folders.map((item) => item.name === name ? { ...item, parent } : item);
    this.persist(); this.emit();
    return true;
  }
  /** Rename a folder; cascades to child folders and notes. Returns false on name collision. */
  renameFolder(old: string, next: string): boolean {
    const targets = this.folders.filter((folder) => folder.name === old);
    if (!targets.length || validateFolderName(next, this.folders, targets[0].parent, old)) return false;
    const clean = normalizeFolderName(next);
    if (clean === old) return true;
    this.folders = this.folders.map((folder) =>
      folder.name === old ? { ...folder, name: clean }
      : folder.parent === old ? { ...folder, parent: clean }
      : folder
    );
    this.notes = this.notes.map((note) => note.folder === old ? { ...note, folder: clean } : note);
    this.persist(); this.emit();
    return true;
  }
  /** Delete folder(s) with this name; children are reparented to the deleted folder's parent. */
  deleteFolder(name: string) {
    const doomed = this.folders.filter((f) => f.name === name);
    if (!doomed.length) return;
    const newParent = doomed[0].parent && this.folders.some((p) => p.name === doomed[0].parent && p.name !== name)
      ? doomed[0].parent : null;
    this.folders = this.folders
      .filter((f) => f.name !== name)
      .map((f) => f.parent === name ? { ...f, parent: newParent } : f);
    this.notes = this.notes.map((n) => n.folder === name ? { ...n, folder: "" } : n);
    this.persist(); this.emit();
  }

  // MARK: query
  query(filter: { folder?: string | null; search?: string; trashed?: boolean; archived?: boolean; tag?: string } = {}): Note[] {
    let list = filter.trashed ? this.trashedNotes() : filter.archived ? this.archivedNotes() : this.activeNotes();
    const parsedSearch = parseAdvancedSearch(filter.search ?? "");
    let folderFilter = filter.folder ?? null;
    let tagFilter = filter.tag;
    if (parsedSearch.folderProvided) folderFilter = parsedSearch.folder ?? "";
    if (parsedSearch.tag !== undefined) tagFilter = parsedSearch.tag;
    let q = parsedSearch.query;
    list = filterSearchCandidates(list, parsedSearch);
    if (folderFilter !== null && folderFilter !== undefined) {
      const family = this.folderFamily(folderFilter);
      list = list.filter((n) => family.has(n.folder));
    }
    if (tagFilter) list = list.filter((n) => n.tags.some((tg) => tg === tagFilter || tg.startsWith(tagFilter + "/")));
    if (parsedSearch.hasImage !== undefined) list = list.filter((note) => noteHasMedia(note, "image") === parsedSearch.hasImage);
    if (parsedSearch.hasFile !== undefined) list = list.filter((note) => noteHasMedia(note, "file") === parsedSearch.hasFile);
    if (parsedSearch.hasAudio !== undefined) list = list.filter((note) => noteHasMedia(note, "audio") === parsedSearch.hasAudio);
    if (parsedSearch.hasVideo !== undefined) list = list.filter((note) => noteHasMedia(note, "video") === parsedSearch.hasVideo);
    if (parsedSearch.hasAttachment !== undefined) list = list.filter((note) => noteHasMedia(note, "attachment") === parsedSearch.hasAttachment);
    if (parsedSearch.isLocked !== undefined) list = list.filter((n) => n.locked === parsedSearch.isLocked);
    if (parsedSearch.isPinned !== undefined) list = list.filter((n) => n.pinned === parsedSearch.isPinned);
    if (parsedSearch.beforeTs !== undefined) list = list.filter((n) => n.updatedAt < parsedSearch.beforeTs!);
    if (parsedSearch.afterTs !== undefined) list = list.filter((n) => n.updatedAt > parsedSearch.afterTs!);
    const { sortBy, sortAsc, pinnedFirst } = this.prefs;
    if (q && !filter.trashed) {
      return searchNotes(list, q, {
        includeArchived: !!filter.archived,
        sortBy: "relevance",
        pinnedFirst,
      }).map((result) => result.note).filter((note) => matchesQuotedPhrases(note, parsedSearch.quotedPhrases));
    }
    if (q) {
      const plainQuery = q.toLocaleLowerCase();
      list = list.filter((n) => !n.incognito && (n.locked
        ? n.title.toLocaleLowerCase().includes(plainQuery)
        : n.title.toLocaleLowerCase().includes(plainQuery) || n.body.toLocaleLowerCase().includes(plainQuery)
          || n.tags.some((t) => t.toLocaleLowerCase().includes(plainQuery))
          || n.folder.toLocaleLowerCase().includes(plainQuery)));
    }
    list = list.filter((note) => matchesQuotedPhrases(note, parsedSearch.quotedPhrases));
    if (sortBy === "manual") {
      const rank = new Map(this.notes.map((n, i) => [n.id, i]));
      return [...list].sort((a, b) => {
        if (pinnedFirst && a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0);
      });
    }
    const val = (n: Note): string | number => {
      switch (sortBy as SortOption) {
        case "created": return n.createdAt;
        case "title": return n.title.toLowerCase();
        case "folder": return n.folder.toLowerCase();
        default: return n.updatedAt;
      }
    };
    list = [...list].sort((a, b) => {
      if (pinnedFirst && a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      const va = val(a), vb = val(b);
      const cmp = typeof va === "number" ? va - (vb as number) : String(va).localeCompare(String(vb));
      return sortAsc ? cmp : -cmp;
    });
    return list;
  }

  async exportJSON(passphrase?: string): Promise<string> {
    const exportedAt = new Date().toISOString();
    const normalized = await parseBackupPayload(JSON.stringify({
      version: 2, exportedAt,
      notes: this.notes, folders: this.folders, prefs: sanitizePrefs(this.prefs), revisions: this.revisionsMap, voiceMemos: this.voiceMemos,
    }));
    const secret = passphrase?.trim();
    const hasLocks = normalized.notes.some((note) => note.locked || !!note.pinHash);
    if (hasLocks && !secret) {
      throw new BackupError("needs-passphrase", "Locked notes require an export passphrase; their PINs are not exported");
    }
    normalized.notes = normalized.notes.map((note) => ({ ...note, locked: false, pinHash: "", pinSalt: undefined }));
    const inner = JSON.stringify(normalized, null, 2);
    if (!secret) return inner;
    const salt = CryptoJS.lib.WordArray.random(8).toString();
    const key = await deriveBackupKey(secret, salt);
    return JSON.stringify({
      version: BACKUP_FORMAT_VERSION, exportedAt, enc: 3, kdf: "passphrase", cipher: BACKUP_CIPHER,
      salt, iter: 100000, ...encryptBackupValue(inner, key, "json-backup"),
    }, null, 2);
  }

  async decryptBackup(text: string, passphrase?: string): Promise<string> {
    let obj: any;
    try { obj = JSON.parse(text); }
    catch { return text; }
    if (!obj?.enc || !obj.data) return text;
    if (obj.enc === 3) {
      if (obj.kdf === "device-key") {
        const key = await getDeviceBackupKey();
        try { return decryptBackupValue(obj, key, "json-backup", "text") as string; }
        catch { throw new BackupError("wrong-passphrase", "This device backup cannot be decrypted"); }
      }
      if (obj.kdf === "passphrase") {
        const secret = passphrase?.trim();
        if (!secret) throw new BackupError("needs-passphrase", "This backup is encrypted — enter its passphrase");
        try {
          if (typeof obj.salt !== "string" || !/^[0-9a-f]{16}$/.test(obj.salt)) throw new Error("invalid salt");
          const key = await deriveBackupKey(secret, obj.salt, obj.iter ?? 100000);
          return decryptBackupValue(obj, key, "json-backup", "text") as string;
        } catch {
          throw new BackupError("wrong-passphrase", "Wrong backup passphrase or corrupted encrypted backup");
        }
      }
      throw new BackupError("unsupported-version", "Unsupported backup encryption format");
    }
    const candidates = [this.prefs.passcodeHash, ...await legacyBackupKeys()].filter((key, index, all) => !!key && all.indexOf(key) === index);
    for (const candidate of candidates) {
      try {
        const key = obj.enc === 2 && obj.kdf === "pbkdf2"
          ? CryptoJS.PBKDF2(candidate, obj.salt, { keySize: 8, iterations: obj.iter ?? 100000, hasher: CryptoJS.algo.SHA256 })
          : candidate;
        const options = obj.enc === 2 && obj.kdf === "pbkdf2" ? { iv: CryptoJS.enc.Hex.parse(obj.iv) } : undefined;
        const inner = options ? CryptoJS.AES.decrypt(obj.data, key, options).toString(CryptoJS.enc.Utf8) : CryptoJS.AES.decrypt(obj.data, key).toString(CryptoJS.enc.Utf8);
        JSON.parse(inner);
        return inner;
      } catch { /* try the next retained credential */ }
    }
    throw new BackupError("wrong-passphrase", "This legacy backup cannot be decrypted on this device");
  }

  async releaseArtifacts(paths: Iterable<string>): Promise<void> {
    const referenced = new Set(this.notes.flatMap(noteArtifactPaths));
    for (const path of new Set(paths)) {
      if (!referenced.has(path)) await deleteFileIfLocal(path);
    }
  }

  /** Orphan scan: files on disk not referenced by any note. */
  async scanOrphans(): Promise<string[]> {
    const FileSystem = await import("expo-file-system/legacy");
    const referenced = new Set<string>();
    for (const n of this.notes) {
      if (n.filePath) referenced.add(n.filePath);
      (n.images ?? []).forEach((u) => referenced.add(u));
      (n.files ?? []).forEach((f) => referenced.add(f.path));
    }
    this.voiceMemos.forEach((memo) => referenced.add(memo.path));
    const orphans: string[] = [];
    for (const sub of ["images", "files", "attachments", "dup"]) {
      const dir = `${FileSystem.documentDirectory}${sub}/`;
      try {
        for (const f of await FileSystem.readDirectoryAsync(dir)) {
          const p = `${dir}${f}`;
          if (!referenced.has(p)) orphans.push(p);
        }
      } catch { /* dir missing */ }
    }
    return orphans;
  }
  async cleanOrphans(): Promise<number> {
    const orphans = await this.scanOrphans();
    const FileSystem = await import("expo-file-system/legacy");
    for (const p of orphans) await FileSystem.deleteAsync(p, { idempotent: true }).catch(() => {});
    return orphans.length;
  }

  /** Deep-copy the full persisted state (used for pre-restore rollback snapshots). */
  snapshotState() {
    return JSON.parse(JSON.stringify({
      notes: this.notes, folders: this.folders, prefs: this.prefs, revisions: this.revisionsMap, voiceMemos: this.voiceMemos,
    })) as { notes: Note[]; folders: Folder[]; prefs: Preferences; revisions: Record<string, NoteRevision[]>; voiceMemos: VoiceMemo[] };
  }

  /** Restore a snapshotState() capture (rollback path). */
  async restoreState(snap: ReturnType<NoteStore["snapshotState"]>) {
    const previousNotes = this.notes;
    this.notes = snap.notes;
    this.folders = snap.folders;
    this.prefs = snap.prefs;
    this.revisionsMap = snap.revisions;
    this.voiceMemos = snap.voiceMemos ?? [];
    this.markDirty(NOTES_KEY); this.markDirty(FOLDERS_KEY); this.markDirty(PREFS_KEY); this.markDirty(REVISIONS_KEY); this.markDirty(VOICE_MEMOS_KEY);
    await this.flushPersist();

    // Reminder changes are external side effects; reconcile only after storage commits.
    await Promise.allSettled(previousNotes.map((note) => cancelReminder(note.id)));
    const now = Date.now();
    for (const note of this.notes) {
      if (!note.deletedAt && note.remindAt && note.remindAt > now) {
        void scheduleReminder(note).catch(() => {});
      }
    }
    this.emit();
  }

  /** Apply a planned backup restore (merge or replace). Returns number of notes added. */
  async applyBackup(plan: { notes: Note[]; folders: Folder[]; revisions: Record<string, NoteRevision[]>; voiceMemos: VoiceMemo[]; added: number }, mode: "merge" | "replace", prefs?: Partial<Preferences>, expectedRevision?: number): Promise<number> {
    if (expectedRevision !== undefined && this.rev !== expectedRevision) {
      throw new BackupError("restore-conflict", "Your notes changed while the restore was being prepared. No changes were applied; start the restore again.");
    }
    const previousNotes = this.notes;
    const previousVoiceMemos = this.voiceMemos;
    if (prefs) this.prefs = { ...this.prefs, ...prefs };
    const before = new Set(this.notes.map((n) => n.id));
    this.notes = plan.notes;
    this.folders = plan.folders;
    this.revisionsMap = plan.revisions;
    this.voiceMemos = plan.voiceMemos;
    const touched = mode === "replace" ? this.notes : this.notes.filter((n) => !before.has(n.id));
    this.markDirty(NOTES_KEY); this.markDirty(FOLDERS_KEY); this.markDirty(REVISIONS_KEY); this.markDirty(VOICE_MEMOS_KEY);
    if (prefs) this.markDirty(PREFS_KEY);
    await this.flushPersist();

    // Keep reminder state aligned with the durable library, never with a failed write.
    if (mode === "replace") await Promise.allSettled(previousNotes.map((note) => cancelReminder(note.id)));
    const now = Date.now();
    for (const note of touched) {
      if (!note.deletedAt && note.remindAt && note.remindAt > now) {
        void scheduleReminder(note).catch(() => {});
      }
    }
    if (mode === "replace") {
      const retained = new Set([...this.voiceMemos.map((memo) => memo.path), ...this.notes.flatMap(noteArtifactPaths)]);
      for (const memo of previousVoiceMemos) {
        if (!retained.has(memo.path)) void deleteFileIfLocal(memo.path);
      }
    }
    this.emit();
    return plan.added;
  }

  async importJSON(json: string, passphrase?: string): Promise<number> {
    const text = await this.decryptBackup(json, passphrase);
    let data: any;
    try { data = JSON.parse(text); } catch { throw new BackupError("invalid-file", "Invalid JSON file"); }
    if (!data || typeof data !== "object") throw new BackupError("invalid-file", "Invalid backup format");
    const version = typeof data.version === "number" ? data.version : 1;
    if (version > BACKUP_FORMAT_VERSION) throw new BackupError("unsupported-version", "Backup was made by a newer version of the app");
    if (version > 2) throw new BackupError("unsupported-version", "Unsupported backup payload version");
    if (typeof data.exportedAt === "number") data.exportedAt = new Date(data.exportedAt).toISOString();
    if (typeof data.exportedAt !== "string") data.exportedAt = new Date().toISOString();
    if (Array.isArray(data.notes) && (!data.revisions || typeof data.revisions !== "object")) {
      data.revisions = {};
      for (const raw of data.notes) {
        if (raw && typeof raw.id === "string" && Array.isArray(raw.revisions)) data.revisions[raw.id] = raw.revisions;
      }
    }

    const payload: BackupPayload = await parseBackupPayload(JSON.stringify(data));
    payload.notes = payload.notes.map((note) => ({ ...note, locked: false, pinHash: "", pinSalt: undefined }));

    // Share the same id/folder merge rules as the ZIP restore path, but stage every
    // mutation and attachment before exposing the new state to the running app.
    const baseRevision = this.rev;
    const plan = planRestore(
      { notes: this.notes, folders: this.folders, revisions: this.revisionsMap, voiceMemos: this.voiceMemos },
      payload,
      "merge",
    );
    // Legacy JSON imports historically retained orphaned revision sets when absent
    // locally. Preserve that compatibility while still validating the full payload.
    for (const [id, revisions] of Object.entries(payload.revisions)) {
      if (revisions.length && !plan.revisions[id]) plan.revisions[id] = revisions;
    }

    // The current notes are copied too, so data-URI conversion cannot mutate store state.
    plan.notes = plan.notes.map((note) => ({
      ...note,
      images: [...(note.images ?? [])],
      files: (note.files ?? []).map((file) => ({ ...file })),
    }));
    const imported = plan.notes.slice(this.notes.length);
    const createdAssets: string[] = [];
    const snapshot = this.snapshotState();
    let stateChanged = false;

    try {
      for (const note of imported) {
        if (note.images.length) {
          const nextImages: string[] = [];
          for (const uri of note.images) {
            if (uri.startsWith("data:image")) {
              const comma = uri.indexOf(",");
              if (comma < 0) {
                nextImages.push(uri);
                continue;
              }
              const base64 = uri.slice(comma + 1);
              const ext = uri.includes("png") ? "png" : uri.includes("webp") ? "webp" : uri.includes("gif") ? "gif" : "jpg";
              try {
                const path = await saveImageToDisk(base64, ext);
                createdAssets.push(path);
                nextImages.push(path);
              } catch {
                // Retain the original data URI rather than discard the user's image.
                nextImages.push(uri);
              }
            } else {
              nextImages.push(uri);
            }
          }
          note.images = nextImages;
        }
      }

      if (this.rev !== baseRevision) {
        throw new BackupError("restore-conflict", "Your notes changed while the JSON import was being prepared. No changes were applied; start the import again.");
      }
      stateChanged = true;
      this.notes = plan.notes;
      this.folders = plan.folders;
      this.revisionsMap = plan.revisions;
      this.voiceMemos = plan.voiceMemos;
      this.prefs = { ...this.prefs, lastManualRestoreAt: Date.now(), lastBackupError: undefined };
      this.markDirty(NOTES_KEY);
      this.markDirty(FOLDERS_KEY);
      this.markDirty(PREFS_KEY);
      this.markDirty(REVISIONS_KEY);
      this.markDirty(VOICE_MEMOS_KEY);
      await this.flushPersist();
      this.emit();

      // Reminder scheduling is a recoverable side effect: it must not turn an
      // already-persisted import into a reported failure or trigger data rollback.
      for (const note of imported) {
        if (!note.deletedAt && note.remindAt && note.remindAt > Date.now()) {
          void scheduleReminder(note).catch(() => {});
        }
      }
      return plan.added;
    } catch (error) {
      let rollbackError: unknown = null;
      if (stateChanged) {
        try {
          await this.restoreState(snapshot);
        } catch (failure) {
          rollbackError = failure;
        }
      }
      await this.releaseArtifacts(createdAssets);
      if (rollbackError) {
        const detail = rollbackError instanceof Error ? rollbackError.message : "unknown storage error";
        throw new BackupError("rollback-failed", `JSON import failed and rollback could not be confirmed: ${detail}`);
      }
      throw error;
    }
  }
}

export const store = new NoteStore();
