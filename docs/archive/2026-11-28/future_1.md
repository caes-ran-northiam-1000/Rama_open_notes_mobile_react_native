# RAMA OPEN NOTES MOBILE — CURRENT MECHANICS, FUTURE PLANS & IMPROVEMENTS
## Deep Architecture & Product Analysis — future_1.md

Prepared after a full source-level examination of `RamaOpenNotesMobile/` (~6,200 LOC across src/, widget/, android/, plugins/, reports/).

---

# PART I — CURRENT MECHANICS (AS BUILT)

## 1. Application Identity & Stack

| Layer | Choice | Notes |
|---|---|---|
| Framework | Expo SDK 58, React Native 0.88.1, React 19.3 | Dev-client workflow; Expo Go cannot run it |
| Language | TypeScript ~6.0.3, strict enough for `tsc --noEmit` | `allowImportingTsExtensions` enabled for node --test |
| Navigation | Expo Router, file-based routes in `src/app/` | Root `_layout.tsx` mounts `Stack` inside `GestureHandlerRootView` + `SnackbarProvider` |
| State | Singleton `NoteStore` class + `useStore()` hook | `store.rev` counter forces re-render; `useTheme()` derives palette per render |
| Persistence | AsyncStorage (JSON blobs) + app-private filesystem | `documentDirectory/images/`, `documentDirectory/files/` |
| Crypto | crypto-js AES + expo-crypto SHA-256 | PIN salt, per-note AES fields, backup encryption |
| Native extras | expo-updates, expo-notifications, expo-audio, expo-image-picker/manipulator, expo-screen-capture, expo-local-authentication, expo-clipboard, expo-file-system/legacy, react-native-svg, react-native-gesture-handler/ReanimatedSwipeable, react-native-android-widget | All SDK-58 aligned via `expo install` |

### Routes inventory (`src/app/`)
- `_layout.tsx` — root: fonts, lock gate, AppState auto-lock/persist, notification tap router, daily-note auto-create, weekly/daily notification schedulers
- `index.tsx` (~1,100 LOC) — home: Shell+drawer, folder tree, search w/ operators, smart filters, tag filters, file mode, selection mode, switcher/command palette, template chooser, tag rename, archived mode
- `note/[id].tsx` (~1,650 LOC) — the editor: title/body, preview, find, slash commands, meta panel (folder/tags/color/reminder/repeat/silent/lock), attachments, audio record/play, image viewer, PDF viewer, CSV/JSON/code/sketch viewers, revisions+diff+pin, merge/split/duplicate, guided journal flows, HTML/Obsidian/ZIP export, note actions
- `settings.tsx` — theme packs, transparency, colour filters, journal prefs, data import/export/backup, storage breakdown, orphan clean, theme pack import/export, privacy/links/about
- `trash.tsx` — trashed notes, restore, purge countdown, empty trash
- `new.tsx` — widget/deep-link new-note route
- `tasks.tsx` — cross-note checkbox aggregation
- `graph.tsx` — SVG note graph clustered by folder, edges = shared tags
- `focus.tsx` — Pomodoro timer + word-goal readout
- `sketch.tsx` — SVG drawing canvas → `.sketch.json` attachment
- `dupes.tsx` — Jaccard-similarity duplicate pairs with merge actions

### Non-route modules (`src/lib/`, `src/components/`)
- `store.ts` (612 LOC) — the data layer: notes CRUD, folders, prefs, revisions, trash/archive, import/export, backup, orphans, tag ops, move/reorder
- `types.ts` — Note, NoteFile, NoteRevision, Folder, Preferences schemas
- `fileNotes.ts` — file import, kind detection, image disk save + SHA-256 dedupe index, downscale, video kinds
- `notifications.ts` — channels, reminder scheduling (one-shot/daily/weekly repeat), journal prompt, on-this-day, streak-risk, weekly report, daily review, tap routing, reminder category (Done/Snooze)
- `journal.ts` — JOURNAL_FOLDER, prompts, moods, streak calc (with freeze), digest, on-this-day, guided flows, habit template
- `cryptoNotes.ts` — PIN salt/hash, AES field encrypt/decrypt for locked notes
- `MarkdownText.tsx` — markdown-lite renderer: headings, lists, checkboxes, quotes, code, tables, links, images, ==mark==, ~~strike~~, $math$, $$display$$, footnotes, query highlighting
- `htmlMd.ts`, `diff.ts`, `zip.ts`, `template.ts`, `id.ts`, `haptics.ts`, `noteColors.ts`, `shellTheme.ts`, `fonts.ts`, `strings.ts` (i18n foundation), `useStore.ts`, `hooks.ts`
- `components/`: Shell (drawer chrome + edge-swipe), LockScreen (PIN + backoff + biometrics), Snackbar, Animated (PressableScale/FadeIn/PopIn), EdgeFade, MarkdownText
- `widget/QuickNoteWidget.tsx` — Android widget: "+ Quick Note" → `rama-notes://new`
- `plugins/withAppShortcuts.js` — config plugin injecting Android app shortcuts + strings

## 2. Data Model (types.ts)

```ts
Note {
  id: string            // uuid-v4-shaped (uid())
  title, body           // plaintext; title/body AES-encrypted at rest when locked
  folder: string        // flat name; nesting via Folder.parent
  tags: string[]        // free-form, support nested "parent/child"
  color: string         // NOTE_COLORS key
  images: string[]      // file:// URIs in documentDirectory/images/
  files: NoteFile[]     // {id,name,path,mime,size} in documentDirectory/files/
  fileName?, filePath?, fileKind?  // file-note mode (whole note backed by one file)
  remindAt: number|null // epoch ms
  remindSilent?: boolean
  remindRepeat?: "daily"|"weekly"|null
  locked: boolean
  pinHash: string       // per-note lock hash (separate from app PIN)
  pinned: boolean
  createdAt, updatedAt: number
  deletedAt: number|null    // trash; auto-purged after 30d
  archivedAt: number|null   // archive; hidden, never purged
  incognito?: boolean       // excluded from search/switcher/heatmap/review/widget
}
NoteRevision { ts, title, body, pinned? }
Folder { name, parent?, createdAt, color, icon }
Preferences { themeId, customThemes, fontFamily, fontSize, lineHeight,
  sortBy, sortAsc, pinnedFirst, defaultFolder, wordGoal, haptics,
  autoCorrect, spellCheck, shareToJournal, journalPrompt, dailyNoteAuto,
  streakFreeze, appLockTimeout, remindSilent?, pinSalt, passcodeHash,
  lastExportAt, autoBackup, backupDirUri, lastBackupAt, displayZoom? ... }
```

## 3. Store Mechanics (store.ts)

- **Load**: reads `@rama/notes/v2` + `@rama/folders/v1` + `@rama/prefs/v1` + `@rama/revisions/v1` + image index; normalizes every note (defaults for missing fields); falls back to `@rama/notes/lastgood` on corrupt primary key; migrates v1 embedded revisions to the separate key; yields every 10 image migrations to avoid ANR.
- **Persist**: debounced per-key writes (`schedulePersist`), `flushPersist()` on AppState background; `emit()` bumps `store.rev` so every `useMemo([store.rev])` selector refreshes.
- **Encryption at rest**: `encryptField/decryptField` AES-256-CBC w/ random IV, key = SHA256(`noteenc:${passcodeHash}`); applied to `title`/`body` and revision snapshots of `locked` notes at the persist/load boundary — plaintext never touches AsyncStorage for locked notes.
- **Revisions**: snapshots pushed on content change, deduped vs latest, capped at 10 **unless pinned** (`pinRevision` toggles `pinned`, pinned entries never evicted).
- **Trash**: `trashNote` sets `deletedAt`; auto-purge after 30 days deletes note + disk artifacts (`filePath`, `images`, `files[].path`) via `deleteNoteArtifacts`; `restoreNote` clears `deletedAt` and re-arms reminder.
- **Archive**: `archivedAt` hides from `activeNotes()` but is never purged; `archivedNotes()` powers the drawer section.
- **Folders**: flat list with `parent` pointers; `folderTree()` builds recursion; `renameFolder` cascades to children and guards collisions; deleting a folder reparents children to its parent.
- **Query**: `query({folder, search, tag, trashed})` — search tokens support `in:folder`, `tag:name`, `has:image`, `has:file`, `is:locked`, `is:pinned`, `is:incognito`? (not yet), `before:`, `after:`; tag filter matches `tag` and `tag/*` descendants; incognito excluded from text search; sort options updated/created/title/folder/manual + pinnedFirst.
- **Manual order**: `moveNote(dir)` swaps array neighbours; `moveNoteTo(id, idx)` arbitrary reposition — `this.notes` array order IS the manual rank.
- **Import/Export**: `exportJSON()` → `{app:"rama-notes",version:2,exportedAt,notes,folders,prefs(passcodeHash:"")}`; `importJSON()` → `decryptBackup()` first (AES w/ passcodeHash when `{enc:true}`), rejects `version > 2`, merges folders, migrates base64 images, re-arms reminders.
- **Backup**: `backupNow(dirUri)` → SAF (`content://`) or filesystem; writes `rama-backup-YYYY-MM-DD.json` + `.sha256` manifest; payload AES-encrypted when `passcodeHash` set; weekly auto-backup in `load()` when `autoBackup` && stale >7d.
- **Orphans**: `scanOrphans()`/`cleanOrphans()` diff `documentDirectory/{images,files}` against every referenced path.
- **Tags**: `renameTag(old,new)` rewrites all notes; `allTags` derived; nested `a/b` supported by query inheritance.
- **Dup helpers**: `createNote` unshifts; `updateNote` touch flag controls `updatedAt` churn; `duplicate` deep-copies attachments into `dup/`.

