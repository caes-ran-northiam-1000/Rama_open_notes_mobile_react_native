import AsyncStorage from "@react-native-async-storage/async-storage";
import { saveImageToDisk, deleteNoteArtifacts } from "./fileNotes";
import { scheduleReminder, cancelReminder } from "./notifications";
import { Note, Folder, NoteRevision, Preferences, SortOption } from "./types";
import { uid } from "./id";
import CryptoJS from "crypto-js";
import { encryptField, decryptField, newPinSalt } from "./cryptoNotes";

const NOTES_KEY = "@rama/notes/v1";
const NOTES_BACKUP_KEY = "@rama/notes/backup";
const FOLDERS_KEY = "@rama/folders/v1";
const PREFS_KEY = "@rama/prefs/v1";
const REVISIONS_KEY = "@rama/revisions/v1";
const BACKUP_FORMAT_VERSION = 2;

const defaultPrefs: Preferences = {
  themeId: "daylight", filterId: "none", sortBy: "updated",
  sortAsc: false, pinnedFirst: true, viewMode: "grid", textScale: 1.0, passcodeHash: "", defaultFolder: "", haptics: true, lastExportAt: 0, customTemplates: [], customThemes: [], translucency: 0, wordGoal: 0, fontFamily: "",
  autoCorrect: true, shareToJournal: false, journalPrompt: false,
  pinSalt: "", appLockTimeout: 0, dailyNoteAuto: false, streakFreeze: false, autoBackup: false, backupDirUri: "", lastBackupAt: 0,
  lastManualBackupAt: 0, lastManualRestoreAt: 0,
};

function parseJSON<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try { return JSON.parse(raw) as T; } catch { return fallback; }
}

export class NoteStore {
  notes: Note[] = [];
  folders: Folder[] = [];
  prefs: Preferences = defaultPrefs;
  /** noteId → revision snapshots (stored separately from the notes blob) */
  revisionsMap: Record<string, NoteRevision[]> = {};
  /** bumped on every emit — use as a useMemo dep instead of store.notes identity */
  rev = 0;
  private listeners = new Set<() => void>();
  private dirty = new Set<string>();
  private persistTimer: ReturnType<typeof setTimeout> | null = null;

  subscribe(fn: () => void) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  private emit() { this.rev++; this.listeners.forEach((f) => f()); }

  async load() {
    try {
      const [nRaw, fRaw, pRaw, rRaw] = await Promise.all([
        AsyncStorage.getItem(NOTES_KEY),
        AsyncStorage.getItem(FOLDERS_KEY),
        AsyncStorage.getItem(PREFS_KEY),
        AsyncStorage.getItem(REVISIONS_KEY),
      ]);
      // notes: fall back to last-good backup if the primary blob is corrupt
      let notesParsed: Note[] | null = null;
      try { notesParsed = nRaw ? JSON.parse(nRaw) : null; } catch { notesParsed = null; }
      if (!Array.isArray(notesParsed)) {
        const backup = parseJSON<Note[] | null>(await AsyncStorage.getItem(NOTES_BACKUP_KEY), null);
        if (Array.isArray(backup)) notesParsed = backup;
      }
      if (Array.isArray(notesParsed)) this.notes = notesParsed;
      const folders = parseJSON<Folder[] | null>(fRaw, null);
      if (Array.isArray(folders)) this.folders = folders.map((f) => ({ ...f, icon: f.icon ?? "" }));
      const prefs = parseJSON<Preferences | null>(pRaw, null);
      if (prefs && typeof prefs === "object") this.prefs = { ...defaultPrefs, ...prefs };
      // ensure a PIN salt exists once a passcode is set
      if (this.prefs.passcodeHash && !this.prefs.pinSalt) {
        this.prefs.pinSalt = newPinSalt();
        this.dirty.add(PREFS_KEY); this.schedulePersist();
      }
      // decrypt locked-note bodies/titles + their revisions (AES at rest)
      for (const n of this.notes) {
        if (n.locked && n.pinHash) {
          n.title = decryptField(n.title, n.pinHash);
          n.body = decryptField(n.body, n.pinHash);
        }
      }
      for (const [nid, revs] of Object.entries(this.revisionsMap)) {
        const n = this.notes.find((x) => x.id === nid);
        if (n?.locked && n.pinHash) {
          this.revisionsMap[nid] = revs.map((r) => ({ ...r, title: decryptField(r.title, n.pinHash), body: decryptField(r.body, n.pinHash) }));
        }
      }
      const revs = parseJSON<Record<string, NoteRevision[]> | null>(rRaw, null);
      if (revs && typeof revs === "object") this.revisionsMap = revs;
      if ([40, 24, 19, 25].includes(this.prefs.translucency)) this.prefs.translucency = 0; // normalize to opaque default
      // auto-purge trash older than 30 days
      const cutoff = Date.now() - 30 * 86400_000;
      const expired = this.notes.filter((n) => n.deletedAt !== null && n.deletedAt < cutoff);
      expired.forEach((n) => cancelReminder(n.id));
      expired.forEach((n) => deleteNoteArtifacts(n));
      if (expired.length) this.notes = this.notes.filter((n) => !(n.deletedAt !== null && n.deletedAt < cutoff));
      // migrate v1 notes: embedded revisions → revisionsMap; strip the field
      let migratedRevs = false;
      for (const n of this.notes as any[]) {
        if (Array.isArray(n.revisions) && n.revisions.length) {
          if (!this.revisionsMap[n.id]) this.revisionsMap[n.id] = n.revisions;
          delete n.revisions;
          migratedRevs = true;
        }
      }
      // migrate: move base64 images out of AsyncStorage onto disk (yield periodically)
      let migrated = migratedRevs;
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
      if (migrated) await this.flushPersist().catch(() => {});
    } catch { /* first run */ }
    this.emit();
  }

