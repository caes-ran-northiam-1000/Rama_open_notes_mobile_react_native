export interface Note {
  id: string;
  title: string;
  body: string;
  folder: string;
  tags: string[];
  color: string;        // "" | palette key
  images: string[];     // file URIs on disk (legacy data URIs migrated on load)
  files: NoteFile[];    // document attachments
  remindAt: number | null;  // epoch ms for local reminder
  locked: boolean;      // note requires PIN to open
  pinHash: string;
  pinned: boolean;
  fileName?: string;  // attached primary file (file-note)
  filePath?: string;  // absolute URI in documentDirectory/files/
  fileKind?: string;  // ext: md|txt|pdf|swift|...
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null; // trash
}

export interface NoteFile {
  id: string;
  name: string;
  path: string;   // absolute file URI in documentDirectory
  mime: string;
  size: number;
}

export interface NoteRevision { ts: number; title: string; body: string }

export interface Folder {
  name: string;
  parent: string | null;
  createdAt: number;
  color: string; // NOTE_COLORS key or ""
  icon: string;  // emoji or "" for default folder icon
}

export type SortOption = "updated" | "created" | "title" | "folder" | "manual";

export interface Preferences {
  themeId: string;          // rama-shell theme id
  filterId: string;         // colour filter preset id
  sortBy: SortOption;
  sortAsc: boolean;
  pinnedFirst: boolean;
  viewMode: "grid" | "list";
  textScale: number; // 0.85 - 1.4
  passcodeHash: string;  // "" = lock disabled
  defaultFolder: string; // folder assigned to new notes ("" = none)
  haptics: boolean;
  lastExportAt: number; // epoch ms of last JSON export
  customTemplates: { name: string; body: string }[];
  customThemes: { id: string; name: string; mode: string; colors: Record<string, string> }[];
  translucency: number; // 0-100
  wordGoal: number; // daily word target (0 = off)
  fontFamily: string; // app font id ("" = system)
  autoCorrect: boolean; // spellcheck + autocorrect in editors
  shareToJournal: boolean; // share-sheet text lands in Journal folder
  journalPrompt: boolean; // daily 9:00 journal reminder
}