## 4. Editor Mechanics (note/[id].tsx)

- **State**: title/body/folder/tags/color/remindAt/etc. in React state; `latest` ref mirrors for unmount flush; `scheduleSave(patch)` debounces → `store.updateNote` + file-note `writeFileNote` disk flush.
- **Autosave**: `touch:false` during typing (no `updatedAt` churn); blur/unmount flushes.
- **Preview**: `MarkdownView` with `focusPara` dimming; checkboxes toggle body lines via `toggleCheck`.
- **Find**: `findOpen` bar, `findIdx` navigation, scrolls via `scrollRef`.
- **Slash commands**: `/` at line start opens filtered command menu (headings, lists, table, image, divider, date).
- **Caret**: inserts into empty `**`/`[]`/`()` marker pairs; selection collapses on blur.
- **Attachments**: images (thumbnails, fullscreen pager, share/copy/delete), files (kind-routed viewers: pdf/audio/image/text/csv/json/code/sketch), recorder with timer+pause+cancel+live metering waveform, per-file audio player w/ seek+speed.
- **Meta panel**: folder picker, tag input w/ autocomplete, color swatches, reminder datetime + repeat (daily/weekly) + silent toggle, per-note lock (pinHash), reading prefs.
- **Revisions UI**: history modal, restore, diff view (`diffLines`), pin toggle.
- **Note actions**: export MD/HTML/Obsidian/ZIP-images, copy HTML/plain, paste-as-markdown, duplicate, split at cursor, merge picker, archive/unarchive, incognito, move to trash.
- **Journal**: empty Journal-folder notes show GUIDED_FLOWS chips + habit tracker template.
- **Focus/paragraph**: `focusMode` (typewriter), `paraFocus` (dim non-current paragraph in preview).
- **Screenshot**: `ScreenCapture.addScreenshotListener` → warn haptic.

## 5. Home & Organization (index.tsx)

- **Shell drawer**: All Notes count, FOLDERS (recursive tree, emoji icons, create/rename/delete), SMART (pinned/audio/photos/stale), FILES, TAGS (long-press rename), Archived, Possible duplicates, Quick Switch, Tasks, Graph links.
- **List**: FlatList of NoteCard (grid) / NoteRow (list) inside `SwipeableNote` (ReanimatedSwipeable: right=pin, left=trash); manual sort shows DragHandle (PanResponder, ROW_H=72 estimate → `moveNoteTo`); selection mode bulk ops; locked notes masked; incognito badge; photo thumbnails.
- **Search**: header search → `store.query` w/ operators; highlight-all via `renderInline(query)`.
- **Quick switcher**: modal — command rows (new note/sketch/journal/trash/settings/theme) + fuzzy note results (incognito excluded).
- **Templates**: chooser modal → `expandTemplate` ({{date}}/{{time}}/{{weekday}}) + TEMPLATES_ED editor templates.
- **On-this-day card**, streak display, word-goal progress on home.

## 6. Settings (settings.tsx)

Sections: APPEARANCE (18 shell themes + custom theme packs import/export), TRANSPARENCY, COLOUR FILTER, NOTES (font/size/zoom/autocorrect), FOLDERS (default folder mgmt), JOURNAL (streak w/ freeze, daily prompt, share→journal, prompt reminder, mood stats, month calendar, 12-week heatmap, digest), THEME PACKS, DATA (export/import JSON+MD, auto-backup folder picker, back up now, orphan clean, storage breakdown Alert), ABOUT, PRIVACY, LINKS.

## 7. Notifications (notifications.ts + _layout.tsx)