  /** Debounced persist — coalesces rapid edits into one write per key. */
  private persist() {
    this.dirty.add(NOTES_KEY); this.dirty.add(FOLDERS_KEY); this.dirty.add(PREFS_KEY);
    this.schedulePersist();
  }
  private schedulePersist() {
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = setTimeout(() => { void this.flushPersist(); }, 250);
  }
  /** Immediate durable write of dirty keys (also used before app backgrounding). */
  async flushPersist() {
    if (this.persistTimer) { clearTimeout(this.persistTimer); this.persistTimer = null; }
    const jobs: Promise<unknown>[] = [];
    if (this.dirty.has(NOTES_KEY)) {
      // serialize with locked-note bodies/titles AES-encrypted at rest
      const serial = this.notes.map((n) => n.locked && n.pinHash
        ? { ...n, title: encryptField(n.title, n.pinHash), body: encryptField(n.body, n.pinHash) }
        : n);
      const json = JSON.stringify(serial);
      jobs.push(AsyncStorage.setItem(NOTES_KEY, json));
      jobs.push(AsyncStorage.setItem(NOTES_BACKUP_KEY, json)); // last-good copy
    }
    if (this.dirty.has(FOLDERS_KEY)) jobs.push(AsyncStorage.setItem(FOLDERS_KEY, JSON.stringify(this.folders)));
    if (this.dirty.has(PREFS_KEY)) jobs.push(AsyncStorage.setItem(PREFS_KEY, JSON.stringify(this.prefs)));
    if (this.dirty.has(REVISIONS_KEY)) {
      const byId = new Map(this.notes.map((n) => [n.id, n]));
      const serialRevs: Record<string, NoteRevision[]> = {};
      for (const [nid, revs] of Object.entries(this.revisionsMap)) {
        const n = byId.get(nid);
        serialRevs[nid] = n?.locked && n.pinHash
          ? revs.map((r) => ({ ...r, title: encryptField(r.title, n.pinHash), body: encryptField(r.body, n.pinHash) }))
          : revs;
      }
      jobs.push(AsyncStorage.setItem(REVISIONS_KEY, JSON.stringify(serialRevs)));
    }
    this.dirty.clear();
    await Promise.all(jobs);
  }
  /** Mark revisions dirty then persist (called by revision writers). */
  private persistRevisions() {
    this.dirty.add(REVISIONS_KEY);
    this.schedulePersist();
  }

  setPrefs(patch: Partial<Preferences>) {
    this.prefs = { ...this.prefs, ...patch };
    this.persist(); this.emit();
  }

  async resetAll() {
    for (const n of this.notes) { cancelReminder(n.id); deleteNoteArtifacts(n); }
    this.notes = []; this.folders = []; this.prefs = defaultPrefs; this.revisionsMap = {};
    this.dirty.clear();
    await Promise.all([
      AsyncStorage.removeItem(NOTES_KEY),
      AsyncStorage.removeItem(NOTES_BACKUP_KEY),
      AsyncStorage.removeItem(FOLDERS_KEY),
      AsyncStorage.removeItem(PREFS_KEY),
      AsyncStorage.removeItem(REVISIONS_KEY),
    ]);
    this.emit();
  }

