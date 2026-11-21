import AsyncStorage from "@react-native-async-storage/async-storage";
import { saveImageToDisk } from "./fileNotes";
import { scheduleReminder, cancelReminder } from "./notifications";
import { Note, Folder, Preferences, SortOption } from "./types";
import { uid } from "./id";

const NOTES_KEY = "@rama/notes/v1";
const FOLDERS_KEY = "@rama/folders/v1";
const PREFS_KEY = "@rama/prefs/v1";

const defaultPrefs: Preferences = {
  themeId: "daylight", filterId: "none", sortBy: "updated",
  sortAsc: false, pinnedFirst: true, viewMode: "grid", textScale: 1.0, passcodeHash: "", defaultFolder: "", haptics: true, lastExportAt: 0, customTemplates: [], customThemes: [], translucency: 0, wordGoal: 0, fontFamily: "",
};

export class NoteStore {
  notes: Note[] = [];
  folders: Folder[] = [];
  prefs: Preferences = defaultPrefs;
  private listeners = new Set<() => void>();

  subscribe(fn: () => void) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  private emit() { this.listeners.forEach((f) => f()); }

  async load() {
    try {
      const [n, f, p] = await Promise.all([
        AsyncStorage.getItem(NOTES_KEY),
        AsyncStorage.getItem(FOLDERS_KEY),
        AsyncStorage.getItem(PREFS_KEY),
      ]);
      if (n) this.notes = JSON.parse(n);
      if (f) this.folders = JSON.parse(f);
      if (p) this.prefs = { ...defaultPrefs, ...(JSON.parse(p) as object), viewMode: (JSON.parse(p) as Preferences).viewMode ?? "grid" };
      if ([40, 24, 19, 25].includes(this.prefs.translucency)) this.prefs.translucency = 0; // normalize to opaque default
      // auto-purge trash older than 30 days
      const cutoff = Date.now() - 30 * 86400_000;
      const expired = this.notes.filter((n) => n.deletedAt !== null && n.deletedAt < cutoff);
      expired.forEach((n) => cancelReminder(n.id));
      if (expired.length) this.notes = this.notes.filter((n) => !(n.deletedAt !== null && n.deletedAt < cutoff));
      // migrate: move base64 images out of AsyncStorage onto disk
      let migrated = false;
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
      }
      if (migrated) await this.persist().catch(() => {});
    } catch { /* first run */ }
    this.emit();
  }

  private async persist() {
    await Promise.all([
      AsyncStorage.setItem(NOTES_KEY, JSON.stringify(this.notes)),
      AsyncStorage.setItem(FOLDERS_KEY, JSON.stringify(this.folders)),
      AsyncStorage.setItem(PREFS_KEY, JSON.stringify(this.prefs)),
    ]);
  }

  setPrefs(patch: Partial<Preferences>) {
    this.prefs = { ...this.prefs, ...patch };
    this.persist(); this.emit();
  }

  async resetAll() {
    this.notes.forEach((n) => cancelReminder(n.id));
    this.notes = []; this.folders = []; this.prefs = defaultPrefs;
    await Promise.all([
      AsyncStorage.removeItem(NOTES_KEY),
      AsyncStorage.removeItem(FOLDERS_KEY),
      AsyncStorage.removeItem(PREFS_KEY),
    ]);
    this.emit();
  }

  // MARK: notes
  activeNotes() { return this.notes.filter((n) => n.deletedAt === null); }
  trashedNotes() { return this.notes.filter((n) => n.deletedAt !== null); }
  note(id: string) { return this.notes.find((n) => n.id === id); }

  createNote(partial: Partial<Note> = {}): Note {
    const now = Date.now();
    const note: Note = {
      id: uid(), title: "", body: "", folder: "", tags: [],
      color: "", images: [], files: [], revisions: [], remindAt: null, locked: false, pinHash: "", pinned: false, createdAt: now, updatedAt: now,
      deletedAt: null, ...partial,
    };
    this.notes.unshift(note);
    this.persist(); this.emit();
    return note;
  }

  updateNote(id: string, patch: Partial<Note>) {
    const i = this.notes.findIndex((n) => n.id === id);
    if (i < 0) return;
    const prev = this.notes[i];
    const contentChanged = (patch.title !== undefined && patch.title !== prev.title) ||
                           (patch.body !== undefined && patch.body !== prev.body);
    let revisions = prev.revisions;
    if (contentChanged) {
      const latest = prev.revisions[0];
      const dupOfLatest = latest && latest.title === prev.title && latest.body === prev.body;
      // Skip snapshots identical to the newest revision (autosave bursts).
      if (!dupOfLatest) {
        revisions = [{ ts: Date.now(), title: prev.title, body: prev.body }, ...prev.revisions].slice(0, 10);
      }
    }
    this.notes[i] = { ...prev, ...patch, revisions, updatedAt: Date.now() };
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
  restoreNote(id: string) { this.updateNote(id, { deletedAt: null }); }
  deleteNoteForever(id: string) {
    cancelReminder(id);
    this.notes = this.notes.filter((n) => n.id !== id);
    this.persist(); this.emit();
  }
  emptyTrash() {
    this.notes.filter((n) => n.deletedAt !== null).forEach((n) => cancelReminder(n.id));
    this.notes = this.notes.filter((n) => n.deletedAt === null);
    this.persist(); this.emit();
  }

  // MARK: folders
  /** Nested folder tree: [{name, children:[...]}] for roots (parent null or missing). */
  folderTree(): { name: string; children: { name: string }[] }[] {
    const roots = this.folders.filter((f) => !f.parent || !this.folders.some((p) => p.name === f.parent));
    return roots.map((r) => ({
      name: r.name,
      children: this.folders.filter((f) => f.parent === r.name).map((f) => ({ name: f.name })),
    }));
  }
  folderNames(): string[] {
    return [...new Set(this.folders.map((f) => f.name))].sort();
  }
  addFolder(name: string, parent: string | null = null) {
    const clean = name.trim();
    if (!clean || this.folders.some((f) => f.name === clean && f.parent === parent)) return;
    this.folders.push({ name: clean, parent, createdAt: Date.now(), color: "" });
    this.persist(); this.emit();
  }
  setFolderColor(name: string, color: string) {
    this.folders = this.folders.map((f) => f.name === name ? { ...f, color } : f);
    this.persist(); this.emit();
  }
  renameFolder(old: string, next: string) {
    const clean = next.trim(); if (!clean) return;
    this.folders = this.folders.map((f) => f.name === old ? { ...f, name: clean } : f);
    this.notes = this.notes.map((n) => n.folder === old ? { ...n, folder: clean } : n);
    this.persist(); this.emit();
  }
  deleteFolder(name: string) {
    this.folders = this.folders.filter((f) => f.name !== name);
    this.notes = this.notes.map((n) => n.folder === name ? { ...n, folder: "" } : n);
    this.persist(); this.emit();
  }

  // MARK: query
  query(filter: { folder?: string | null; search?: string; trashed?: boolean; tag?: string } = {}): Note[] {
    let list = filter.trashed ? this.trashedNotes() : this.activeNotes();
    // advanced search tokens: "in:folder" and "tag:name"
    let folderFilter = filter.folder ?? null;
    let tagFilter = filter.tag;
    let q = (filter.search ?? "").trim().toLowerCase();
    if (q) {
      const tokens = q.split(/\s+/);
      const rest: string[] = [];
      for (const tok of tokens) {
        if (tok.startsWith("in:")) folderFilter = tok.slice(3);
        else if (tok.startsWith("tag:")) tagFilter = tok.slice(4);
        else rest.push(tok);
      }
      q = rest.join(" ");
    }
    if (folderFilter) list = list.filter((n) => n.folder === folderFilter);
    if (tagFilter) list = list.filter((n) => n.tags.includes(tagFilter));
    if (q) {
      list = list.filter((n) =>
        n.title.toLowerCase().includes(q) ||
        n.body.toLowerCase().includes(q) ||
        n.tags.some((t) => t.toLowerCase().includes(q)) ||
        n.folder.toLowerCase().includes(q)
      );
    }
    const { sortBy, sortAsc, pinnedFirst } = this.prefs;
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
    return JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), notes: this.notes, folders: this.folders, prefs: this.prefs }, null, 2);
  }
  async importJSON(json: string): Promise<number> {
    const data = JSON.parse(json);
    const incoming: Note[] = Array.isArray(data.notes) ? data.notes : [];
    const ids = new Set(this.notes.map((n) => n.id));
    let added = 0;
    for (const n of incoming) {
      if (n && typeof n.id === "string" && !ids.has(n.id)) {
        this.notes.push({ ...n, deletedAt: n.deletedAt ?? null, images: n.images ?? [], files: n.files ?? [], revisions: n.revisions ?? [], remindAt: n.remindAt ?? null, locked: n.locked ?? false, pinHash: n.pinHash ?? "" });
        ids.add(n.id); added++;
      }
    }
    if (Array.isArray(data.folders)) this.folders = data.folders.map((f: any) => ({ color: "", ...f }));
    await this.persist(); this.emit();
    return added;
  }
}

export const store = new NoteStore();
