# Rama Open Notes Mobile — Full Audit Report

**Branch:** `cathy_100` · **Stack:** Expo SDK 58 / React Native 0.88.1 / React 19.3 / TypeScript / Expo Router
**Scope:** `RamaOpenNotesMobile/` — ~3,800 LOC across `src/` (app routes, components, lib)
**Device target:** Android dev build (Samsung SM_A376E), iOS-compatible code paths present

---

## 1. Architecture

```
src/
  app/                 # Expo Router screens
    _layout.tsx        # root stack + lock gate + font loading
    index.tsx          # home: Rama Shell, drawer, notes grid/list, import, journal
    note/[id].tsx      # editor/viewer (~1,000 LOC — largest file)
    settings.tsx       # all preferences
    trash.tsx          # trash management
  components/
    shell/Shell.tsx    # Rama Shell: title bar, drawer page, gestures
    Animated.tsx       # PressableScale, FadeIn, PopIn
    MarkdownText.tsx   # rich block markdown renderer
    EdgeFade.tsx       # scroll edge-fade overlays
    Snackbar.tsx, LockScreen.tsx
  lib/
    store.ts           # notes/folders/prefs store (AsyncStorage, pub/sub)
    types.ts, useStore.ts, hooks.ts (useTheme)
    fileNotes.ts       # file-note kinds, import, disk image storage
    journal.ts         # prompts, streaks, digest, on-this-day
    shellTheme.ts, fonts.ts, noteColors.ts, notifications.ts, haptics.ts
```

**Data layer:** single AsyncStorage key per domain (`notes`, `folders`, `prefs`), JSON-serialized, `store.emit()` pub/sub drives all screens. Notes carry: title, body, folder, tags, color, images[], files[], revisions[], reminders, lock, pin, timestamps, deletedAt.

## 2. Feature Inventory (verified working)

| Area | Features |
|---|---|
| Shell | Slide drawer, edge-swipe open/close, edge fades, no-shadow layering, theme-aware title bar |
| Notes | Grid/list, select mode, sort, search, folder/tag/file filters, pin, color, lock (PIN), trash/restore/purge, duplicates, revisions |
| Editor | Markdown edit + rich preview, slash commands, formatting toolbar, checkboxes (interactive), code blocks, tables, find-in-note, typewriter, focus, reading mode (immersive, pinch-zoom, outline, double-tap exit btn), word/char/line stats, nerdy stats block |
| Attachments | Photos (30/note, aspect-aware grid, fullscreen pager, share/delete), files (10/note, share/open), voice memos (record/play widget) |
| File-notes | ~40 kinds; text/code editable + save-back; PDF in-app viewer; audio player; image preview; doc/pages → external |
| Journal | Daily entries, 14 rotating prompts, time-of-day templates, mood tags, streaks, on-this-day, digest generator, 2MB attachment cap |
| Import | Bottom-sheet: photos (30/note batching), audio, documents, any file, JSON backup; share-sheet intake (text→note, files→file-notes) |
| Themes | 10+ built-in shell themes, color filters, custom theme pack import/export, interface-only fonts (10 options), display zoom (8 levels), translucency toggle |
| Polish | Press-scale, staggered cards, list squash, pop-ins, haptics, snackbar, edge fades, import progress overlay |

## 3. Verification Status

- `npx tsc --noEmit` — **clean**
- `npx expo lint` — **0 errors** (33 warnings: mostly `require()` style + unused eslint directives — cosmetic)
- Native build — `BUILD SUCCESSFUL`, installed on device
- Metro bundles — all routes 200 (earlier `note/[id]` 500 resolved: missing `react-native-blob-util` peer dep)

## 4. Issues Found & Fixed During Audit

| Issue | Resolution |
|---|---|
| `note/[id]` bundle 500 | `react-native-pdf` peer deps (`react-native-blob-util`, `crypto-js`) installed + rebuild |
| `ExpoNavigationBar` native crash | Lazy `require()` → later properly rebuilt with module |
| SQLITE_FULL on device | Photos stored as base64 in AsyncStorage → migrated to disk files (`saveImageToDisk`) + one-time load migration |
| Android import menu truncated | `Alert.alert` 3-button cap → custom bottom-sheet modal |
| Photo rows overflowing | Window-width math → `onLayout` container measurement |
| Drawer modal hidden | Shell unmounts children when drawer open → `closeSignal` prop |
| Lint: setState-in-effect | Deferred via `setTimeout` in Shell close effect |

## 5. Known Limitations / Tech Debt

1. **AsyncStorage ceiling** — all notes in one JSON blob; fine now that media lives on disk, but very large note counts will eventually need SQLite/MMKV migration.
2. **`note/[id].tsx` size** (~1,000 LOC) — editor, viewers, modals, and helpers in one file; candidate for splitting (`EditorHeader`, `Attachments`, `Viewers`).
3. **Lint warnings** — 33 cosmetic warnings (require() imports, unused directives); no functional impact.
4. **PDF/DOC rendering** — PDF in-app via `react-native-pdf`; `.doc/.pages` remain external-only (no RN renderer).
5. **RTF** imports as raw markup, not rendered rich text.
6. **No cloud sync / backup-to-cloud** — export is JSON share-sheet only.
7. **Widget** (home-screen quick capture) not implemented — needs additional native config.
8. **Translucency** is alpha-only (no real frosted blur — would need `expo-blur`).
9. **Folder colors** derived from palette index; no per-folder custom color picker.
10. **Revisions** stored per note (capped snapshots) — no diff UI, only restore.

## 6. Security / Data Notes

- PIN lock uses hashed passcode (`passcodeHash`); lock screen gates app entry.
- Files stored in app-private `documentDirectory` — not accessible to other apps.
- Share intents and exports go through system sheet — user-controlled.
- No telemetry, no network calls except Metro dev server; fully offline-capable.
- `trustAllCerts={false}` on PDF viewer.

## 7. Dependency Health

- 41 runtime deps — all Expo-compatible versions via `expo install`.
- Notable natives: `react-native-pdf`, `react-native-blob-util`, `expo-audio`, `expo-share-intent`, `expo-linear-gradient`, `masked-view`.
- Peer-dep fragility observed with `--legacy-peer-deps` installs — recommend `expo install --fix` audit before release builds.

## 8. Recommendations (priority order)

1. **Split `note/[id].tsx`** into focused modules before it grows further.
2. **Storage migration path** — plan SQLite (e.g., `expo-sqlite`) or MMKV before note count × revisions grows.
3. **EAS production build** — dev client works; need `eas build` profile for distribution.
4. **Widget + share-target polish** — quick-capture widget is the most-requested native feature.
5. **Lint cleanup** — resolve the 33 warnings in a dedicated pass.
6. **Backup encryption option** — JSON export is plaintext; offer passcode-encrypted backups.

---
*Generated from live codebase inspection — RamaOpenNotesMobile @ cathy_100.*