  // MARK: notes
  activeNotes() { return this.notes.filter((n) => n.deletedAt === null && !n.archivedAt); }
  archivedNotes() { return this.notes.filter((n) => n.deletedAt === null && !!n.archivedAt); }
  trashedNotes() { return this.notes.filter((n) => n.deletedAt !== null); }
  note(id: string) { return this.notes.find((n) => n.id === id); }

  /** Write a JSON backup into a user-picked SAF directory (Android) or document dir. */
  async backupNow(dirUri?: string): Promise<string | null> {
    const dir = dirUri ?? this.prefs.backupDirUri;
    if (!dir) return null;
    const inner = JSON.stringify({
      app: "rama-notes", version: 2, exportedAt: Date.now(),
      notes: this.notes, folders: this.folders,
      prefs: { ...this.prefs, passcodeHash: "" },
    });
    // encrypt with passcode hash when set; manifest = sha256 of inner payload
    const enc = !!this.prefs.passcodeHash;
    const payload = enc
      ? JSON.stringify({ app: "rama-notes", version: 2, enc: true, data: CryptoJS.AES.encrypt(inner, this.prefs.passcodeHash).toString() })
      : inner;
    const checksum = CryptoJS.SHA256(payload).toString();
    try {
      const FileSystem = await import("expo-file-system/legacy");
      const name = `rama-backup-${new Date().toISOString().slice(0, 10)}.json`;
      const writePair = async (base: (n: string) => Promise<string> | string) => {
        const fileUri = await base(name);
        await FileSystem.writeAsStringAsync(fileUri, payload);
        const manUri = await base(name + ".sha256");
        await FileSystem.writeAsStringAsync(manUri, checksum);
        return fileUri;
      };
      if (dir.startsWith("content://")) {
        const SAF = (FileSystem as any).StorageAccessFramework;
        return writePair(async (n) => SAF.createFileAsync(dir, n, n.endsWith(".sha256") ? "text/plain" : "application/json"));
      }
      await FileSystem.makeDirectoryAsync(dir, { intermediates: true }).catch(() => {});
      return writePair(async (n) => `${dir}/${n}`);
    } catch { return null; }
  }
  revisionsFor(id: string): NoteRevision[] { return this.revisionsMap[id] ?? []; }
  archiveNote(id: string, on = true) {
    const i = this.notes.findIndex((n) => n.id === id); if (i < 0) return;
    this.notes[i] = { ...this.notes[i], archivedAt: on ? Date.now() : null, updatedAt: this.notes[i].updatedAt };
    this.persist(); this.emit();
  }
  renameTag(oldTag: string, newTag: string) {
    const nt = newTag.trim().toLowerCase().replace(/\s+/g, "-");
    if (!nt || nt === oldTag) return;
    let changed = false;
    this.notes = this.notes.map((n) => {
      if (!n.tags.includes(oldTag)) return n;
      const tags = [...new Set(n.tags.map((t) => (t === oldTag ? nt : t)))].filter(Boolean);
      changed = true; return { ...n, tags };
    });
    if (changed) { this.persist(); this.emit(); }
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
      id: uid(), title: "", body: "", folder: partial.folder ?? this.prefs.defaultFolder, tags: [],
      color: "", images: [], files: [], remindAt: null, locked: false, pinHash: "", pinned: false, createdAt: now, updatedAt: now,
      deletedAt: null, archivedAt: null, ...partial,
    };
    this.notes.unshift(note);
    this.persist(); this.emit();
    return note;
  }

  /**
   * touch=true bumps updatedAt (user-visible edits: blur, explicit save).
   * touch=false keeps updatedAt stable during autosave bursts.
   */
  updateNote(id: string, patch: Partial<Note>, opts: { touch?: boolean } = {}) {
    const i = this.notes.findIndex((n) => n.id === id);
    if (i < 0) return;
    const prev = this.notes[i];
    const contentChanged = (patch.title !== undefined && patch.title !== prev.title) ||
                           (patch.body !== undefined && patch.body !== prev.body);
    if (contentChanged) {
      const list = this.revisionsMap[id] ?? [];
      const latest = list[0];
      const dupOfLatest = latest && latest.title === prev.title && latest.body === prev.body;
      // Skip snapshots identical to the newest revision (autosave bursts).
      if (!dupOfLatest) {
        const entry: NoteRevision = { ts: Date.now(), title: prev.title, body: prev.body };
        const merged = [entry, ...list].sort((a, b) => b.ts - a.ts);
        const pinned = merged.filter((r) => r.pinned);
        const rest = merged.filter((r) => !r.pinned);
        // pinned revisions never age out of the cap
        this.revisionsMap[id] = [...pinned, ...rest.slice(0, Math.max(0, 10 - pinned.length))];
        this.persistRevisions();
      }
    }
    this.notes[i] = { ...prev, ...patch, updatedAt: opts.touch === false ? prev.updatedAt : Date.now() };
    const n = this.notes[i];
    if (patch.remindAt !== undefined) {
      if (n.remindAt) scheduleReminder(n); else cancelReminder(id);
    }
    this.persist(); this.emit();
  }

  trashNote(id: string) {
    const n = this.note(id); if (!n) return;
    cancelReminder(id);
    this.updateNote(id, { deletedAt: Date.now() });
  }
  async restoreNote(id: string) {
    this.updateNote(id, { deletedAt: null });
    const n = this.note(id);
    if (n?.remindAt && n.remindAt > Date.now()) await scheduleReminder(n);
  }
  deleteNoteForever(id: string) {
    const n = this.note(id);
    if (n) deleteNoteArtifacts(n);
    cancelReminder(id);
    delete this.revisionsMap[id];
    this.persistRevisions();
    this.notes = this.notes.filter((n) => n.id !== id);
    this.persist(); this.emit();
  }
  emptyTrash() {
    this.notes.filter((n) => n.deletedAt !== null).forEach((n) => {
      cancelReminder(n.id);
      deleteNoteArtifacts(n);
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
  folderTree(): { name: string; icon: string; color: string; children: { name: string; icon: string; color: string; children: any[] }[] }[] {
    const byParent = new Map<string | null, Folder[]>();
    for (const f of this.folders) {
      const key = f.parent && this.folders.some((p) => p.name === f.parent) ? f.parent : null;
      if (!byParent.has(key)) byParent.set(key, []);
      byParent.get(key)!.push(f);
    }
    const build = (parent: string | null): any[] =>
      (byParent.get(parent) ?? []).map((f) => ({
        name: f.name, icon: f.icon ?? "", color: f.color ?? "",
        children: build(f.name),
      }));
    return build(null);
  }
  /** All descendant folder names of `name` (inclusive). */
  folderFamily(name: string): Set<string> {
    const out = new Set<string>([name]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const f of this.folders) {
        if (f.parent && out.has(f.parent) && !out.has(f.name)) { out.add(f.name); grew = true; }
      }
    }
    return out;
  }
  folderNames(): string[] {
    return [...new Set(this.folders.map((f) => f.name))].sort();
  }
  /** Returns false if a sibling folder with the same name already exists. */
  addFolder(name: string, parent: string | null = null): boolean {
    const clean = name.trim();
    if (!clean) return false;
    if (this.folders.some((f) => f.name === clean && f.parent === parent)) return false;
    this.folders.push({ name: clean, parent, createdAt: Date.now(), color: "", icon: "" });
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
  /** Rename a folder; cascades to child folders and notes. Returns false on name collision. */
  renameFolder(old: string, next: string): boolean {
    const clean = next.trim();
    if (!clean || clean === old) return clean === old;
    const targets = this.folders.filter((f) => f.name === old);
    if (!targets.length) return false;
    if (this.folders.some((f) => f.name === clean && !targets.includes(f))) return false;
    const parents = new Set(targets.map((f) => f.parent));
    // collision check per parent scope
    for (const p of parents) {
      if (this.folders.some((f) => f.name === clean && f.parent === p && !targets.includes(f))) return false;
    }
    this.folders = this.folders.map((f) =>
      f.name === old ? { ...f, name: clean }
      : f.parent === old ? { ...f, parent: clean }
      : f
    );
    this.notes = this.notes.map((n) => n.folder === old ? { ...n, folder: clean } : n);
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
  query(filter: { folder?: string | null; search?: string; trashed?: boolean; tag?: string } = {}): Note[] {
    let list = filter.trashed ? this.trashedNotes() : this.activeNotes();
    // advanced search tokens: "in:folder" "tag:name" "has:image" "has:file" "is:locked" "is:pinned" "before:YYYY-MM-DD" "after:YYYY-MM-DD"
    let folderFilter = filter.folder ?? null;
    let tagFilter = filter.tag;
    let hasImage: boolean | undefined, hasFile: boolean | undefined, isLocked: boolean | undefined, isPinned: boolean | undefined;
    let beforeTs: number | undefined, afterTs: number | undefined;
    let q = (filter.search ?? "").trim().toLowerCase();
    if (q) {
      const tokens = q.split(/\s+/);
      const rest: string[] = [];
      for (const tok of tokens) {
        if (tok.startsWith("in:")) folderFilter = tok.slice(3);
        else if (tok.startsWith("tag:")) tagFilter = tok.slice(4);
        else if (tok === "has:image") hasImage = true;
        else if (tok === "has:file") hasFile = true;
        else if (tok === "is:locked") isLocked = true;
        else if (tok === "is:pinned") isPinned = true;
        else if (tok.startsWith("before:")) { const t = Date.parse(tok.slice(7)); if (!isNaN(t)) beforeTs = t; }
        else if (tok.startsWith("after:")) { const t = Date.parse(tok.slice(6)); if (!isNaN(t)) afterTs = t; }
        else rest.push(tok);
      }
      q = rest.join(" ");
    }
    if (folderFilter) {
      const family = this.folderFamily(folderFilter);
      list = list.filter((n) => family.has(n.folder));
    }
    if (tagFilter) list = list.filter((n) => n.tags.some((tg) => tg === tagFilter || tg.startsWith(tagFilter + "/")));
    if (hasImage !== undefined) list = list.filter((n) => (n.images.length > 0) === hasImage);
    if (hasFile !== undefined) list = list.filter((n) => (n.files.length > 0 || !!n.fileName) === hasFile);
    if (isLocked !== undefined) list = list.filter((n) => n.locked === isLocked);
    if (isPinned !== undefined) list = list.filter((n) => n.pinned === isPinned);
    if (beforeTs !== undefined) list = list.filter((n) => n.updatedAt < beforeTs!);
    if (afterTs !== undefined) list = list.filter((n) => n.updatedAt > afterTs!);
    if (q) {
      list = list.filter((n) => {
        // locked notes: title-only matching so bodies/tags don't leak via search
        if (n.incognito) return false;
        if (n.incognito) return false;
        if (n.locked) return n.title.toLowerCase().includes(q);
        return n.title.toLowerCase().includes(q) ||
          n.body.toLowerCase().includes(q) ||
          n.tags.some((t) => t.toLowerCase().includes(q)) ||
          n.folder.toLowerCase().includes(q);
      });
    }
    const { sortBy, sortAsc, pinnedFirst } = this.prefs;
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

  exportJSON(): string {
    const prefs = { ...this.prefs, passcodeHash: "" }; // never export the lock hash
    return JSON.stringify({
      version: BACKUP_FORMAT_VERSION,
      exportedAt: new Date().toISOString(),
      notes: this.notes, folders: this.folders, prefs, revisions: this.revisionsMap,
    }, null, 2);
  }

  decryptBackup(text: string): string | null {
    try {
      const obj = JSON.parse(text);
      if (obj?.enc && obj.data) {
        if (!this.prefs.passcodeHash) return null;
        const inner = CryptoJS.AES.decrypt(obj.data, this.prefs.passcodeHash).toString(CryptoJS.enc.Utf8);
        return inner || null;
      }
      return text;
    } catch { return null; }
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
    const orphans: string[] = [];
    for (const sub of ["images", "files"]) {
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
      notes: this.notes, folders: this.folders, prefs: this.prefs, revisions: this.revisionsMap,
    })) as { notes: Note[]; folders: Folder[]; prefs: Preferences; revisions: Record<string, NoteRevision[]> };
  }

  /** Restore a snapshotState() capture (rollback path). */
  async restoreState(snap: ReturnType<NoteStore["snapshotState"]>) {
    for (const n of this.notes) cancelReminder(n.id);
    this.notes = snap.notes;
    this.folders = snap.folders;
    this.prefs = snap.prefs;
    this.revisionsMap = snap.revisions;
    for (const n of this.notes) {
      if (!n.deletedAt && n.remindAt && n.remindAt > Date.now()) void scheduleReminder(n);
    }
    this.dirty.add(NOTES_KEY); this.dirty.add(FOLDERS_KEY); this.dirty.add(PREFS_KEY); this.dirty.add(REVISIONS_KEY);
    await this.flushPersist();
    this.emit();
  }

  /** Apply a planned backup restore (merge or replace). Returns number of notes added. */
  async applyBackup(plan: { notes: Note[]; folders: Folder[]; revisions: Record<string, NoteRevision[]>; added: number }, mode: "merge" | "replace", prefs?: Partial<Preferences>): Promise<number> {
    if (prefs) this.prefs = { ...this.prefs, ...prefs };
    const before = new Set(this.notes.map((n) => n.id));
    if (mode === "replace") for (const n of this.notes) cancelReminder(n.id);
    this.notes = plan.notes;
    this.folders = plan.folders;
    this.revisionsMap = plan.revisions;
    const touched = mode === "replace" ? this.notes : this.notes.filter((n) => !before.has(n.id));
    for (const n of touched) {
      if (!n.deletedAt && n.remindAt && n.remindAt > Date.now()) void scheduleReminder(n);
    }
    this.dirty.add(NOTES_KEY); this.dirty.add(FOLDERS_KEY); this.dirty.add(REVISIONS_KEY);
    if (prefs) this.dirty.add(PREFS_KEY);
    await this.flushPersist();
    this.emit();
    return plan.added;
  }

  async importJSON(json: string): Promise<number> {
    const text = this.decryptBackup(json) ?? json;
    let data: any;
    try { data = JSON.parse(text); } catch { throw new Error("Invalid JSON file"); }
    if (!data || typeof data !== "object") throw new Error("Invalid backup format");
    const v = typeof data.version === "number" ? data.version : 1;
    if (v > BACKUP_FORMAT_VERSION) throw new Error("Backup was made by a newer version of the app");
    const incoming: any[] = Array.isArray(data.notes) ? data.notes : [];
    const ids = new Set(this.notes.map((n) => n.id));
    let added = 0;
    const imported: Note[] = [];
    for (const raw of incoming) {
      if (raw && typeof raw.id === "string" && !ids.has(raw.id)) {
        const { revisions: embeddedRevs, ...rest } = raw;
        const n: Note = {
          ...rest,
          deletedAt: raw.deletedAt ?? null, archivedAt: (raw as any).archivedAt ?? null, images: raw.images ?? [], files: raw.files ?? [],
          remindAt: raw.remindAt ?? null, locked: raw.locked ?? false, pinHash: raw.pinHash ?? "",
          tags: raw.tags ?? [], folder: raw.folder ?? "",
        };
        if (Array.isArray(embeddedRevs) && embeddedRevs.length && !this.revisionsMap[n.id]) {
          this.revisionsMap[n.id] = embeddedRevs;
        }
        // v2 backups carry a top-level revisions map too
        this.notes.push(n);
        imported.push(n);
        ids.add(n.id); added++;
      }
    }
    if (v >= 2 && data.revisions && typeof data.revisions === "object") {
      for (const [k, val] of Object.entries(data.revisions)) {
        if (Array.isArray(val) && !this.revisionsMap[k]) this.revisionsMap[k] = val as NoteRevision[];
      }
    }
    // merge folders (union by name+parent) instead of replacing
    if (Array.isArray(data.folders)) {
      for (const f of data.folders) {
        if (f && typeof f.name === "string" && !this.folders.some((x) => x.name === f.name && x.parent === (f.parent ?? null))) {
          this.folders.push({ name: f.name, parent: f.parent ?? null, createdAt: f.createdAt ?? Date.now(), color: f.color ?? "", icon: f.icon ?? "" });
        }
      }
    }
    // run the same fixups load() performs: base64 image migration + reminder re-arm
    for (const n of imported) {
      if (n.images?.length) {
        const nextImgs: string[] = [];
        for (const uri of n.images) {
          if (typeof uri === "string" && uri.startsWith("data:image")) {
            try {
              const b64 = uri.split(",")[1] ?? "";
              const ext = uri.includes("png") ? "png" : uri.includes("webp") ? "webp" : uri.includes("gif") ? "gif" : "jpg";
              nextImgs.push(await saveImageToDisk(b64, ext));
            } catch { nextImgs.push(uri); }
          } else nextImgs.push(uri);
        }
        n.images = nextImgs;
      }
      if (!n.deletedAt && n.remindAt && n.remindAt > Date.now()) await scheduleReminder(n);
    }
    this.persistRevisions();
    await this.flushPersist();
    this.emit();
    return added;
  }
}

export const store = new NoteStore();