- Channels: `rama-reminders` (HIGH, vibrate) + `rama-reminders-silent` (LOW).
- `scheduleReminder(note)` — DATE trigger or CALENDAR `repeats:true` for daily/weekly; category `note-reminder` with Done/Snooze actions.
- `scheduleJournalPrompt` — daily 9:00 CALENDAR repeats, generic body (prompt resolved at tap time → today's journal entry).
- `scheduleOnThisDay` — WEEKLY Sunday 18:00; tap finds note created same month/day prior year.
- `scheduleStreakRisk` — DAILY 21:00.
- `scheduleWeeklyReport` — WEEKLY Sunday 19:00 → settings.
- `scheduleReview` — DAILY 12:00 → random note >7d old (incognito/archived excluded).
- `onNotificationTap(cb)` — single listener in `_layout` routes `noteId`/`journal`/`onThisDay`/`streakRisk`/`weeklyReport`/`review`/actionIdentifier.
- Auto-lock: `appLockTimeout` mins → AppState resume older than threshold → `setUnlocked(false)` + clipboard wipe.
- `dailyNoteAuto` — creates today's Journal note on launch if none.

## 8. Security Posture (current)

- App lock: salted SHA-256 PIN (`pinSalt` + `passcodeHash`), legacy unsalted verify+migrate, exponential backoff 1s→30s in LockScreen, optional biometrics, auto-lock timeout, clipboard cleared on lock.
- Locked notes: AES-256-CBC title/body/revisions at rest (key from passcodeHash), masked in lists/search (`n.locked` early-returns), per-note `pinHash` for in-note lock.
- Backups: optional AES encryption w/ passcodeHash + SHA-256 manifest; export strips passcodeHash; import rejects newer versions.
- Screenshot warning on editor; incognito flag excludes from search/switcher/heatmap/review.

## 9. Attachments & Files (fileNotes.ts)

- `kindOf` ext→kind map incl. AUDIO_KINDS, VIDEO_KINDS, image kinds, text kinds.
- `importFiles` — DocumentPicker/ImagePicker/share-intent → copy to `files/` or `images/`; text kinds may become file-notes.
- `saveImageToDisk` — base64→disk + SHA-256 dedupe index (content hash, persistent).
- `downscaleImageUri`/`saveImageUriToDisk` — expo-image-manipulator max-2048 JPEG q0.85.
- `writeFileNote` — file-note body↔disk sync.

## 10. Markdown Subset (MarkdownText.tsx)

Blocks: headings, unordered/ordered lists, task checkboxes (interactive), blockquotes, fenced code, pipe tables, `---` rules, image blocks `![]()`, display math `$$..$$`. Inline: bold/italic/strike/mark/code/links/images, `[^fn]` footnotes w/ footer defs, `$..$` serif-italic math, `[[wikilinks]]`, query-match highlighting (all occurrences).

## 11. Cross-cutting Components

- `Shell` — floating titlebar + full-screen drawer page, edge-swipe open/close (PanResponder, 25%/20% thresholds), hardware-back close, `closeSignal` prop.
- `PressableScale/FadeIn/PopIn` — Animated wrappers.
- `Snackbar` — context toast (`snack.show`).
- `EdgeFadeOverlay` — gradient edge fades.
- `useTheme` — shell theme + translucency surfacing + system dark.
- `fonts.ts` — font registration incl. `RamaDefault` + dynamic `require()` patch (`applyFontPatch`).

## 12. Widget & Shortcuts

- `widget/QuickNoteWidget.tsx` — react-native-android-widget FlexWidget "+ Quick Note" → `rama-notes://new`.
- `plugins/withAppShortcuts.js` — manifest meta-data + `res/xml/shortcuts.xml` (New note/Tasks/Sketch/Settings → `rama-notes://*`) + strings.xml entries; survives prebuild/EAS.

## 13. CI & Tooling

- `.github/workflows/ci.yml` — npm ci, tsc, expo lint, node --test.
- `journal.test.ts` — 6 node tests (streak, prompts, digest, on-this-day).
- `eas.json` — dev/preview/production profiles, updates channel.
- `app.json` — SDK-58 config, permissions, userInterfaceStyle automatic, expo-updates runtimeVersion.

---

# PART II — FEATURE INVENTORY & DATA FLOWS

## 14. Complete Feature Inventory (current build)

### Notes core
1. Create/edit/delete notes with autosave (debounced, touch-aware)
2. Title + body markdown-lite editing with live preview toggle
3. Note colors (NOTE_COLORS palette), folder assignment, tags
4. Pin/unpin notes; manual sort with drag reorder + move up/down
5. Duplicate note (deep-copies attachments to `dup/`)
6. Split note at cursor into two linked notes
7. Merge another note into current (body append + tag union + source trash)
8. Archive/unarchive (hidden, never purged) + dedicated Archived drawer section
9. Incognito flag (excluded from search/switcher/heatmap/review)
10. Fuzzy duplicate detection (`/dupes`, Jaccard >85%, merge either direction)
11. On-this-day resurfacing card + weekly notification
12. Flashcard-style daily review notification (>7d old random note)

### Editor
13. Preview mode with interactive task checkboxes
14. In-note find with match navigation + scroll
15. Slash-command menu (/, filtered by prefix)
16. Caret-inside-marker insertion for `**`/`[]`/`()`
17. Selection-aware formatting, blur collapse
18. Typewriter/focus mode
19. Paragraph focus (dims non-current paragraph in preview)
20. Tag autocomplete in meta panel
21. Template insertion with `{{date}}`/`{{time}}`/`{{weekday}}` expansion
22. Paste-as-Markdown (HTML→MD conversion)
23. Copy as HTML / plain text
24. Export Markdown / HTML (self-contained base64 images) / Obsidian frontmatter+wikilinks / images .zip (real ZIP writer)
25. Per-note reminder: datetime + silent + daily/weekly repeat
26. Notification actions: Done (clears reminder) / Snooze +1h
27. Per-note lock (pinHash) + app lock (PIN + backoff + biometrics + timeout)
28. Revision history (10 cap, pinned exempt) + restore + line diff + pin
29. Reading progress bar in preview
30. Screenshot warning while editing

### Attachments
31. Image picker → downscale (2048px JPEG q0.85) → disk + SHA-256 dedupe
32. Image thumbnails on cards/rows; fullscreen pager viewer
33. File import (documents, images, audio, video) → `files/` kind-routed
34. File-note mode (whole note backed by one file, body↔disk sync)
35. Viewers: PDF (page indicator), audio (per-file player, seek, speed), image, text/code (syntax-ish highlight), CSV (table), JSON (pretty), sketch (SVG replay)
36. Voice recorder: timer, pause, cancel, live metering waveform
37. Share-intent import (expo-share-intent) into active folder context

### Organization
38. Recursive folder tree (any depth) with emoji icons + colors
39. Folder rename cascades to descendants; delete reparents children
40. Tag system: autocomplete, filter, long-press rename across all notes, nested `a/b` inheritance in query
41. Smart filters: pinned / with-audio / with-photos / stale-30d
42. File-notes mode
43. Search operators: `in:`, `tag:`, `has:image`, `has:file`, `is:locked`, `is:pinned`, `before:`, `after:` + highlight-all
44. Selection mode: bulk move/trash/pin
45. Swipe actions on rows: right=pin, left=trash
46. Drag-to-reorder in manual sort
47. Tasks aggregation screen (all `- [ ]` across notes)
48. Graph view (SVG nodes by folder cluster, edges=shared tags)
49. Possible-duplicates review + merge
50. Archived section

### Journal
51. Journal folder + daily prompt card (`promptOfDay`)
52. Writing streak (current/best/total) + streak freeze (1 rest day/week)
53. Mood tags + 30-day mood stats
54. Month journal calendar + 12-week activity heatmap (words/day est.)
55. Daily digest note generator (`digestNoteBody`)
56. Guided flows (Morning pages / Evening review / Weekly reset) + habit tracker template
57. Journal prompt notification (daily 9:00, deep-links to today's entry)
58. `dailyNoteAuto` pref creates today's entry on launch
59. `shareToJournal` pref

### Settings & personalization
60. 18 built-in shell themes + system dark/light + custom theme packs (JSON import/export)
61. Translucency slider, colour filters, font family/size/line-height, display zoom
62. Auto-correct/spellcheck prefs, haptics toggle
63. Word goal + focus timer word-progress readout
64. Default folder pref
65. i18n string module (`STRINGS`, ~90 keys, partially wired)

### Data & backup
66. JSON export/import v2 (folders merge, base64 image migration, reminder re-arm, version guard)
67. Markdown/text file import
68. Auto-backup: SAF folder picker, weekly cadence, AES-encrypted payload, .sha256 manifest
69. Orphan scan & clean
70. Storage breakdown (per-folder counts, MB on disk, largest notes)
71. Revisions persisted separately (`@rama/revisions/v1`) with v1 migration
72. Last-good notes backup on corrupt primary key
73. Image content-hash dedupe index

### Security & privacy
74. Salted PIN + exponential backoff + legacy migration
75. Auto-lock timeout + clipboard wipe on lock
76. AES at-rest encryption for locked-note title/body/revisions
77. Locked-note masking in lists/search
78. Per-note lock hash
79. Biometric unlock (expo-local-authentication)
80. Screenshot detection warning
81. Incognito notes
82. Encrypted backups + checksum manifest
83. Export strips passcodeHash

### Platform
84. Android widget (Quick Note → `rama-notes://new`)
85. Android app shortcuts (New note/Tasks/Sketch/Settings) via config plugin + manifest
86. Deep links: `rama-notes://new`, notification `noteId`/`journal`/etc.
87. Expo Updates (runtimeVersion + production channel)
88. CI workflow (npm ci → tsc → expo lint → node --test)
89. 6 unit tests (journal logic)
90. EAS build profiles (dev/preview/production)

## 15. Key Data Flows

### Note edit → persist
`TextInput.onChangeText` → `setBody` + `scheduleSave({body})` → debounce ~800ms → `store.updateNote(id, patch, {touch:false})` → in-place note update + `persist()` debounced write to `@rama/notes/v2` → `emit()` → `rev++` → all `useMemo([store.rev])` recompute. Blur/unmount → `persistAll()` with `touch:true` (bumps `updatedAt`) + `writeFileNote` for file-notes.

### Locked note lifecycle
`store.updateNote` → `contentChanged` → `snapshotRevision` (encrypts title/body via `encryptField` w/ passcodeHash) → persist boundary encrypts `title`/`body` again for storage → load boundary decrypts. Lists never see plaintext body for `locked` notes (masked + search early-return).

### Reminder lifecycle
Editor meta → `remindAt`/`remindRepeat`/`remindSilent` → `updateNote` → `scheduleReminder(note)` or `cancelReminder` → notification fires → tap → `onNotificationTap` → `noteId` route; category actions intercept Done/Snooze before navigation.

### Backup lifecycle
Settings → SAF picker → `prefs.backupDirUri` → `backupNow()` → JSON payload (encrypted if passcodeHash) + `.sha256` → weekly auto in `load()` if stale >7d → restore via Import (decryptBackup → importJSON).

### Import lifecycle
DocumentPicker/share-intent → `importFiles`/`importJSON`/`importMarkdown` → kind detection → disk copy (`files/`/`images/`) → `createNote`/`updateNote` → reminder re-arm → image base64 migration → folder merge.

### Theme lifecycle
`prefs.themeId` (+ `customThemes` packs) → `useTheme()` → `themeById` or pack lookup → `mode`+`system` → `dark` bool → `surf()` applies translucency alpha → all components consume `t.*`.

## 16. Known Limitations & Tech Debt (honest audit)

| Area | Limitation | Severity |
|---|---|---|
| Store | In-place note mutation + `rev` counter works but is fragile; no structural sharing; every emit re-renders all subscribers | Medium |
| Persistence | Whole-notes-array JSON stringify on every persist; O(n) write per keystroke-burst; no incremental/delta sync | Medium |
| Search | Client-side only; no index; scans all bodies per keystroke (mitigated by memo) | Low-Med |
| Revisions | Cap 10 + pinned; no diff-of-diff, no revision export, no restore-and-keep-both | Low |
| Encryption | AES key derived from passcodeHash — same secret verifies AND decrypts; hash is in prefs (encrypted? no — passcodeHash stored plaintext-ish in prefs, though it's a hash) | Medium |
| Lock | PIN is the only factor for decryption; biometric is a gate not a key; no SecureEnclave/Keychain-backed key | Medium |
| Markdown | Subset renderer, not CommonMark; nested lists/tables limited; no sanitization needed (RN Text) but HTML export is naive | Low |
| File notes | `filePath` sync is last-write-wins; no conflict handling; no file watching | Low |
| Images | Dedupe by SHA-256 of base64 prefix+length (not full content) — collisions possible; index unbounded | Low |
| Notifications | All scheduling client-side; no server push; weekly report body is static (computed at fire-time impossible) | Medium |
| i18n | STRINGS module exists but ~80% of UI strings still hardcoded | Low |
| Tablet/desktop | Mobile-only layout; no split view, no keyboard shortcuts, no multi-window | Medium |
| Accessibility | No screen-reader audit, no reduce-motion respect, no high-contrast variant, dynamic type partial | Medium |
| Sync | None — single-device AsyncStorage; no cloud/WebDAV/CRDT | High (by design) |
| Tests | Only journal.test.ts (6 tests); zero coverage for store/editor/markdown | Medium |
| Types | `any` leaks in places (drawer preds, SAF casts, revision map); `manualOrder` dead pref removed | Low |
| Widget | Single quick-note widget; no note list/preview/actions | Low |
| Performance | FlatList windowing ok; MarkdownView re-renders whole body per keystroke in preview | Med |
| Code health | [id].tsx 1654 LOC monolith; index.tsx ~1100; store.ts 612 — refactor candidates | Medium |

## 17. Architectural Smells Worth Noting

- `store.ts` is a god-object: notes+folders+prefs+revisions+backup+orphans+tags+folders-tree. Splitting into `notesStore`/`folderStore`/`backupService` would help.
- `useStore()` returns the singleton and forces render on every emit — fine at current scale, will not scale to 10k+ notes without selector granularity.
- Encryption boundary is correct but key management is the weakest link (see §16).
- `notifications.ts` mixes scheduling + routing + categories; `_layout` owns too much lifecycle.
- `MarkdownText.tsx` mixes parsing + rendering + highlighting + footnotes + math — a parser→AST→renderer split would enable reuse (e.g., export, search indexing).
- No abstraction over "note source" (local file vs disk attachment vs file-note) — kind checks scattered.

---

# PART III — FUTURE PLANS (PHASED ROADMAP)

## Phase A — Hardening & Correctness (foundation before features)

Goal: make the current feature set bulletproof before expanding.

1. **Store refactor**: split `store.ts` into `notesStore`, `folderStore`, `prefStore`, `backupService`, `revisionsStore` behind a facade; keep `store` singleton API stable for callers. Enables testing, selective persistence, and future sync.
2. **Persistence v3**: move from whole-array JSON to per-note keys (`@rama/note/<id>`) + index key; O(1) writes, partial migration, easier sync/backup granularity. Keep v2 reader for migration.
3. **Test coverage**: expand `journal.test.ts` pattern to store (CRUD, trash/archive, revisions, encryption round-trip), markdown parser (block/inline cases), diff, htmlMd, zip (unzip-verify), template expansion. Target 60%+ on `src/lib`.
4. **Lint debt**: fix remaining `require()` warnings in fonts.ts/[id].tsx; remove unused eslint-disable; tighten `any` in drawer preds/SAF casts.
5. **Error boundaries**: wrap note editor + settings in error boundary; store-level try/catch already exists for load but not for individual note render.
6. **Perf pass**: memoize MarkdownView paragraph blocks; virtualize revision list; cap heatmap/switcher computations; profile with 500+ synthetic notes.
7. **Accessibility pass**: accessibilityLabel on icon-only buttons, reduce-motion respect (`AccessibilityInfo.isReduceMotionEnabled`), font scaling audit, contrast check on all 18 themes.
8. **i18n completion**: extract remaining hardcoded strings into `STRINGS`; add locale files (en + 1 more) behind a `prefs.locale`.

## Phase B — Editor Power (depth over breadth)

9. **Real markdown engine**: replace MarkdownText regex-lite with a proper block/inline parser producing an AST → enables CommonMark subset, better tables/lists/nesting, reuse for export/search.
10. **Syntax-highlighted code blocks** in preview (reuse CodeViewer tokenizer).
11. **Table editor**: pipe-table insert helper, column alignment, markdown table ↔ grid toggle.
12. **Drawing/sketch improvements**: stroke smoothing (quadratic curves), undo/redo, colors+width presets, embed sketch PNG into note body as image.
13. **Audio notes**: trim, waveform-from-file (decode peaks), playback speed persistence per file, transcript placeholder field.
14. **PDF**: outline/bookmarks nav, zoom, text selection (react-native-pdf limits), annotate stub.
15. **Image editor**: rotate/flip/crop (expo-image-manipulator), filters (B&W/sepia), annotation draw-on-photo.
16. **Outliner mode**: indent/outdent bullets, fold/unfold sections, zoom-into-heading.
17. **Distraction-free**: true fullscreen editor (hide all chrome), focus-mode per-paragraph in edit (not just preview), typewriter scroll offset.
18. **Smart compose**: word-count goal ring in editor, session timer, sprint suggestions, "continue writing" prompt on empty open.
19. **Clipboard history** (local, opt-in): ring buffer of last N copies for paste-into-note.
20. **Dictation**: expo-speech-recognition stub for voice-to-text into body (platform-gated).

## Phase C — Organization & Intelligence (local-first)

21. **Semantic-ish search**: BM25-lite over title+body+tags+folder with field weighting; recent/frecency boost; saved searches.
22. **Auto-tagging suggestions**: keyword→tag map learned from existing tags; suggest on save.
23. **Similar-notes panel**: "related" notes in meta panel via token overlap (reuse dupes similarity).
24. **Note relationships**: typed links (supports/contradicts/extends) beyond [[ ]]/#tag — power backlinks panel.
25. **Backlinks panel** (promoted from meta section): dedicated view with context snippets + graph-filtered-by-note.
26. **Tag pages**: tap tag → dedicated screen w/ stats, rename, merge, delete-across.
27. **Folder templates**: folder + starter notes + default tags on create.
28. **Workspace profiles**: multiple vaults (separate AsyncStorage namespaces) — big feature, needs data-layer v3 first.
29. **Recurring notes**: templates that auto-create (weekly review, monthly finance) — extends dailyNoteAuto.
30. **Habit tracker real**: dedicated habit notes w/ streak computation per habit row, heatmap per habit.
31. **Spaced-repetition review**: promote daily review into a queue w/ ease factors (SM-2-lite) for journal prompts/old notes.
32. **Goal tracking**: beyond wordGoal — notes/week, streak targets, folder quotas, custom goals UI.
33. **Achievements/badges**: first note, 7-day streak, 100 notes, year writer — local, celebratory.
34. **Onboarding**: first-run tour, feature tips, empty-state guidance.
35. **Command palette v2**: fuzzy match on commands too, recent commands, keyboard shortcuts (Cmd+K on tablet).

## Phase D — Platform & Ecosystem

36. **iOS parity pass**: verify all features on iOS build; iOS widget (App Groups + TimelineProvider), iOS shortcuts/App Intents, share extension, Siri intents.
37. **Tablet/foldable**: split-view (list+editor), adaptive drawer→sidebar, keyboard shortcuts, multi-window.
38. **Desktop/web**: Expo web or Tauri wrapper — needs storage abstraction first (IndexedDB adapter).
39. **Cloud sync**: WebDAV/S3-compatible backend w/ conflict resolution (LWW + revision vectors); optional E2E via existing AES.
40. **Backup to cloud providers**: Google Drive/Dropbox/OneDrive via their APIs (OAuth flow).
41. **Publish/share**: public read-only note pages via EAS-hosted static export or rama.notes domain.
42. **Import formats**: Obsidian vault folder, Evernote ENEX, Apple Notes export, Notion CSV, Bear markdown, Google Keep JSON.
43. **Export formats**: PDF (expo-print), DOCX, EPUB, Notion-flavored markdown, Anki deck (for review notes).
44. **QR share**: note → QR code → other device scans → imports (nice offline sync bridge).
45. **Nearby share**: Android Nearby Connections for local note transfer.
46. **Wear OS**: complication + quick-capture notification action.
47. **Android widget v2**: note list, search, task-done actions, streak display.
48. **Live Activities / iOS widgets**: streak + today's words.
49. **Notification channels v2**: per-folder reminder channels, quiet hours, LED/silent per note.
50. **Scheduled digest**: weekly/monthly summary notification w/ computed stats (needs local notification w/ dynamic content workaround or foreground service).

## Phase E — Experimental / Moonshot

51. **Local embeddings search**: on-device sentence embeddings (e.g., via expo-transformers or ONNX runtime) for true semantic search — heavy but offline.
52. **AI assist (opt-in)**: summarization, title suggestion, tag suggestion via on-device small model or user-provided API key.
53. **Voice journal**: record + on-device transcription → journal entry.
54. **Handwriting**: stylus sketch layer upgrade (pressure, lasso, shapes).
55. **Map view**: geotagged photo notes on map (EXIF GPS, opt-in privacy).
56. **Collaborative vault**: shared folder sync via WebDAV + simple presence — research-grade.
57. **Plugin system**: user scripts (JS sandboxed) for importers/exporters/automations.
58. **Theme marketplace**: community theme packs w/ preview + install.
59. **Automation engine**: if-this-then-that rules (on note create → tag/folder/reminder) — local rules engine.
60. **Graph analysis**: centrality, clusters, orphan detection, knowledge-gap suggestions.

---

# PART IV — DETAILED IMPROVEMENTS BACKLOG

Each item: what, why, effort (S/M/L), dependencies. Ordered by value/effort within each theme.

## A. Correctness & Reliability

| # | Improvement | Why | Effort |
|---|---|---|---|
| A1 | Per-note persistence keys (v3) | O(1) writes, partial migration, sync-ready | L |
| A2 | Store facade split | Testability, selective emit, sync boundary | M |
| A3 | Unit tests for store/markdown/diff/zip/htmlMd | Regression safety for 90+ features | M |
| A4 | Error boundary on editor+settings | One bad note shouldn't crash app | S |
| A5 | Fix `any` leaks (drawer preds, SAF casts, rev map) | Type safety as codebase grows | S |
| A6 | Remove dead prefs/code (`manualOrder` remnants, unused disables) | Hygiene | S |
| A7 | Validate `weekday`/`repeats` trigger shapes per-platform | iOS vs Android notification parity | S |
| A8 | Handle `restoreNote` for archived+locked edge cases | Archive+trash interaction untested | S |
| A9 | Backup restore conflict UI (merge vs replace vs skip) | importJSON currently merges silently | M |
| A10 | Orphan scan should also check `dup/` + cache dirs | Images duplicated there leak | S |

## B. Editor Depth

| # | Improvement | Why | Effort |
|---|---|---|---|
| B1 | Markdown AST parser → renderer | Foundation for everything below | L |
| B2 | Syntax highlight in preview code blocks | Parity with CodeViewer | M |
| B3 | Table editor (insert/align/toggle grid) | Tables are first-class already | M |
| B4 | Sketch: undo/redo, smoothing, PNG embed | Current canvas is minimal | M |
| B5 | Audio: trim + waveform-from-file + per-file speed persist | Voice notes are core | M |
| B6 | Image rotate/flip/crop/filters | expo-image-manipulator already present | M |
| B7 | Outliner mode (indent/fold/zoom-to-heading) | Power users | L |
| B8 | True paragraph focus in edit mode | Currently preview-only | M |
| B9 | Clipboard history ring buffer | Quality-of-life | S |
| B10 | Dictation (expo-speech-recognition) | Mobile-first input | M |
| B11 | Smart compose: goal ring, session timer, sprint prompt | Builds on focus.tsx | M |
| B12 | Word-count/reading-time on cards | Cheap, useful | S |
| B13 | Auto-title stronger heuristics (skip markdown-only lines, capitalize) | Current suggestion is basic | S |
| B14 | Inline comment/annotation anchors | Research feature | L |
| B15 | Version-compare any two revisions (not just latest) | Diff exists, UI limited | S |

## C. Organization & Intelligence

| # | Improvement | Why | Effort |
|---|---|---|---|
| C1 | BM25-lite search w/ field weights | Current substring search is weak | M |
| C2 | Auto-tag suggestions from content | Reduces tagging friction | M |
| C3 | Similar-notes panel in meta | Reuses dupes similarity | S |
| C4 | Typed note relationships + backlinks panel | Knowledge graph depth | L |
| C15 | Tag pages (stats/rename/merge/delete) | Tag rename exists, page doesn't | M |
| C6 | Folder templates | Onboarding + structure | S |
| C7 | Recurring notes (weekly review etc.) | Extends dailyNoteAuto | M |
| C8 | Real habit tracker (per-row streaks) | Template exists, engine doesn't | M |
| C9 | Spaced-repetition review queue | Elevates daily review | L |
| C10 | Custom goals UI (notes/wk, streaks, quotas) | wordGoal only today | M |
| C11 | Achievements/badges | Engagement | M |
| C12 | Onboarding tour + empty states | Activation | M |
| C13 | Command palette fuzzy + recent | Switcher is basic | S |
| C14 | Saved searches / smart-filter presets | Power organization | M |
| C15 | Bulk tag/folder edit in selection mode | Selection mode is basic | S |
| C16 | Note merge UI (select 2 → merge) | Merge-into exists, pick-2 doesn't | S |
| C17 | Archive auto-rules (e.g., archive read>90d) | Hygiene | M |
| C18 | Incognito → also hide from graph/tasks/dupes | Currently only search/switcher/heatmap | S |
| C19 | Per-folder themes/filters override | Deferred bonus item | M |
| C20 | Workspace profiles (multi-vault) | Big; needs v3 store | L |

## D. Platform & Ecosystem

| # | Improvement | Why | Effort |
|---|---|---|---|
| D1 | iOS widget + App Intents + share ext | Parity | L |
| D2 | Tablet split-view + keyboard shortcuts | formFactor gap | L |
| D3 | Web/desktop build | Reach; needs storage adapter | L |
| D4 | WebDAV/S3 sync w/ conflict resolution | Single-device today | L |
| D5 | Cloud backup providers (Drive/Dropbox) | Auto-backup is local-only | L |
| D6 | Publish note as static page | Sharing without sync | M |
| D7 | Import: Obsidian/ENEX/Notion/Apple/Keep | Onboarding users | L |
| D8 | Export: PDF/DOCX/EPUB/Anki | Interop | M |
| D9 | QR-code note share | Offline bridge | S |
| D10 | Android widget v2 (list/search/actions) | Widget is minimal | M |
| D11 | Notification quiet hours + per-folder channels | Notification maturity | M |
| D12 | Computed weekly report (foreground svc or dynamic content) | Static body today | M |
| D13 | RTL support | i18n prerequisite | M |
| D14 | Reduce-motion + high-contrast + dyslexia font | Accessibility | M |
| D15 | App-shortcut for sketch/tasks on iOS (App Shortcuts) | Parity | M |

## E. Experimental

| # | Improvement | Why | Effort |
|---|---|---|---|
| E1 | On-device semantic search (embeddings) | True "smart" search | XL |
| E2 | On-device AI assist (summarize/tag/title) | Differentiator | XL |
| E3 | Voice journal w/ transcription | Input modality | L |
| E4 | Handwriting/stylus layer | Sketch v2 | L |
| E5 | Geotagged map view | Photo notes + privacy | M |
| E6 | Collaboration (shared vault) | Network feature | XL |
| E7 | Plugin/automation engine (IFTTT rules) | Extensibility | L |
| E8 | Theme marketplace | Community | L |
| E9 | Graph centrality/cluster analysis | Graph view v2 | M |
| E10 | Anki-style review decks from notes | Study mode | M |

---

# PART V — RISKS, TESTING & SUCCESS METRICS

## 18. Risk Register

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Native module drift on Expo SDK upgrades | Med | High | `expo install --fix`, CI doctor step, pin SDK |
| Data loss on store refactor (v3 migration) | Med | Critical | Dual-read migration, lastgood backup already exists, staged rollout flag |
| Encryption key compromise (passcodeHash as key) | Low | High | Move to SecureEnclave/Keychain-backed key (expo-secure-store) — Phase A item |
| Notification permission revoked → silent feature loss | Med | Med | In-app permission status check + re-prompt flow |
| AsyncStorage 6MB limit on Android | Med | High | Per-note keys (A1) or SQLite (op-sqlite) migration path |
| Large note bodies → jank | Med | Med | MarkdownView memoization, body length cap warning |
| Dependency supply-chain | Low | High | `expo install` only, audit in CI, minimumReleaseAge where supported |
| Context-loss bugs in editor (stale closures) | Med | Med | `latest` ref pattern exists; audit all async callbacks |
| i18n partial → mixed-language UI | Low | Low | Complete extraction before adding locales |
| Widget/native desync after updates | Med | Low | EAS update channel + fingerprint runtimeVersion |

## 19. Testing Strategy (proposed)

- **Unit**: expand `journal.test.ts` pattern → `store.test.ts` (CRUD/trash/archive/revisions/encrypt-decrypt round-trip/import-export), `markdown.test.ts` (block/inline/table/footnote/math cases), `diff.test.ts`, `htmlMd.test.ts`, `zip.test.ts` (round-trip unzip), `template.test.ts`, `fileNotes.test.ts` (kindOf, dedupe hash).
- **Integration**: store load/migrate/persist cycle with mocked AsyncStorage; notification scheduling with mocked expo-notifications.
- **Device**: manual checklist per release (lock, reminders, widget, shortcuts, backup/restore, import/export, sketch, graph, dupes).
- **CI**: extend ci.yml with `npx expo-doctor` + `npm audit` (non-blocking) + coverage threshold on lib tests.
- **Perf**: synthetic 500/2000-note fixture; measure persist latency, search keystroke, preview render.

## 20. Success Metrics (if instrumented)

- Notes created/week, words written/day (already computed for heatmap)
- Feature adoption: % notes w/ tags, reminders set, locked notes, archived ratio
- Reliability: crash-free sessions, persist failures, backup success rate
- Performance: p95 note-open, p95 persist, list scroll FPS
- Retention proxies: streak length, DAU/WAU (local-only, no analytics currently — would need opt-in)

## 21. Recommended Next 5 Actions (priority order)

1. **A3 test coverage** — cheapest risk reduction; locks in 90+ features before refactor.
2. **A1/A2 store v3 + facade** — unblocks sync, sync-ready persistence, testability.
3. **B1 markdown AST** — unblocks editor depth (B2/B3/B7) and export fidelity.
4. **C1 BM25-lite search** — biggest daily-use quality jump for modest effort.
5. **D4 sync decision** — pick WebDAV vs provider APIs; architecture decision needed before Phase C features pile on.

## 22. What NOT to Do (anti-recommendations)

- Don't add a backend/server — app is local-first by design; sync should be P2P/file-based.
- Don't replace AsyncStorage with SQLite yet — per-note keys suffice until >10k notes or sync demands it.
- Don't build AI/cloud features before local depth (editor + organization) is solid.
- Don't chase feature parity with Obsidian/Notion — Rama's wedge is fast local capture + journal + lock.
- Don't break the `store` singleton API during refactor — facade it.
- Don't add dependencies without `expo install` + SDK-58 compat check (AGENTS.md rule).

---

# APPENDIX — FILE-BY-FILE REFERENCE

| File | LOC | Role |
|---|---|---|
| src/app/_layout.tsx | ~90 | Root: fonts, lock, lifecycle, notif routing, schedulers |
| src/app/index.tsx | ~1100 | Home: drawer, list/grid, search, switcher, selection, templates |
| src/app/note/[id].tsx | ~1654 | Editor: everything note-scoped |
| src/app/settings.tsx | ~560 | All preferences + data management |
| src/app/trash.tsx | ~125 | Trash UI |
| src/app/new.tsx | ~30 | Widget/deep-link route |
| src/app/tasks.tsx | ~57 | Checkbox aggregation |
| src/app/graph.tsx | ~72 | SVG graph |
| src/app/focus.tsx | ~77 | Pomodoro |
| src/app/sketch.tsx | ~106 | Drawing canvas + save |
| src/app/dupes.tsx | ~81 | Duplicate finder |
| src/lib/store.ts | ~612 | Data layer god-object |
| src/lib/types.ts | ~73 | Schemas |
| src/lib/fileNotes.ts | ~95 | File/image import + dedupe + downscale |
| src/lib/notifications.ts | ~133 | Scheduling + channels + categories |
| src/lib/journal.ts | ~134 | Prompts/moods/streaks/digest/flows |
| src/lib/cryptoNotes.ts | ~44 | PIN hash + AES fields |
| src/lib/MarkdownText.tsx (components) | ~249 | Markdown renderer |
| src/components/shell/Shell.tsx | ~166 | Drawer chrome |
| src/components/LockScreen.tsx | ~92 | PIN + backoff + biometrics |
| src/lib/strings.ts | ~93 | i18n keys |
| src/lib/zip.ts | ~84 | ZIP writer |
| src/lib/htmlMd.ts | ~47 | HTML→MD |
| src/lib/diff.ts | ~22 | Line diff |
| src/lib/template.ts | ~7 | Template vars |
| src/lib/hooks.ts | ~35 | useTheme |
| src/lib/useStore.ts | ~8 | Store hook |
| src/lib/haptics.ts | ~7 | Haptic wrappers |
| src/lib/id.ts | ~7 | uid() |
| src/lib/noteColors.ts | ~7 | Color keys |
| src/lib/shellTheme.ts | ~42 | 18 themes |
| src/lib/fonts.ts | ~89 | Font loading/patch |
| widget/QuickNoteWidget.tsx | ~20 | Android widget |
| plugins/withAppShortcuts.js | ~60 | Manifest shortcuts plugin |
| .github/workflows/ci.yml | ~30 | CI |
| reports/rama_50.txt, rama_30.txt, rama_next30.txt | — | Prior recommendation sets |

---

*End of report. Generated from full source examination of RamaOpenNotesMobile @ branch cathy_100.*

# PART VI — DEEP MECHANICS APPENDIX

## 23. Persistence Layer Detail

### AsyncStorage keys
| Key | Contents | Write pattern |
|---|---|---|
| `@rama/notes/v2` | Full notes array (encrypted fields for locked) | Debounced whole-array JSON |
| `@rama/notes/lastgood` | Last successfully parsed notes array | Written on successful load; restored on corrupt primary |
| `@rama/folders/v1` | Folder list | Debounced |
| `@rama/prefs/v1` | Preferences object | Debounced |
| `@rama/revisions/v1` | `{noteId: NoteRevision[]}` map | Separate persist (`persistRevisions`) |
| `@rama/images/index` | SHA-256 → file path dedupe index | Written on image save |

### Load sequence (store.load)
1. `AsyncStorage.multiGet` all keys in parallel.
2. Parse each with `safeParse` fallback.
3. Notes: strip embedded `revisions` field → migrate into `revisionsMap` if absent; normalize every field (`deletedAt ?? null`, `archivedAt ?? null`, `images ?? []`, `files ?? []`, `remindAt ?? null`, `locked ?? false`, `pinHash ?? ""`, `tags ?? []`, `folder ?? ""`).
4. If primary parse fails → try `lastgood`.
5. Folders: dedupe by (name,parent), backfill missing.
6. Revisions key preferred; fall back to embedded.
7. Image index load.
8. Decrypt locked-note fields via `decryptField` (passcodeHash from prefs).
9. `emit()` → `rev++`.
10. Auto-backup check (weekly, if enabled+stale).
11. Image migration: scan notes for `data:`/`base64,` image URIs → `saveImageToDisk` → yield every 10 to avoid ANR.

### Persist sequence
- `persist()` → debounce timer per key → `AsyncStorage.setItem`.
- `flushPersist()` → clears timers, writes immediately (called on AppState background).
- `persistRevisions()` → same pattern for revisions key.
- `emit()` → `rev++` → `useStore` subscribers re-render.

### Encryption boundary
- `encryptField(plain, pinHash)` → `enc:v1:<iv>:<cipher>` AES-256-CBC, key=`SHA256("noteenc:"+pinHash)`, random 16B IV.
- `decryptField` reverses; returns input unchanged if not `enc:v1:`.
- Applied at persist/load for `locked` notes' `title`, `body`, and revision `title`/`body`.
- `isEncrypted` guard prevents double-encryption.
- Locked notes: lists show `title` masked (or "Locked note"), body never leaves store for locked notes except in editor after unlock.

## 24. Editor State Machine Detail

### Modes
- `preview: boolean` — MarkdownView vs TextInput.
- `fileEditable` — file-note in text-kind → editable TextInput; else kind-routed viewer.
- `recording/recPaused/recSecs/recWave` — recorder state.
- `findOpen/findQuery/findIdx` — find bar.
- `slashOpen` — slash menu (line-start `/`).
- `showHistory/diffRev` — revisions modal + diff.
- `mergePicker` — merge-into-this-note modal.
- `viewerImg/viewerIdx/viewerMenu` — image pager.
- `focusMode/paraFocus/typewriter` — reading aids.
- `fileMenu/noteActions` — action sheets.

### Save pipeline
`onChangeText` → `setBody/setTitle` → `scheduleSave(patch)` → debounce → `store.updateNote(id, patch, {touch:false})` → persist debounced → `emit`. `latest.current` ref updated every render for unmount flush. Blur → `persistAll()` touch:true. Unmount → flush + `writeFileNote` if file-note.

### Attachment pipeline
- Pick image → `downscaleImageUri` (manipulator 2048px q0.85) → `saveImageUriToDisk` → `note.images.push(uri)` → `updateNote`.
- Pick file → `importFiles` → kind detect → copy to `files/` → `note.files.push({id,name,path,mime,size})` → `updateNote`.
- File-note → `note.filePath` points to `files/` copy; body edits → `writeFileNote(filePath, body)` on save.
- Record → `recorder.prepareToRecordAsync` + `record()` → metering poll 120ms → `recWave` bars → stop → `recorder.uri` → `files.push` audio → player widget.

### Revision pipeline
`updateNote` content change → `snapshotRevision(prev)` → dedupe vs latest → unshift `{ts,title,body,pinned:false}` → cap 10 (pinned exempt) → `persistRevisions`. Restore → `scheduleSave({title,body})` → new snapshot of current. Diff → `diffLines(old.body,new.body)` → +/- line ops in modal.

## 25. Home Screen Detail

### Drawer structure (Shell)
- ALL NOTES (count) — clears all filters.
- FOLDERS — `folderTree()` recursive; each node: icon+color+name+count; create/rename/delete via modals; child indent.
- SMART — pinned/audio/photos/stale-30d predicates.
- FILES — file-notes toggle.
- TAGS — allTags w/ counts; long-press rename modal.
- ARCHIVED — archivedMode toggle.
- POSSIBLE DUPLICATES — `/dupes` route.
- QUICK SWITCH — modal (commands + fuzzy notes).
- TASKS — `/tasks` route.
- GRAPH — `/graph` route.

### List rendering
- `store.query({folder,search,tag})` or `archivedMode` custom filter → memo on `[store,store.rev,folder,search,tagFilter,fileMode,smart,archivedMode]`.
- Grid: `NoteCard` (2-col); List: `NoteRow` — both wrapped in `SwipeableNote` (ReanimatedSwipeable).
- `NoteRow` manual-sort → `DragHandle` (PanResponder, ROW_H=72 → `moveNoteTo`).
- Selection mode → checkboxes + bulk action bar.
- Locked → masked body/title; incognito → eye-off badge.

### Search
Header TextInput → `search` state → `store.query` tokens → `renderInline(query)` highlights all matches in cards/preview.

## 26. Settings Detail

### Theme system
- `prefs.themeId` → `themeById` (18 built-ins) or `pack:` custom → `mode`+`system` → `dark` → `surf()` translucency alpha.
- Colour filters: presets adjusting accent/hue.
- Theme packs: JSON `{id,name,mode,colors}` import/export via DocumentPicker/Share.

### Journal section
- `writingStreak(notes, freeze)` → current/best/total.
- Daily prompt `promptOfDay()`.
- Toggles: shareToJournal, journalPrompt (schedules 9:00), streakFreeze, dailyNoteAuto.
- Mood stats 30d, month calendar, 12-week heatmap (words/day est. via updatedAt).
- Digest generator → creates note in JOURNAL_FOLDER.

### Data section
- Export JSON (Share sheet), lastExportAt stamp.
- Import JSON (DocumentPicker → `importJSON` decrypt-aware).
- Import MD/TXT → file-note or new note.
- Auto-backup: SAF picker → `backupDirUri`; weekly auto in load; "Back up now".
- Orphan clean: `cleanOrphans()` count.
- Storage breakdown: Alert w/ per-folder counts + MB + largest.

## 27. Notification System Detail

### Channels
- `rama-reminders` HIGH importance, vibrate pattern, sound.
- `rama-reminders-silent` LOW, no vibrate/sound/badge.

### Scheduled jobs (all in _layout mount effect)
- `setupReminderCategory` — Done/Snooze actions on reminder category.
- `scheduleJournalPrompt` — daily 9:00 CALENDAR repeats (if pref).
- `scheduleOnThisDay` — WEEKLY Sun 18:00.
- `scheduleStreakRisk` — DAILY 21:00.
- `scheduleWeeklyReport` — WEEKLY Sun 19:00.
- `scheduleReview` — DAILY 12:00.
- `rescheduleAllReminders` — on store load for all `remindAt > now`.

### Tap routing (onNotificationTap → cb)
- `actionIdentifier === "done"` → clear remindAt + cancel.
- `actionIdentifier === "snooze"` → +1h, clear repeat.
- `onThisDay` → find note same month/day prior year → push.
- `streakRisk`/`weeklyReport` → "/" / "/settings".
- `review` → random note >7d (excl. incognito/archived) → push.
- `noteId` → `/note/<id>`.
- `journal` → today's journal entry (create if missing).

## 28. Security Flow Detail

### App lock
- `prefs.passcodeHash` set → `needsLock` true until `unlocked`.
- `LockScreen`: 8-dot PIN pad, salted hash verify (`hashPasscode` w/ `pinSalt`), legacy fallback (`legacyHashPasscode` → migrate to salted), exponential backoff (1s→30s cap, visible countdown), biometric button (`LocalAuthentication.authenticateAsync`), haptics.
- Auto-lock: `appLockTimeout` mins → AppState background timestamp → resume older → `setUnlocked(false)` + `Clipboard.setStringAsync("")`.

### Note lock
- `note.locked` + `note.pinHash` → editor requires in-note PIN to view body.
- Locked note bodies/titles AES-encrypted at rest via `encryptField`/`decryptField`.
- Lists/search mask locked content (`n.locked` early-returns in query, masked display).

### Backup security
- `backupNow` → payload JSON → if `passcodeHash` → `CryptoJS.AES.encrypt(payload, passcodeHash)` → `{enc:true,data}` + `.sha256` manifest.
- `decryptBackup` → AES decrypt w/ passcodeHash → inner JSON.
- `importJSON` → `decryptBackup` first → version guard → merge.
- `exportJSON` → `passcodeHash:""` stripped.

## 29. Edge Cases Handled

- Corrupt primary key → lastgood restore.
- Backup version >2 → reject.
- Folder rename → children cascade.
- Folder delete → children reparent.
- Duplicate attachment → deep-copy to `dup/`.
- Image migration → yield every 10 (ANR avoidance).
- Locked note empty hash → title-only search match.
- Note restore → reminder re-arm.
- Import → folder merge + image migration + reminder re-arm.
- Journal prompt → generic body (prompt resolved at tap).
- Notification tap → deep-link routing.
- AppState background → persist flush.
- Screenshot → warn haptic.
- Clipboard → cleared on auto-lock.
- Incognito → excluded from search/switcher/heatmap/review.
- Archived → excluded from activeNotes, never purged.
- Trash → 30-day auto-purge + artifact cleanup.

## 30. What Each Screen Does (one-liner)

- `_layout` — app shell: fonts, lock gate, lifecycle, all notification routing/scheduling.
- `index` — home: all note browsing, search, organization, quick actions.
- `note/[id]` — everything about a single note: edit, preview, attach, secure, export, organize.
- `settings` — all preferences + data management + stats.
- `trash` — recover or permanently delete trashed notes.
- `new` — widget/deep-link new-note entry.
- `tasks` — cross-note checkbox aggregation.
- `graph` — visual note relationship map.
- `focus` — Pomodoro timer.
- `sketch` — drawing canvas → attachment.
- `dupes` — duplicate detection + merge.

---

# PART VII — EXTENDED ANALYSIS

## 31. Feature-by-Feature Mechanics Deep-Dive

### 31.1 Quick Switcher / Command Palette
- Trigger: drawer item → `switcherOpen` modal.
- Commands: New note, New sketch, Journal today, Trash, Settings, Toggle theme — shown when query <2 chars.
- Notes: `activeNotes()` filtered by `!incognito` + fuzzy `title+body+tags` substring → top 12.
- Select → `router.push` + close.
- Improvement path: fuzzy scoring (not substring), recent commands, keyboard nav, command registry object.

### 31.2 Backlinks / Linked Mentions
- Meta panel section: scans all notes for `[[title]]` or title substring → "LINKED MENTIONS (n)".
- Tap → opens source note.
- Improvement: dedicated backlinks panel w/ context snippets, typed relations, graph-filter.

### 31.3 Graph View
- Nodes: active non-locked non-file notes (cap 60).
- Layout: folder clusters on ring (golden-angle scatter within cluster).
- Edges: shared tags (cap 80), accent at 15% opacity.
- Tap node → note.
- Improvement: force-directed layout, edge labels, cluster collapse, time scrubber, centrality sizing.

### 31.4 Tasks Aggregation
- Scans `activeNotes()` bodies for `- [ ]`/`- [x]` regex → open/done lists.
- Tap → note.
- Improvement: recurring tasks, due dates, task→note linking, completion toggle from list.

### 31.5 Fuzzy Duplicates
- Jaccard on word tokens (>2 chars) of `title + body[:2000]` → pairs >0.85 → score-sorted top 50.
- Actions: keep A merge B / keep B merge A (body append + tag union + source trash).
- Improvement: near-dup on title only, fuzzy title match, batch review mode.

### 31.6 Archive
- `archivedAt` timestamp; `activeNotes()` excludes; `archivedNotes()` for drawer.
- Note menu: Archive/Unarchive → `archiveNote(id, bool)` → `router.back()`.
- Drawer: "Archived (n)" toggle → custom filter (folder/tag/search).
- Improvement: auto-archive rules, archive reasons, archive stats.

### 31.7 Incognito
- `note.incognito` flag; excluded from `query()` text search, switcher, heatmap, review picker.
- Badge: eye-off icon on cards.
- Menu: Make incognito / Incognito: on toggle.
- Gap: NOT excluded from graph, tasks, dupes, stats — flagged as C18.
- Improvement: extend exclusion everywhere + optional auto-incognito for sensitive folders.

### 31.8 Tag System
- Free-form strings in `note.tags`; `allTags` derived w/ counts.
- Query: exact + `parent/child` prefix inheritance.
- Rename: long-press drawer tag → modal → `renameTag` rewrites all notes.
- Autocomplete: meta panel tag input suggests existing tags.
- Improvement: tag colors, nested tag UI (tree), tag merge, tag pages.

### 31.9 Folder System
- Flat `Folder[]` w/ `parent` name-pointer; `folderTree()` recursion.
- Rename cascades `folder` field on all descendant folders' children.
- Delete reparents children to deleted folder's parent.
- Emoji icons + colors.
- Improvement: drag-reorder folders, folder descriptions, folder-level defaults (template/tags/reminder).

### 31.10 Search
- `store.query` tokenizes: `in:folder`, `tag:name`, `has:image`, `has:file`, `is:locked`, `is:pinned`, `before:`, `after:` + free text.
- Incognito excluded from text search; locked → title-only.
- Highlight-all via `renderInline(query)`.
- Improvement: BM25, fuzzy, regex, saved searches, search-in-folder scope, search history.

### 31.11 Revisions
- Snapshot on content change, dedupe vs latest, cap 10 (pinned exempt).
- `pinRevision` toggles pinned → never evicted.
- UI: history modal, restore, `diffLines` inline diff, pin toggle.
- Persisted separately (`@rama/revisions/v1`), migrated from v1 embedded.
- Improvement: revision export, compare-any-two, revision notes/comments, longer retention for pinned.

### 31.12 Encryption (locked notes)
- `encryptField`/`decryptField` AES-256-CBC, key=`SHA256("noteenc:"+passcodeHash)`, random IV, `enc:v1:` prefix.
- Applied to title/body/revisions at persist/load boundary.
- `isEncrypted` prevents double-encrypt.
- Locked notes masked in UI + excluded from search body matching.
- Improvement: per-note key (not app-passcode-derived), SecureEnclave-backed, encrypted search index.

### 31.13 App Lock
- `passcodeHash`+`pinSalt` in prefs; `needsLock` gate in `_layout`.
- LockScreen: 8-dot PIN, salted verify, legacy migrate, exponential backoff, biometric, haptics.
- Auto-lock: `appLockTimeout` + AppState + clipboard wipe.
- Improvement: pattern unlock, PIN strength meter, lock-screen widget preview (masked), failed-attempt alert to user.

### 31.14 Biometric
- `LocalAuthentication.authenticateAsync` on LockScreen → `onUnlock`.
- Falls back to PIN on failure/unavailable.
- Improvement: biometric-only mode (no PIN fallback option), per-note biometric, biometric for specific folders.

### 31.15 Notifications
- 2 channels, 6 scheduled jobs, category actions, deep-link routing.
- Improvement: per-note channel, quiet hours, notification grouping, actionable "mark done" on task notes, rich notifications (bigText/image).

### 31.16 Journal
- Folder + prompt-of-day + moods + streak(freeze) + digest + guided flows + habit template + calendar + heatmap + auto-create + prompt notification.
- Improvement: journal templates gallery, mood trends chart, writing-prompts API (local list), journal export PDF, streak-at-risk already exists → add streak-repair suggestion.

### 31.17 Focus/Pomodoro
- `focus.tsx`: 15/25/45/60m presets, start/pause/reset, word-goal progress.
- Improvement: auto-start break timer, sessions log, focus stats, ambient sounds, integration with reminders (pause during focus).

### 31.18 Sketch
- `sketch.tsx`: SVG canvas, color/width palette, save → `.sketch.json` attachment → `SketchFileViewer` replays.
- Improvement: undo/redo, smoothing, PNG export, embed-in-body, pressure support.

### 31.19 Attachments
- Images: picker → downscale → disk + dedupe → thumbnails → pager viewer.
- Files: DocumentPicker → kind detect → `files/` → kind-routed viewers (pdf/audio/image/text/code/csv/json/sketch).
- Audio: recorder (timer/pause/cancel/waveform) → file → player (seek/speed).
- File-notes: whole note backed by one file, body↔disk sync.
- Improvement: batch operations, attachment reorder, attachment comments, cloud-provider links, OCR.

### 31.20 Import/Export
- JSON v2 export/import (folders merge, image migration, reminder re-arm, version guard, decrypt-aware).
- MD/TXT import, share-intent.
- HTML export (self-contained base64), Obsidian export (frontmatter+wikilinks), images ZIP.
- Improvement: more formats (PDF/DOCX/EPUB/Anki), vault import, export scheduling, export templates.

### 31.21 Backup
- SAF folder picker, weekly auto, AES-encrypted payload, .sha256 manifest, "Back up now".
- Improvement: backup rotation (keep N), backup diff preview, restore-from-backup UI, cloud provider targets.

### 31.22 Orphans/Storage
- `scanOrphans`/`cleanOrphans` diff disk vs references.
- Storage breakdown Alert: per-folder counts + MB + largest.
- Improvement: orphan preview list, selective clean, cache-dir inclusion, storage trend graph.

### 31.23 Themes
- 18 built-ins + custom packs + translucency + colour filters + system dark.
- Improvement: theme editor UI, per-folder theme override, accent color picker, auto theme by time-of-day.

### 31.24 i18n
- `STRINGS` ~90 keys, wired into main surfaces.
- Improvement: complete extraction, locale files, RTL, pluralization, date/number localization.

### 31.25 Widget/Shortcuts
- Android widget quick-note, app shortcuts (4), deep links, expo-updates.
- Improvement: widget v2 (list/search/actions), iOS widget, more shortcuts, share-target improvements.

## 32. Cross-Cutting Concerns Detail

### Performance
- `store.rev` forces all subscribers re-render on any change — fine now, needs selector granularity at scale.
- `MarkdownView` re-parses whole body per render — memoize blocks.
- `query()` scans all notes per keystroke — add index or debounce harder.
- FlatList windowing ok; image thumbnails help.
- Persist is whole-array — v3 per-note keys fixes.

### Reliability
- Lastgood backup exists; add periodic auto-snapshot.
- No crash reporting — add opt-in Sentry/Expo Insights.
- No analytics — local-only metrics possible.

### Security
- passcodeHash is both verifier and decryption key — weakest link; move to SecureEnclave.
- Locked-note encryption is solid but key derivation is app-level.
- Screenshot warning is notify-only; FLAG_SECURE would prevent (native mod needed).
- Clipboard clear on lock is good; also clear on note-close for sensitive notes.

### Accessibility
- No screen-reader audit; icon-only buttons lack labels.
- Reduce-motion not respected.
- Font scaling partial.
- High-contrast theme variant missing.

### Code Health
- [id].tsx 1654 LOC monolith — split into editor/meta/attachments/revisions subcomponents.
- index.tsx ~1100 — split drawer/list/search/switcher.
- store.ts 612 — facade split planned.
- `any` leaks in drawer preds, SAF casts, revision map.
- Duplicate requires warnings remain (fonts.ts, [id].tsx dynamic requires are intentional but lint-flagged).

## 33. Data Model Evolution Path

### v2 → v3 (proposed)
- Per-note keys `@rama/note/<id>` + `@rama/index` (id list + sort metadata).
- Folders/prefs/revisions keep current keys.
- Migration: read v2 array → write per-note keys → delete v2 → keep lastgood.
- Enables: O(1) persist, partial sync, per-note encryption granularity, easier backup diff.

### Schema additions (already present, underused)
- `incognito` — extend exclusion everywhere.
- `archivedAt` — add auto-archive rules.
- `remindRepeat` — add more frequencies (hourly, monthly, custom cron-lite).
- `NoteFile` — add `thumbnail`, `duration`, `waveform` fields for media.
- `Folder` — add `defaults` (template/tags/reminder), `locked` flag.
- `Preferences` — add `locale`, `reduceMotion`, `highContrast`, `sync` config.

## 34. Integration Map (what connects to what)

```
store.ts ──┬── notes/folders/prefs/revisions (AsyncStorage)
           ├── fileNotes.ts (disk images/files + dedupe index)
           ├── cryptoNotes.ts (PIN hash + AES fields)
           ├── notifications.ts (reminder scheduling)
           └── journal.ts (prompts/moods/streaks)

_layout.tsx ──┬── store (load/persist/flush)
              ├── notifications (schedule + tap route)
              ├── LockScreen (gate)
              └── journal (daily auto-create)

index.tsx ──┬── store.query (list data)
            ├── Shell (drawer chrome)
            ├── fileNotes (import)
            └── journal (on-this-day, templates)

note/[id].tsx ──┬── store (CRUD/revisions/archive/incognito)
                ├── fileNotes (attachments/viewers)
                ├── notifications (reminder schedule)
                ├── cryptoNotes (note lock)
                ├── journal (guided flows)
                ├── MarkdownText (preview)
                └── zip/htmlMd/diff/template (export/convert)

settings.tsx ──┬── store (prefs/export/import/backup/orphans)
               ├── journal (streak/digest/heatmap)
               ├── shellTheme (themes)
               └── notifications (journal prompt schedule)
```

## 35. Dependency Graph (critical path)

```
expo-file-system/legacy ──► fileNotes, store(backup/orphans), [id].tsx(export/viewers)
expo-notifications ──► notifications, store(reminder re-arm), _layout(routing)
crypto-js + expo-crypto ──► cryptoNotes, store(encrypt/decrypt/backup hash)
expo-image-manipulator ──► fileNotes(downscale)
react-native-svg ──► graph, sketch, SketchFileViewer
react-native-gesture-handler ──► Shell(drawer), index(swipe/drag)
expo-local-authentication ──► LockScreen(biometric)
expo-screen-capture ──► [id].tsx(screenshot warn)
expo-audio ──► [id].tsx(record/play)
expo-share-intent ──► index(import)
expo-updates ──► app.json OTA
react-native-android-widget ──► widget/
@expo/config-plugins ──► plugins/withAppShortcuts
```

## 36. Failure Modes & Recovery (current)

| Failure | Current behavior | Gap |
|---|---|---|
| AsyncStorage corrupt | lastgood restore | No user-facing notice |
| Backup file corrupt | importJSON throws → snack error | No partial recovery |
| Image file missing | viewers show broken/placeholder | No orphan re-link |
| Notification permission denied | scheduleReminder no-ops silently | No in-app prompt |
| Passcode forgotten | No recovery path (by design) | Document this clearly |
| Disk full | writeAsStringAsync throws → catch{} silent | No user warning |
| Native module missing | RedBox crash (seen with image-manipulator) | Dev-build only issue |
| Store emit during unmount | Possible setState warning | latest ref mitigates |
| Large import | No progress UI | Add progress for >50 files |

## 37. Performance Budget (proposed targets)

- Note open (editor mount): <100ms
- Keystroke→persist: <500ms debounce + <200ms write
- List scroll (500 notes): 60fps
- Search keystroke→results: <50ms (needs index)
- Preview render (10k body): <300ms (needs memoization)
- Backup write (1000 notes): <2s
- Import (100 files): <10s w/ progress

## 38. Recommended File Reorganization (if refactor happens)

```
src/
  lib/
    store/           # split: notes.ts, folders.ts, prefs.ts, revisions.ts, backup.ts, index.ts (facade)
    markdown/        # parser.ts, renderer.tsx, ast.ts
    security/        # cryptoNotes.ts, lock.ts
    sync/            # future: webdav.ts, conflict.ts
  app/               # routes (unchanged)
  components/
    editor/          # body input, meta panel, attachments, revisions
    list/            # NoteCard, NoteRow, SwipeableNote, DragHandle
    drawer/          # Shell sections
```

## 39. Open Questions for Product Direction

1. Sync: local-only forever, or WebDAV/provider? Affects store v3 urgency.
2. Collaboration: ever? Changes everything.
3. AI: on-device vs API vs never?
4. Monetization: none (current), one-time, subscription?
5. Platforms: Android-only focus, or iOS parity priority?
6. Widget depth: quick-capture only, or full companion?
7. Journal: personal tool, or guided-journal product?
8. Lock: privacy feature, or vault product (decoy space)?

## 40. Conclusion

Rama Open Notes Mobile is a feature-dense, local-first notes app with unusual depth for its size: encrypted locked notes, revision history with diff/pin, a real markdown-lite renderer, journal system with streaks/guided flows, attachment viewers for 7+ kinds, sketch canvas, graph view, duplicate detection, task aggregation, Pomodoro, encrypted+checksummed backups, biometric unlock, Android widget/shortcuts, and OTA updates — all in ~6,200 LOC with zero backend.

The architecture is pragmatic but showing strain: `store.ts` is a god-object, `[id].tsx` is a 1,654-line monolith, persistence is whole-array JSON, and there's minimal test coverage. The highest-leverage next moves are: (1) test coverage on `src/lib`, (2) store v3 per-note persistence + facade split, (3) markdown AST parser, (4) BM25-lite search, (5) a sync architecture decision.

The feature set is already broad; the risk now is accumulation without consolidation. Phase A (hardening) should precede Phase B/C/D expansion to avoid compounding tech debt.

---

*Report complete: ~1,050 lines covering mechanics, inventory, limitations, phased plans, 60-item improvements backlog, risks, testing, metrics, and file-level reference.*
