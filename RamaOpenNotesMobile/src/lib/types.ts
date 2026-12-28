import type { CustomShellTheme } from "./shellTheme.ts";
import type { SmartCollection } from "./smartCollections";
import type { InlineImagePosition } from "./inlineImages";
import type { CanvasPosition } from "./freeformCanvas";
import type { AppLanguageCode } from "./languages";

export const MAX_NOTES_PER_COLLECTION = 8;
export const DEFAULT_COLLECTION_NAME = "Default";

export interface CollectionNote {
  id: string;
  title: string;
  content: string;
  createdAt: number;
  updatedAt: number;
  revisions?: CollectionNoteRevision[];
}

export interface PencilStroke {
  color: string;
  width: number;
  points: string;
  type?: "pen" | "eraser";
}

export interface PencilNote {
  id: string;
  title: string;
  strokes: PencilStroke[];
  createdAt: number;
  updatedAt: number;
}

export interface CollectionNoteRevision {
  ts: number;
  title: string;
  content: string;
}

export interface NoteCollection {
  id: string;
  name: string;
  notes: CollectionNote[];
  createdAt: number;
  updatedAt: number;
}

// Legacy type for migration compatibility
export interface SubNote {
  id: string;
  title: string;
  content: string;
  createdAt: number;
  updatedAt: number;
}

export interface Note {
  id: string;
  title: string;
  body: string;
  widgets?: NoteWidget[];
  folder: string;
  tags: string[];
  color: string;        // "" | palette key
  images: string[];     // file URIs on disk (legacy data URIs migrated on load)
  inlineImages?: InlineImagePosition[];
  canvasLayout?: CanvasPosition[];
  miniImageIndices?: number[];
  pencilNotes?: PencilNote[];
  files: NoteFile[];    // document attachments
  subNotes?: SubNote[]; // sub-notes stored within the parent note (legacy)
  collections?: NoteCollection[]; // collections of notes within the parent note
  remindAt: number | null;  // epoch ms for local reminder
  remindSilent?: boolean;   // reminder uses low-importance silent channel
  remindRepeat?: "daily" | "weekly" | null;
  locked: boolean;      // note requires PIN to open
  pinHash: string;
  pinSalt?: string;     // independent salt for notes locked after salt isolation
  pinned: boolean;
  favorite?: boolean;   // starred favourite note
  fileName?: string;  // attached primary file (file-note)
  filePath?: string;  // absolute URI in documentDirectory/files/
  fileKind?: string;  // ext: md|txt|pdf|swift|...
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
  archivedAt: number | null;  // archived = hidden but never purged
  incognito?: boolean;         // excluded from widgets/search/stats
}

export interface NoteWidgetSubtask {
  id: string;
  text: string;
  done: boolean;
}

export interface NoteWidgetTask extends NoteWidgetSubtask {
  notes?: string;
  subtasks?: NoteWidgetSubtask[];
  createdAt?: number;
  completedAt?: number | null;
  sharedFolderName?: string;
}

export type NoteWidget =
  | { id: string; type: "date"; format?: "long" | "short" | "iso" }
  | { id: string; type: "tasks"; items: NoteWidgetTask[] }
  | { id: string; type: "code"; code: string; lang: string }
  | { id: string; type: "link"; url: string };

export interface NoteFile {
  id: string;
  name: string;
  path: string;   // absolute file URI in documentDirectory
  mime: string;
  size: number;
}

export interface VoiceMemo {
  id: string;
  title: string;
  path: string;
  mime: string;
  size: number;
  duration: number;
  createdAt: number;
  noteId?: string;
}

export interface NoteRevision { ts: number; title: string; body: string; widgets?: NoteWidget[]; pinned?: boolean }

export interface Folder {
  name: string;
  parent: string | null;
  createdAt: number;
  color: string; // NOTE_COLORS key or ""
  icon: string;  // emoji or "" for default folder icon
}

export type SortOption = "updated" | "created" | "title" | "folder" | "manual";

export interface SavedSearch {
  id: string;
  name: string;
  query: string;
  folder: string | null;
  tag: string | null;
  archived: boolean;
}

export interface Preferences {
  themeId: string;          // selected app theme, independent of the device
  filterId: string;         // colour filter preset id
  sortBy: SortOption;
  sortAsc: boolean;
  pinnedFirst: boolean;
  viewMode: "grid" | "list";
  passcodeHash: string;  // "" = lock disabled
  pinSalt: string;       // salt for passcode hashing
  appLockTimeout: number; // minutes before auto re-lock on resume (0 = never)
  defaultFolder: string; // folder assigned to new notes ("" = none)
  haptics: boolean;
  lastExportAt: number; // epoch ms of last JSON export
  customTemplates: { name: string; body: string }[];
  customThemes: CustomShellTheme[];
  savedSearches: SavedSearch[];
  translucency: number; // 0-100
  highContrast: boolean;
  wordGoal: number; // daily word target (0 = off)
  fontFamily: string; // app font id ("" = system)
  fontWeight: 400 | 500 | 600 | 700; // global minimum text weight
  language: AppLanguageCode; // preferred UI language
  autoCorrect: boolean; // spellcheck + autocorrect in editors
  shareToJournal: boolean; // share-sheet text lands in Journal folder
  journalPrompt: boolean; // daily 9:00 journal reminder
  dailyNoteAuto: boolean; // auto-create today's journal entry on launch
  streakFreeze: boolean; // allow one rest day per week without breaking streak
  autoBackup: boolean;   // weekly auto-backup to chosen folder
  backupDirUri: string;  // SAF directory uri (Android)
  lastBackupAt: number;
  lastBackupError?: string;
  lastManualBackupAt: number;  // epoch ms of last manual cloud backup export
  lastManualRestoreAt: number; // epoch ms of last manual backup restore
  notifyOnThisDay: boolean;   // weekly "on this day" memory notification
  notifyStreakRisk: boolean;  // daily 21:00 streak-at-risk nudge
  notifyWeeklyReport: boolean;// Sunday 19:00 writing report
  notifyReview: boolean;      // daily 12:00 resurfaced-note notification
  reviewIntervalDays: number;
  reviewMinWords: number;
  smartCollections: SmartCollection[]; // custom smart collections
}
