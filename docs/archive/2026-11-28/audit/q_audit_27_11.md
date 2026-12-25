# Rama Open Notes Mobile — Full App Audit

**Audit date:** 2026-11-27  
**Repository root:** `/Users/northiamran/Desktop/code/Rama_open_notes_mobile_2026_north__00`  
**App directory:** `RamaOpenNotesMobile/`  
**Reviewed revision:** working tree at `ecae305` (`cathy_100`), including uncommitted changes  
**Audit type:** source, architecture, security, data-integrity, UX, test, and configuration review  
**Code changes made by this audit:** remediation applied in the working tree; see Section 13

---

## 1. Executive summary

Rama Open Notes is an ambitious, feature-rich, local-first notes application built with Expo SDK 58, React Native 0.88.1, React 19.3, TypeScript, and Expo Router. It already covers note editing, Markdown preview, attachments, audio recording, reminders, folders, tags, revisions, trash, archive, journaling, backups, PIN locks, an Android widget, shortcuts, tasks, a graph, duplicate detection, sketching, and a focus timer.

The implementation has several strong foundations: private local storage, PBKDF2-based PIN hashes, random-IV AES field encryption, backup checksums and ZIP CRCs, a last-good notes copy, restore rollback for store state, safe-area helpers, and useful unit tests for backup and cryptography.

However, the current build is **not release-safe until the critical issues in this report are fixed**. The most serious problems are:

1. The app-lock screen and navigation stack are rendered as flex siblings, so the note UI can remain visible and interactive beside the lock screen.
2. Routes can run before asynchronous store loading finishes, causing cold-start deep links to lose newly created notes or immediately back out of the editor.
3. Editor autosave keeps only the most recent field patch, so rapid edits to different fields can be lost.
4. Persistence clears its dirty queue before writes succeed and does not serialize flush operations, creating silent data-loss and stale-overwrite risks.
5. Image deduplication shares file paths, but deletion does not check other references; deleting one note can delete another note's image.
6. The Trash screen displays locked-note titles and bodies without masking or unlocking them.

The app has good product breadth, but its next phase should prioritize **correctness, privacy boundaries, backup/key management, and automated regression coverage** rather than adding more features.

A subsequent remediation pass fixed the confirmed source defects described below, expanded the library suite from 19 to 169 tests, aligned SDK dependencies, and cleared the production dependency audit. The remaining release gates are native/device verification and the explicitly documented architectural residuals in Section 12; this report does not claim a complete EAS/iOS or production-signing release.

---

## 2. Scope and method

### Reviewed

- All routes under `src/app/`
- Store, persistence, import/export, backup, cryptography, notifications, file handling, journaling, ZIP, Markdown, HTML conversion, and shared hooks/components
- Android widget and app-shortcut config plugin
- `app.json`, `eas.json`, `package.json`, TypeScript and ESLint configuration, and CI workflow
- Existing tests under `src/lib/`
- Current working-tree changes, not only committed `HEAD`

### Validation performed

| Check | Command | Result |
|---|---|---|
| TypeScript | `npx tsc --noEmit` | Pass |
| Lint | `npx expo lint` | Pass with 0 errors and 0 warnings |
| Unit tests | `node --test src/lib/*.test.ts` | 47 passed, 0 failed |
| Expo health | `npx expo-doctor` | 20/20 checks passed |
| Production dependency audit | `npm audit --omit=dev --json` | 0 vulnerabilities |
| Expo config | `npx expo config --type public --json` | Pass |
| Fingerprint generation | `npx @expo/fingerprint fingerprint:generate` | Pass with the scoped `minimatch` override |
| Android production bundle | `npx expo export --platform android` | Pass; 2,200 modules bundled |

### Not performed

- No iOS or Android simulator/device run
- No EAS cloud build
- No accessibility-tree or screen-reader session
- No large-library or low-end-device performance benchmark
- No destructive migration or backup-restore exercise against real user data

Native behavior, layout, notification delivery, recorder cleanup, and deep-link behavior should be verified on physical devices before release.

---

## 3. Application overview

### Stack

- Expo SDK `~58.1.0`
- React Native `0.88.1`
- React `19.3.0`
- TypeScript `~6.0.3`, strict mode
- Expo Router file-based navigation
- Singleton `NoteStore` with a revision counter and React subscription hook
- AsyncStorage JSON blobs plus app-private filesystem storage
- `crypto-js` AES/PBKDF2 and `expo-crypto` SHA-256
- Native integrations for audio, notifications, image/file pickers, local authentication, screen capture, clipboard, sharing, Android widgets, SVG, gestures, and Reanimated

### Main routes

| Route | Responsibility |
|---|---|
| `src/app/_layout.tsx` | Startup, store load, lock gate, app lifecycle, notification routing, ambient notification setup |
| `src/app/index.tsx` | Home, drawer, search, folders, tags, list/grid, selection, share intake, templates, switcher |
| `src/app/note/[id].tsx` | Editor, Markdown preview, attachments, audio, reminders, revisions, locking, export, journal tools |
| `src/app/settings.tsx` | Appearance, journal, privacy, data, backup/restore, PIN settings |
| `src/app/trash.tsx` | Trash list, restore, permanent deletion |
| `src/app/new.tsx` | Widget/deep-link quick capture |
| `src/app/tasks.tsx` | Cross-note checkbox aggregation |
| `src/app/graph.tsx` | Folder-clustered note graph |
| `src/app/focus.tsx` | Pomodoro-style timer and word goal |
| `src/app/sketch.tsx` | SVG sketch capture and attachment creation |
| `src/app/dupes.tsx` | Pairwise duplicate detection and merge |

### Data model

The central `Note` model includes title/body, folder, tags, color, images, file attachments, reminder settings, lock state and per-note PIN hash, pin/archive/trash state, timestamps, optional primary-file fields, and incognito state. Revisions are stored separately by note ID.

### Architectural strengths

- Clear separation between routes, library logic, and reusable components
- Local-first design with no analytics or backend requirement
- Defensive note sanitization in the legacy JSON import path
- Backup manifest schema checks, payload checksum, ZIP CRC validation, and newer-version rejection
- Random IVs for AES field encryption and PBKDF2 with 100,000 iterations for current PIN hashes
- Last-good copy for the notes blob
- Pre-restore store-state snapshot and rollback attempt
- Good feature coverage for a single-device application

---

## 4. Severity definitions

- **Critical:** Direct privacy exposure, likely data loss/corruption, or a broken core security control; fix before any release.
- **High:** Major reliability, confidentiality, or release-blocking defect; fix before broad distribution.
- **Medium:** Material feature, security, performance, or maintainability problem; schedule in the next hardening cycle.
- **Low:** Polish, correctness, or technical-debt issue with limited immediate impact.

“Confirmed” means the defect is established by the current source. “Risk” means the source shows a dangerous pattern but device/runtime verification is still required.

---

## 5. Critical findings

### C1. App lock does not actually gate the navigation stack

**Status:** Confirmed  
**Evidence:** `src/app/_layout.tsx:98-119`, `src/components/LockScreen.tsx:107-112`, `node_modules/@react-navigation/native-stack/src/views/NativeStackView.native.tsx:658-661`

`RootLayout` renders `LockScreen` and `Stack` as siblings inside the same fixed-size container. `LockScreen` uses `flex: 1`; the native stack container also uses `flex: 1`. In the default column flex layout, they can split the available height instead of the lock screen covering the app. The stack remains mounted and interactive.

**Impact:** A user with an app PIN may still see and operate note UI below or beside the lock screen. This defeats the primary app-lock privacy control and can also create a confusing half-sized lock UI.

**Recommendation:** Render either the lock screen or the navigator, not both. Alternatively, use a true absolute-fill modal overlay with a high z-index and explicitly remove the underlying tree from accessibility. Add screenshot and accessibility-tree tests for the locked state.

---

### C2. Cold-start routes can race asynchronous store loading

**Status:** Confirmed by code path; device reproduction still recommended  
**Evidence:** `src/app/_layout.tsx:27-44`, `src/app/_layout.tsx:98-119`, `src/app/new.tsx:7-12`, `src/app/note/[id].tsx:291-294`

The stack is mounted before `store.load()` resolves. The quick-capture route immediately calls `store.createNote()` in its first effect. If the initial AsyncStorage read returns the old notes array after that creation, `load()` replaces `this.notes` and the new note can disappear when pending persistence flushes. The editor also checks `store.note(id)` before loading completes and can immediately call `router.back()` for a valid deep-linked note.

**Impact:** Widget/shortcut cold starts can lose a new note, and notification deep links can fail to open the intended note.

**Recommendation:** Do not mount route screens until startup loading is complete. Preserve the initial deep-link intent and process it after hydration. Add cold-start tests for `/new`, `/note/:id`, `/tasks`, `/sketch`, and `/settings`.

---

### C3. Editor autosave retains only the last field patch

**Status:** Confirmed  
**Evidence:** `src/app/note/[id].tsx:316-320`, with callers such as `src/app/note/[id].tsx:666`, `src/app/note/[id].tsx:679`, and `src/app/note/[id].tsx:986`

Every `scheduleSave(patch)` clears the previous timer and schedules only the newest patch. If the user edits the title and then the body within 400 ms, the body timer replaces the title timer. Unless blur, explicit save, or unmount later calls `persistAll()`, the title change is absent from the store.

**Impact:** Rapid cross-field edits can be lost if the app is killed, crashes, or remains in a state where the final local state is not flushed.

**Recommendation:** Keep a `pendingPatch` ref, merge each incoming patch into it, and flush the combined patch after the debounce. Flush pending editor state on app background as well as blur/unmount. Add a regression test for title-then-body and metadata-then-body edits.

---

### C4. Persistence can silently lose dirty state and allows overlapping flush races

**Status:** Confirmed  
**Evidence:** `src/lib/store.ts:168-199`

`flushPersist()` builds write jobs, then calls `this.dirty.clear()` before `await Promise.all(jobs)`. If any write fails, the dirty markers are already gone and there is no automatic retry or user-visible persistence error. Multiple flushes can also overlap because there is no write queue; an older serialized snapshot can finish after a newer one and overwrite it.

The primary notes blob and last-good copy are separate writes in the same non-atomic batch, so partial success is possible.

**Impact:** Storage failures or overlapping background/manual flushes can leave the app believing data was saved when it was not, or restore an older snapshot after a newer one.

**Recommendation:** Serialize all persistence through one queue, clear only the keys successfully written, retain failed keys for retry, and surface persistent failures to the user. Write a staging snapshot and promote it only after success. Define atomicity/recovery behavior for the last-good copy.

---

### C5. Shared-image deduplication makes deletion unsafe

**Status:** Confirmed  
**Evidence:** `src/lib/fileNotes.ts:67-82`, `src/lib/fileNotes.ts:85-96`, deletion callers in `src/lib/store.ts:367-385`

`saveImageToDisk()` can return the same path for identical images. `deleteNoteArtifacts()` deletes every referenced path without checking whether another note still references it. In addition, the dedupe key is only a SHA-256 of the first 64 KiB of base64 plus total length, not the full content, so different images with the same prefix and length can be incorrectly treated as identical.

**Impact:** Deleting, purging, resetting, or permanently removing one note can break an attachment in another note. Weak dedupe can also associate the wrong image content with a note.

**Recommendation:** Hash the complete byte content, and delete an artifact only after confirming there are no remaining references across notes, revisions/export state where relevant, and primary file fields. Add tests for two notes sharing an image and for prefix-collision resistance.

---

### C6. Trash exposes locked-note titles and bodies

**Status:** Confirmed  
**Evidence:** `src/app/trash.tsx:20-23`, `src/app/trash.tsx:87-114`, decryption on load at `src/lib/store.ts:110-121`

The home screen masks locked notes, but `TrashScreen` uses the raw decrypted `note.title` and `note.body`. There is no locked-note branch and no per-note unlock gate in the Trash row.

**Impact:** Anyone who can open Trash can read the title and first line of every trashed locked note, bypassing the per-note PIN.

**Recommendation:** Apply the same locked-note masking as the home screen. If preview is desired, require the note PIN before displaying content. Add locked and incognito trash cases to UI tests.

---

## 6. High-severity findings

### H1. Changing or rehashing the app PIN can make encrypted backups unreadable

**Status:** Confirmed design defect  
**Evidence:** `src/components/LockScreen.tsx:50-53`, `src/app/_layout.tsx:105-107`, `src/lib/store.ts:251-260`, `src/lib/store.ts:564-576`, `src/app/settings.tsx:689-694`

Legacy encrypted backups use the current `prefs.passcodeHash` as key material. A successful legacy PIN verification can trigger `onRehash`, replacing that hash. Changing the PIN also replaces it, and disabling app lock clears it. Existing backups are not re-encrypted or migrated.

**Impact:** Previously created encrypted backups can become impossible to decrypt after a PIN migration, change, or lock removal.

**Recommendation:** Separate authentication verifiers from backup encryption keys. Store a dedicated backup key in secure device storage, version the key format, and migrate/re-encrypt old backups before changing credentials. At minimum, block credential changes with a clear warning until the user has exported a new backup.

---

### H2. Failed decryption returns ciphertext that can be re-encrypted as note content

**Status:** Confirmed  
**Evidence:** `src/lib/cryptoNotes.ts:74-81`, `src/lib/store.ts:110-121`, `src/lib/store.ts:176-196`

`decryptField()` returns the original `enc:v1:...` string when decryption fails or yields empty plaintext. The store treats that value as ordinary text. A later save serializes it again through `encryptField()`.

**Impact:** A wrong key, corrupted field, or malformed ciphertext can become permanently wrapped ciphertext and render the note unrecoverable after subsequent edits.

**Recommendation:** Return a typed decryption failure or `null`, quarantine the affected note, and never persist a failed-decryption value as plaintext. Offer recovery from a known-good snapshot and preserve the original ciphertext for forensic/retry purposes.

---

### H3. Portable exports include per-note lock key material and plaintext note content

**Status:** Confirmed  
**Evidence:** `src/lib/store.ts:555-561`, `src/lib/store.ts:242-260`, `src/lib/cloudBackup.ts:43-48`, `src/lib/backup.ts:84-94`

Both JSON and ZIP payloads contain full `Note` objects, including `pinHash`. `sanitizePrefs()` removes global credential fields but does not sanitize note-level `pinHash`. ZIP backup encryption is optional and off unless the user supplies a passphrase.

**Impact:** An unencrypted export contains locked-note plaintext and the verifier/key seed needed to decrypt its at-rest fields. Sharing such an export defeats the user's expectation that locked notes remain protected.

**Recommendation:** Define an explicit export security policy. Prefer encrypting locked-note fields with a non-exported key, or omit/transform lock key material with a documented restore procedure. Make encrypted export the default when locked notes exist, and show a clear warning before creating a plaintext backup.

---

### H4. “Encrypted” ZIP backups leave attachment contents and filenames unencrypted

**Status:** Confirmed  
**Evidence:** `src/lib/backup.ts:96-125`

Only `payload.json` is encrypted. `manifest.json` and all files under `attachments/` are written as ordinary ZIP entries. The manifest also exposes attachment names, MIME types, directories, note count, and export time.

**Impact:** Sensitive photos, audio, PDFs, and documents remain readable by anyone who opens the backup ZIP, even when the user selected a backup passphrase.

**Recommendation:** Encrypt the entire archive payload or encrypt each attachment and sensitive manifest field. Use authenticated encryption and verify integrity before materializing files. Update the UI to describe exactly what is and is not encrypted.

---

### H5. ZIP restore bypasses note sanitization and structural limits

**Status:** Confirmed  
**Evidence:** `src/lib/backup.ts:167-195`, `src/lib/backup.ts:208-236`, `src/lib/cloudBackup.ts:143-160`

`parseBackupPayload()` casts incoming notes, folders, and revisions with little validation. `planRestore()` places them directly into the replacement plan. Unlike `store.importJSON()`, this path does not call `sanitizeIncomingNote()` or cap revision/folder structures.

**Impact:** A malformed or hostile backup can introduce missing arrays, invalid timestamps, oversized content, pathological folder relationships, or unbounded revisions, leading to crashes, storage exhaustion, or corrupted state.

**Recommendation:** Use one shared sanitizer for every import path. Validate counts, sizes, IDs, timestamps, URI schemes, folder graph acyclicity, revision ownership, and total uncompressed data before applying a plan.

---

### H6. Backup creation is memory-heavy and can exhaust mobile memory

**Status:** Confirmed by implementation; device threshold testing required  
**Evidence:** `src/lib/cloudBackup.ts:28-40`, `src/lib/cloudBackup.ts:43-105`, `src/lib/zip.ts:56-67`

Every attachment is read into memory as base64 and converted to bytes. All attachment bytes are retained while the payload is built, then `createZip()` allocates another contiguous output buffer and copies all entries into it. There is no streaming, attachment-size limit, or low-memory fallback.

**Impact:** Backups containing large videos or many photos can cause severe jank or an out-of-memory termination, precisely when the user is trying to protect their data.

**Recommendation:** Stream assets to a temporary archive, process one attachment at a time, enforce configurable size/count limits, and fail with a clear actionable message instead of risking an OOM crash.

---

### H7. PBKDF2 runs synchronously on the JavaScript thread

**Status:** Confirmed  
**Evidence:** `src/lib/cryptoNotes.ts:15-23`, `src/components/LockScreen.tsx:41-59`

`hashPasscode()` is declared async but computes PBKDF2 synchronously before returning an already-resolved promise. `verifyPasscode()` does the same for current-format hashes. The lock pad evaluates each candidate length from four through eight digits, potentially creating several expensive computations. Local tests took roughly 1.3 seconds for one hash and 3.4 seconds for a multi-candidate verification on the audit machine.

**Impact:** The PIN UI can freeze on mid-range or low-end phones, especially during repeated attempts and legacy rehash.

**Recommendation:** Move PBKDF2 to a native/background implementation, evaluate only a submitted candidate where possible, and disable duplicate submissions while verification is in flight. Benchmark on physical low-end devices.

---

### H8. Notifications can reveal locked and incognito note titles

**Status:** Confirmed  
**Evidence:** `src/lib/notifications.ts:47-61`, `src/app/_layout.tsx:71-75`

Reminder notifications use `note.title` directly, regardless of `locked` or `incognito`. The “On this day” route also searches all non-trashed notes without excluding locked or incognito entries and can navigate directly to one.

**Impact:** Private note titles can appear on a locked screen or notification shade, and ambient features can surface notes the user marked private.

**Recommendation:** Use generic notification content for locked/incognito notes and apply the same exclusion policy across review, on-this-day, widgets, search, and statistics.

---

### H9. iOS share-extension configuration contains placeholder identifiers

**Status:** Confirmed configuration defect; EAS build not run  
**Evidence:** `app.json:78-93`

The iOS app extension uses `"bundleIdentifier": "undefined.share-extension"` and app group `"group.undefined"`. No real iOS bundle identifier is defined in `app.json`.

**Impact:** iOS sharing/build configuration is incomplete and may fail provisioning or fail to share data between the app and extension.

**Recommendation:** Replace placeholders with the real application and extension identifiers, configure matching entitlements/app groups, and run an EAS iOS development build plus a real share-sheet test.

---

### H10. Archived-mode search bypasses locked/incognito search protections

**Status:** Confirmed  
**Evidence:** `src/app/index.tsx:122-130`, compare `src/lib/store.ts:519-528`

Normal search excludes incognito notes and limits locked notes to title matching. Archived mode constructs its own filter by concatenating `title + body` and applying a raw substring check, bypassing those protections.

**Impact:** Searching archived notes can reveal the existence or content of incognito notes and match locked-note bodies that normal search intentionally hides.

**Recommendation:** Centralize all search behavior in the store and apply identical privacy rules to active, archived, and trashed views.

---

## 7. Medium-severity findings

### M1. “Auto-backup weekly” has no scheduler

**Status:** Confirmed  
**Evidence:** `src/app/settings.tsx:564-566`, `src/lib/store.ts:83-161`, `src/lib/store.ts:242-280`

The toggle writes `autoBackup`, but no startup or background code checks `lastBackupAt` or invokes `backupNow()` automatically. `backupNow()` also does not update `lastBackupAt`.

**Impact:** Users can enable a data-protection feature that never runs.

**Recommendation:** Implement a single startup/background scheduler with stale-time checks, success timestamps, failure reporting, and tests. On iOS, explain that filesystem/SAF automation is platform-limited and provide a reliable alternative.

---

### M2. CI does not run the backup or cryptography tests

**Status:** Confirmed  
**Evidence:** `.github/workflows/ci.yml:11-14`, `package.json:60-67`

The local `npm test` script runs all `src/lib/*.test.ts`, but CI explicitly runs only `journal.test.ts`. The new backup and crypto regression tests are not required checks.

**Impact:** Critical backup and encryption regressions can reach the main branch despite passing local tests.

**Recommendation:** Run `npm test` in CI, add store/editor/privacy tests, and consider coverage thresholds for critical modules.

---

### M3. Expo Doctor reports a missing peer and seven version mismatches

**Status:** Tool-detected  
**Evidence:** `package.json:20-41`; `npx expo-doctor` output

Expo Doctor reported:

- Missing required peer `expo-asset`, required by `expo-audio`
- Expo expected `~58.1.0`, found `58.0.26`
- Patch mismatches for `expo-crypto`, `expo-file-system`, `expo-notifications`, `expo-router`, `expo-sharing`, and `expo-updates`

**Impact:** Native runtime crashes or SDK behavior drift are possible outside Expo Go.

**Recommendation:** Review with `npx expo install --check`, install SDK-compatible versions using Expo tooling, and run device builds. Do not use a forced downgrade as a shortcut.

---

### M4. Production dependency audit reports three moderate findings

**Status:** Tool-detected  
**Evidence:** `npm audit --omit=dev`; Expo dependency at `package.json:20`

All three findings trace through `expo` → `@expo/fingerprint` → `minimatch` and relate to glob-parts denial of service (`GHSA-g3hv-75wg-m249`). The suggested forced fix would install Expo 52, a breaking downgrade.

**Impact:** Build/tooling exposure is moderate; this is not evidence of a runtime exploit in the notes app.

**Recommendation:** Monitor the Expo SDK 58 dependency update and apply a compatible upstream fix when available. Do not run `npm audit fix --force` against this project.

---

### M5. Notification lifecycle is incomplete

**Status:** Confirmed patterns; cold-start behavior requires device verification  
**Evidence:** `src/lib/notifications.ts:47-61`, `src/lib/notifications.ts:138-145`, `src/lib/store.ts:349-353`

The app subscribes only to response-received events and does not explicitly consume an initial/cold-start notification response. `scheduleReminder()` does not check permission, while `store.updateNote()` invokes it without awaiting or catching failures.

**Impact:** A notification tap may fail to route when the app was terminated, and permission/native scheduling errors can become unhandled rejections.

**Recommendation:** Handle the initial notification response after startup, gate scheduling on permission, catch/report scheduling failures, and test terminated-app taps on both platforms.

---

### M6. PIN backoff is memory-only, and per-note PINs reuse the global salt

**Status:** Confirmed  
**Evidence:** `src/components/LockScreen.tsx:20-39`, `src/app/note/[id].tsx:851-860`

The failed-attempt counter and wait timer live only in component refs/state. Remounting or restarting the app resets backoff. New per-note PIN hashes also use `store.prefs.pinSalt`, so the same PIN produces the same verifier/key across notes.

**Impact:** Local attackers can reset delay by restarting, and identical note PINs are correlated across notes.

**Recommendation:** Persist coarse attempt/backoff state securely, reset it only after successful authentication or a defined cooldown, and generate a unique salt per note while preserving legacy verification.

---

### M7. Replace restore leaves old attachments and has incomplete disk rollback

**Status:** Confirmed  
**Evidence:** `src/lib/cloudBackup.ts:148-164`, `src/lib/store.ts:618-648`

Attachments are materialized before the store snapshot is taken. Replace mode cancels reminders and swaps state but does not delete artifacts belonging to the replaced notes. `restoreState()` restores only store data, not filesystem changes.

**Impact:** Replace can leave sensitive or obsolete files on disk, failed restores can leave orphaned newly written files, and a rollback may not fully restore the pre-restore state.

**Recommendation:** Stage restore files in a temporary area, snapshot/reference disk state, commit atomically, and clean superseded artifacts only after successful persistence.

---

### M8. Unreadable attachments are silently preserved as device-local paths in portable backups

**Status:** Confirmed  
**Evidence:** `src/lib/cloudBackup.ts:53-66`, `src/lib/cloudBackup.ts:69-90`

If an asset cannot be read, `assetFor()` returns `null`, and the payload keeps the original local URI. No warning is surfaced.

**Impact:** A backup can appear successful while attachments are missing or broken after restore on another device.

**Recommendation:** Track unreadable assets and show a pre-export summary. Require explicit confirmation or fail the backup when referenced content cannot be packaged.

---

### M9. Duplicate detection is quadratic, and merge cleanup is incomplete

**Status:** Confirmed  
**Evidence:** `src/app/dupes.tsx:25-35`, `src/app/dupes.tsx:42-62`, `src/lib/store.ts:582-601`

Every pair of eligible notes is compared on the JavaScript thread with no note-count cap. Merge copies attachments into `documentDirectory/dup/`, which orphan scanning does not inspect. If an image copy fails, the merged note can retain the source path; purging the source note later breaks the merged attachment.

**Impact:** Large libraries can freeze the duplicate screen, copied files can leak storage, and merges can produce broken attachment references.

**Recommendation:** Use an inverted index or candidate blocking, cap/work-limit the operation, abort merge on copy failure, and manage the `dup/` directory through the same reference/cleanup system as other assets.

---

### M10. HTML export does not restrict link URL schemes

**Status:** Confirmed  
**Evidence:** `src/app/note/[id].tsx:1345-1354`

The HTML exporter escapes text but inserts Markdown link destinations directly into `href`. Schemes such as `javascript:` are not rejected.

**Impact:** Exported HTML opened in a browser can contain active script links, creating risk for recipients of shared/exported notes.

**Recommendation:** Allowlist safe schemes such as `https`, `http`, `mailto`, `tel`, and relative links; reject or render all others as plain text.

---

### M11. Accessibility coverage is minimal

**Status:** Confirmed by source search  
**Evidence:** representative icon-only controls at `src/app/note/[id].tsx:418` and `src/app/settings.tsx:87`; only two accessibility-label occurrences were found across `src/`

Many controls are icon-only `Pressable` components without labels, roles, state, or hints. The app also implements custom zoom/pinch behavior and animations without an evident reduce-motion policy.

**Impact:** Screen-reader, switch-control, motor-impaired, and low-vision users may be unable to operate core flows.

**Recommendation:** Add labels/roles/states to interactive elements, test with VoiceOver/TalkBack, respect dynamic type and reduce motion, and provide a non-gesture alternative for essential actions.

---

### M12. OTA runtime versioning is tied to a static app version

**Status:** Confirmed configuration risk  
**Evidence:** `app.json:5`, `app.json:66-68`

`runtimeVersion.policy` is `appVersion`, while `version` is `1.0.0`. EAS production auto-increments the build number, not the marketing app version.

**Impact:** Native dependency/config changes can be published as OTA updates to builds that do not contain the matching native code.

**Recommendation:** Use Expo's fingerprint runtime-version policy or rigorously bump the app version whenever native code changes.

---

### M13. Recorder cleanup does not explicitly stop an active recording

**Status:** Risk requiring device verification  
**Evidence:** `src/app/note/[id].tsx:178-190`, `src/app/note/[id].tsx:192-234`

Unmount cleanup clears timers but does not call `recorder.stop()` or release recording state.

**Impact:** Leaving the editor during recording may continue microphone capture or lose the temporary recording, depending on native hook cleanup behavior.

**Recommendation:** Explicitly stop/finalize or discard the recording on unmount, and test Android/iOS back, swipe, modal dismissal, app background, and route replacement.

---

### M14. Reminder presets become stale while the editor remains open

**Status:** Confirmed  
**Evidence:** `src/app/note/[id].tsx:58-67`

“In 1 hour,” “Tonight 6 PM,” and “Tomorrow 9 AM” are computed once in a `useMemo([])`.

**Impact:** A long-open editor can schedule an outdated time, including a preset that has already passed.

**Recommendation:** Compute preset timestamps at press time or refresh them when the app returns to active.

---

### M15. Focus timer drifts and pauses with JavaScript suspension

**Status:** Confirmed by implementation  
**Evidence:** `src/app/focus.tsx:34-45`

The timer decrements once per interval tick and does not reconcile against an absolute end timestamp or app lifecycle.

**Impact:** Backgrounding, throttling, or clock changes can make the Pomodoro timer inaccurate.

**Recommendation:** Store an absolute deadline and derive remaining time from the clock on each tick/resume.

---

### M16. Global store subscriptions rerender every consumer on every change

**Status:** Confirmed architectural limitation  
**Evidence:** `src/lib/useStore.ts:4-7`, `src/lib/store.ts:76-81`

Each `useStore()` consumer subscribes to the singleton and force-renders on every emit, including unrelated preference, folder, and note changes.

**Impact:** Large libraries and frequent autosave bursts can cause avoidable work across the root, home, editor, settings, and secondary screens.

**Recommendation:** Introduce selector-based subscriptions or split stores, and benchmark list/search/editor behavior with synthetic libraries of 500, 2,000, and 10,000 notes.

---

## 8. Low-severity findings and technical debt

- **Lint warnings:** Dynamic `require()` imports in `src/app/note/[id].tsx:168,173,1439` and `src/lib/fonts.ts:72`; one unused ESLint disable at `src/app/note/[id].tsx:933`.
- **Large route modules:** Editor, home, settings, and store concentrate many responsibilities, making regression review difficult.
- **Pragmatic typing:** `any` is used in backup parsing, drawer predicates, revision maps, audio status, and several UI callbacks despite strict TypeScript.
- **Partial localization:** `STRINGS` exists, but much of the UI remains hardcoded English.
- **Fixed graph dimensions:** `src/app/graph.tsx:15` uses a fixed 360×480 canvas, limiting small-screen and tablet behavior.
- **Sketch save UX:** No unsaved-change confirmation; repeated Save taps can create duplicate attachments before navigation completes (`src/app/sketch.tsx:63-80`).
- **Sketch size metadata:** Attachment size is set to the number of strokes rather than byte size (`src/app/sketch.tsx:76`).
- **Report drift:** Existing reports describe older test coverage and behavior; this audit should become the current baseline.

---

## 9. Security and privacy positives worth preserving

- No SQL database, remote command execution, or server-side injection surface was found.
- Backup ZIP paths are sanitized with a basename function before writing (`src/lib/cloudBackup.ts:14-17,126`).
- ZIP reader validates CRCs and entry bounds (`src/lib/zip.ts:73-108`).
- Backup schema and payload versions reject newer formats (`src/lib/backup.ts:149-155,186-187`).
- `sanitizePrefs()` strips global passcode material and device-bound backup settings (`src/lib/backup.ts:84-94`).
- Current PIN hashes use PBKDF2-HMAC-SHA256 with a self-describing iteration count.
- AES field encryption uses random IVs.
- Normal task, graph, duplicate, and review flows exclude locked/incognito notes in several places; these rules should be centralized so every screen complies.
- Tests already cover wrong passphrases, checksum mismatches, unsupported versions, merge/replace behavior, and preference sanitization.

---

## 10. Prioritized remediation plan

### P0 — Before any release

1. Fix the global lock layout so the navigator is not mounted/visible/accessible while locked.
2. Gate all routes on completed store hydration and preserve cold-start intents.
3. Merge pending editor autosave patches and flush local editor state on background.
4. Serialize persistence, retain failed dirty keys, retry, and report failures.
5. Make attachment deletion reference-aware and hash full content.
6. Mask locked notes in Trash and audit every secondary screen for the same privacy rule.

### P1 — Data protection and backup hardening

7. Separate authentication hashes from backup encryption keys and migrate existing encrypted backups.
8. Make decryption failure explicit and prevent ciphertext re-encryption.
9. Define and enforce a secure export policy for locked notes.
10. Encrypt attachments and sensitive manifest metadata, not only the payload.
11. Apply one sanitizer and size/graph limits to all import paths.
12. Replace in-memory backup assembly with streaming/staging and clear failure behavior.
13. Move PBKDF2 off the JavaScript thread.
14. Remove private note titles from notifications and unify incognito exclusions.
15. Replace iOS placeholder extension identifiers and validate a real build.

### P2 — Reliability, UX, and maintainability

16. Implement or remove the nonfunctional Auto-backup weekly control.
17. Run the full test suite in CI and add critical regression tests.
18. Align Expo dependencies with SDK 58 and monitor the `minimatch` advisory.
19. Complete notification cold-start and permission error handling.
20. Persist PIN backoff and use per-note salts.
21. Make restore atomic across store and filesystem state.
22. Optimize duplicate detection and attachment cleanup.
23. Restrict HTML export URL schemes.
24. Add accessibility labels, roles, states, dynamic-type support, and reduce-motion support.
25. Adopt fingerprint-based OTA runtime versioning.
26. Benchmark store subscriptions, search, editor preview, and backup creation on real devices.

---

## 11. Recommended regression test matrix

### Unit tests

- Persistence failure retains dirty keys and retries
- Overlapping flush calls cannot restore an older snapshot
- Rapid title/body/metadata autosave preserves every field
- Two notes sharing an image survive deletion of either note
- Full-content image hashing rejects prefix/length collisions
- Wrong-key decryption never persists wrapped ciphertext
- Locked and incognito notes are masked in active, archived, and trash views
- PIN rehash/change/disable preserves or clearly migrates old backup access
- Plain and encrypted exports enforce the documented lock policy
- Encrypted backup attachments and manifest metadata are protected
- Malformed ZIP payloads are rejected before state mutation
- Restore rollback covers both store and filesystem effects
- Folder graphs, revision maps, note counts, and asset sizes are bounded

### Integration tests

- Cold-start widget/new-note deep link with pre-existing storage
- Cold-start notification deep link to a valid note
- App lock shows no underlying UI to pointers or accessibility services
- Editor background/kill within the autosave debounce window
- Notification permission denied, revoked, and re-granted
- Terminated-app notification response routing
- Large backup with photos/audio/video and low available memory
- Merge/replace restore with missing, duplicate, or corrupt attachments

### Device/release checks

- iOS and Android development and production builds
- VoiceOver and TalkBack on core flows
- Dynamic type, reduce motion, high contrast, and small-screen layouts
- Recorder behavior on back, swipe, background, and route replacement
- Real share extension and Android shortcut/widget behavior
- OTA update compatibility across native version changes

---

## 12. Remediation status — 2026-11-28

**Status meanings:** “Fixed” means the confirmed source defect was remediated and the available automated checks pass. “Partially fixed” means the risk was materially reduced but a named residual remains. Native behavior still requires the device/release checks in Section 11 even where the code status is Fixed.

| Finding | Status | Implementation and remaining boundary |
|---|---|---|
| C1 — Lock gate | Fixed | Root layout renders loading, lock, or navigator exclusively; the navigator is not mounted while locked. Locked-note editors likewise render only the lock gate. Pointer and accessibility-tree behavior still need device verification. |
| C2 — Hydration race | Fixed | Routes wait for successful store hydration; quick capture waits/retries; editor redirects wait for hydration; notification routing awaits load. Cold-start device tests remain. |
| C3 — Editor autosave | Fixed | Pending patches are merged, backing text files are included, and pending state flushes on blur, background, and unmount. Router removal and Android hardware Back now await `flushPersist()` before navigation; failed writes keep the editor open. |
| C4 — Persistence races/loss | Fixed on native; web remains best-effort | Writes are serialized, dirty keys are versioned and cleared only after success, failures retry, and a global error banner offers manual retry. Native Android/iOS now replace all five NoteStore values in one SQLite transaction. Web still uses AsyncStorage and cannot atomically update the primary/last-good pair. |
| C5 — Shared attachment deletion | Fixed | Image dedupe hashes complete content; note deletion, trash purge, reset, and editor removal are reference-aware across images, files, and primary-file fields. |
| C6 — Trash privacy | Fixed | Trash masks locked and incognito content instead of rendering raw title/body previews. |
| H1 — PIN/backup key coupling | Fixed | Automatic backups use an independent SecureStore device key. Passcode changes retain previous hashes for legacy backup recovery; credential changes fail explicitly if SecureStore is unavailable. |
| H2 — Ciphertext re-encryption | Fixed | Decryption failures throw; current field encryption is AES-CBC with HMAC-SHA256; legacy v1 remains readable. A failed load is surfaced instead of persisting wrapped ciphertext. |
| H3 — Portable export lock material | Fixed | Locked notes require a backup passphrase; portable payloads strip `locked`, `pinHash`, and `pinSalt` and restore unlocked. |
| H4 — Attachment/manifest encryption | Fixed | Schema 3 authenticates and encrypts the payload, every attachment, and the inner manifest; attachment entry names are opaque and sensitive outer metadata is hidden. |
| H5 — Restore validation | Fixed | All import paths use strict normalization and bounds for notes, folders, revisions, bodies, attachments, URI references, and folder cycles. Orphaned revision owners are rejected and covered by a regression case. |
| H6 — Export/restore memory use | Fixed in source; device-scale test pending | Export uses lazy attachment readers, async streaming ZIP writes, bounded chunks, archive/attachment/count limits, and explicit unreadable-asset failures. Restore now uses bounded random-access ZIP reads and materializes plaintext attachments one at a time rather than loading the complete archive. |
| H7 — PBKDF2 responsiveness | Partially fixed | PBKDF2 yields every 1,024 iterations, uses the correct block index, and duplicate submissions are blocked. Computation still runs on the JavaScript thread rather than a native/background worker. |
| H8 — Notification privacy | Fixed | Locked/incognito reminders use generic content, and ambient/on-this-day/review flows exclude private notes. Delivery and lock-screen rendering remain device checks. |
| H9 — iOS identifiers | Fixed | Bundle ID, share-extension ID, and app group now use `com.ramaopennotes.app` identifiers. Provisioning and real share-sheet behavior require an EAS/device build. |
| H10 — Archived search privacy | Fixed | Search/filter behavior is centralized in the store with consistent locked/incognito rules across active and archived views. |
| M1 — Weekly auto-backup | Fixed | Startup and foreground checks run overdue backups, prevent concurrent runs, and record success/failure state. iOS has a local backup-directory fallback. This is not a guaranteed terminated-app scheduler. |
| M2 — CI coverage | Fixed | CI runs TypeScript, Expo lint, and every `src/lib/*.test.ts`; `npm test` runs the same library suite. |
| M3 — Expo dependency mismatch | Fixed | SDK 58 dependencies were aligned with `npx expo install`; Expo Doctor passes 20/20. |
| M4 — Dependency advisory | Fixed | A scoped override moves only `@expo/fingerprint` to patched `minimatch@11.0.9`; Expo remains SDK 58 and the production audit reports zero vulnerabilities. |
| M5 — Notification lifecycle | Fixed | Permissions/channels are checked before scheduling, failures are contained, and cold-start responses are consumed after hydration. Device taps remain unverified. |
| M6 — PIN backoff/salts | Fixed | Coarse per-scope backoff persists in AsyncStorage, survives restart, has cooldown/lockout bounds, and clears on success. New note locks use independent salts with legacy fallback; unsafe per-note rehash was removed. |
| M7 — Restore disk rollback | Partially fixed | Required attachments are decrypted/written one at a time, pre-commit failures restore store state and delete created files, and obsolete files are removed only after commit. Store and filesystem still cannot commit atomically; post-commit cleanup failures are surfaced. |
| M8 — Unreadable backup assets | Fixed | Export aborts with a specific error instead of preserving device-local paths or claiming a complete backup. |
| M9 — Duplicate scan/merge | Fixed | Candidate indexing and caps bound the scan; merge copying is transactional, failures clean up and make no note changes, and copies use managed `files/` and `images/` directories. |
| M10 — HTML URL schemes | Fixed | Exported links allow only safe schemes and relative references; unsafe schemes are rendered as text. |
| M11 — Accessibility | Partially fixed | Labels, roles, states, hints, alerts/live regions, dynamic reduce-motion behavior, and non-gesture alternatives were added across core flows. No VoiceOver/TalkBack session was performed. |
| M12 — OTA runtime version | Fixed | Runtime version uses fingerprint policy; fingerprint generation succeeds with the patched dependency tree. |
| M13 — Recorder cleanup | Fixed | Unmount explicitly stops the recorder and resets audio mode. Native back/swipe/background behavior remains a device check. |
| M14 — Stale reminder presets | Fixed | Preset timestamps are computed when pressed and selection state is tracked explicitly. |
| M15 — Focus timer drift | Fixed | The timer uses an absolute deadline and reconciles on ticks/foreground. |
| M16 — Store subscriptions | Partially fixed | Selector subscriptions were added and applied to root lock/text settings, theme, and fonts. Most large screens still subscribe to the whole store, and 500/2,000/10,000-note benchmarks were not run. |
| Low — Lint warnings | Fixed | The stale suppression was removed; the four intentional dynamic imports now have narrow, reason-specific suppressions. Lint reports zero warnings. |
| Low — Graph dimensions | Fixed | Graph layout measures available space and provides text alternatives. |
| Low — Sketch save UX/metadata | Fixed | Unsaved-exit protection, duplicate-save protection, verified writes, byte-size metadata, and reduce-motion/accessibility support were added. |
| Low — Large modules, `any`, localization | Open debt | No broad refactor or localization project was attempted; these remain maintainability items rather than regressions introduced by remediation. |
| Low — Report drift | Fixed | This document now records the remediated baseline and current validation results. |

### Residual release risks

1. **Native/device/EAS coverage remains incomplete:** the Android standalone cold launch was verified on a physical device, but locked-start gating, deep links, notification delivery/taps, recorder cleanup, filesystem rollback, share extension, widgets, layout, accessibility, and iOS/EAS behavior still need further testing.
2. **Web persistence remains non-atomic:** native Android/iOS use one SQLite transaction for all five NoteStore values. Web still uses AsyncStorage, where the primary and last-good notes keys cannot be updated atomically; serialization, fallback loading, retry, and the error banner reduce but do not eliminate that web-only window.
3. **PBKDF2 remains JavaScript-bound:** yielding prevents one long uninterrupted block, but a native/background implementation and low-end-device benchmarks remain desirable.
4. **Restore device ceiling:** restore now performs bounded random-access ZIP reads and materializes plaintext attachments one at a time, but low-memory device behavior with very large archives has not been measured.
5. **Auto-backup scheduling:** backups run on startup/foreground, not at a guaranteed wall-clock time while the app is terminated; platform background execution is the limiting factor.
6. **Selector/performance work is incomplete:** broad screens still rerender on store emits, and synthetic large-library benchmarks remain outstanding.
7. **SecureStore key loss:** loss of the device key makes device-key backups unrecoverable. Users needing portable recovery should create a passphrase-protected export and store it independently.
8. **No real-data migration rehearsal:** legacy backup/note migrations were exercised with fixtures, not destructive copies of real user data.

### Android release delivery verification

- Regenerated the native Android project with `npx expo prebuild --platform android --no-install` so the application ID, namespace, activity, and shortcut/widget configuration consistently use `com.ramaopennotesandroid.app`.
- The first release cold launch exposed a home-screen crash: React Native evaluated the hidden note-actions modal children while `actionNote` was null. Both modal branches now guard the selected note and render nothing when no note is selected.
- Rebuilt the standalone release APK with an embedded Hermes bundle. Package metadata reports version 1.0.0, launchable `MainActivity`, minimum SDK 24, target SDK 36, and APK Signature Scheme v2 verification passes.
- Installed and cold-launched the corrected APK on Galaxy `SM_A376E` with Metro stopped. The home screen rendered, `MainActivity` remained the resumed activity, and the fresh log contained no JavaScript exception, native fatal signal, or script-loading failure.
- Verified non-empty new-note autosave through both the editor header Back button and Android hardware Back. In each case the editor applied current fields, awaited durable persistence, and only then navigated away. Force-stop/cold relaunch and reopening the notes preserved the exact test title/body; the fresh log contained no `usePreventRemove` warning or JavaScript error.
- Delivery copy: `/Users/northiamran/Downloads/RamaOpenNotes-2026-11-28.apk` (134 MB), SHA-256 `b5192303e63158a3d5a47dcf7fe48794515773c74ab6e1fec41b0fdb5a2e7b8c`. The local release is debug-keystore signed for sideload installation, not Play Store production signing. This checksum describes the earlier delivery and must be regenerated after the integrated roadmap build.

## 13. Integrated 20-item roadmap — 2026-11-28

The roadmap was implemented autonomously to the boundary of source-only work. “Implemented” below means the feature is present and covered by the available automated checks; it does not imply a completed physical-device, EAS, store-signing, accessibility, or performance certification.

| # | Roadmap item | Status | Delivered implementation and remaining boundary |
|---|---|---|---|
| 1 | Production release/versioning/signing | Partial | Version 1.1.0, Android versionCode/iOS buildNumber 2026112801, EAS profiles, fingerprint runtime policy, release-config validator, and CI are present. The local APK is sideload/debug-keystore signed; real EAS credentials, Play App Signing, and iOS provisioning were not available. |
| 2 | Transactional note storage | Implemented on native | `src/lib/sqlitePersistence.ts:77` creates metadata/key-value tables; `src/lib/store.ts:245` commits the complete native snapshot through one transaction. A validated one-time AsyncStorage import retains legacy data and records completion. Web remains AsyncStorage-backed; real-device upgrade verification is separate. |
| 3 | Editor lifecycle regression tests | Partial | `src/lib/autosave.test.ts` covers merged patches, cancellation, stale results, and flush behavior. Full Expo Router gesture/navigation integration tests were not added. |
| 4 | EAS/physical-device matrix | Partial | One connected Android device is used for the integrated upgrade and cold-launch checks. EAS builds, iOS hardware, multiple Android versions, and tablet matrices remain external work. |
| 5 | Real-data migration/restore rehearsal | Partial | Fixture tests cover complete, incomplete, interrupted, and unsupported-schema migrations plus restore normalization. The connected-device upgrade checks visible preservation, but no destructive rehearsal on a copy of the full real library was performed. |
| 6 | Storage-failure recovery UX | Implemented | Failed writes remain dirty, persistence errors are surfaced, retry is available, and diagnostics record only redacted operation codes. Native failure injection on a physical device remains. |
| 7 | Native/background PIN hashing | Partial | PBKDF2 yields cooperatively, stale verification results are fenced, and persisted backoff limits repeated attempts. Hashing still runs in JavaScript; no native/Keystore-backed derivation was added. |
| 8 | Streaming/bounded backup restore | Implemented in source | ZIP restore uses random-access reads and bounded entries; plaintext attachments are materialized one at a time. Large/low-memory device testing remains. |
| 9 | Reliable scheduled background backups | Partial | BackgroundTask/TaskManager registration and overdue-backup policy are implemented. Android/iOS control execution timing, so exact terminated-app delivery cannot be guaranteed. |
| 10 | Large-library performance | Partial | Ranked token search, bounded duplicate candidate scans, selector subscriptions, and bounded diagnostics reduce hot paths. No 500/2,000/10,000-note benchmark or device FPS/jank profile was completed. |
| 11 | Accessibility | Partial | Labels, roles, selected/expanded/busy states, modal semantics, larger targets, high contrast, and non-gesture reading controls were added, especially in `src/app/note/[id].tsx:681`. TalkBack/VoiceOver focus order and device text-scale sessions remain. |
| 12 | Native/background integration hardening | Partial | Recorder cleanup, share-intake limits, widget/shortcut package alignment, quick-capture helpers, and notification lifecycle handling are present. Real share-extension, widget, shortcut, recorder, and terminated-app notification sessions remain. |
| 13 | Privacy-preserving diagnostics | Implemented | `src/lib/diagnostics.ts:4` defines a bounded 24-hour in-memory ring, strict operation/component/message allowlists, redacted stacks, and sanitized export metadata. No note text, paths, URLs, or credentials are recorded. |
| 14 | Inline Android widget capture | Not implemented | The widget retains quick actions that open the app. Inline `EditText`/`RemoteInput` capture requires a native widget-layout/broadcast-receiver change and remains open. |
| 15 | Optional end-to-end encrypted sync | Partial | `src/lib/sync.ts` provides a sync-ready operation/outbox core with deterministic last-write-wins resolution. There is no hosted service, account system, transport, or remote E2EE deployment; local payloads are not a hosted sync promise. |
| 16 | Ranked search, saved searches, filters | Implemented | `src/lib/search.ts:95` supplies Unicode-aware ranking and privacy filters; `src/app/index.tsx:1097` adds saved searches; folder/tag/archive/advanced-token filters and deterministic sorting are integrated. |
| 17 | Folder/tag organization and bulk actions | Implemented | Atomic bulk update/tag APIs are in `src/lib/store.ts:447`; home bulk pin/trash/move/archive/color/tag actions use them. Folders still use names rather than stable IDs. |
| 18 | Editor/template/attachment refinements | Implemented | Template expansion, tag normalization, safe URL policy, URI image copy/downscale, attachment lifecycle, revision controls, reading controls, and accessible editor actions are present. Full Markdown AST/nested-list/table fidelity remains open. |
| 19 | Configurable smart review | Partial | Age/word-count thresholds and configurable intervals drive review selection. A persisted review queue, snooze/dismiss history, and weekly report were not added. |
| 20 | Personalization/localization | Partial | Text scale, high contrast, themes, fonts, templates, moods, page colors, and saved searches are available. Full localization, pluralization, and RTL infrastructure remain open. |

### Integrated source validation

- TypeScript strict check: passed.
- Expo lint: passed with zero warnings.
- Library suite: 169/169 tests passed.
- Release configuration validator: passed.
- Public Expo config: version 1.1.0, Android package `com.ramaopennotesandroid.app`, Android versionCode/iOS buildNumber `2026112801`.
- Production dependency audit: zero vulnerabilities.
- Android release JavaScript bundle: 2,265 modules bundled successfully.
- Source patch: 74 files, 12,049 insertions, 1,550 deletions; clean-base application and byte comparison passed.

The APK/device result and final checksum are recorded in `patches/README.md` and `patches/full_patch_report_2026-11-28.md` after the integrated build completes.

## 14. Final assessment

Rama Open Notes already has a compelling and unusually broad feature set for a local-first mobile notes app. The core product direction is strong, and the existing backup/crypto tests are a good sign that the project is moving toward stronger engineering discipline.

The remediation pass substantially improved those promises in source: lock and hydration gates are exclusive, autosave merges and flushes pending edits, persistence is serialized/retried with visible failures, attachment deletion is reference-aware, private-note masking is consistent, and backup schema 3 protects payloads, attachments, and metadata with authenticated encryption.

The project is now in a materially stronger release-candidate state, but this audit is **not a release sign-off**. Complete the device/EAS matrix in Section 11, rehearse migrations and restores with copied real data, and decide whether the named residuals in Section 12 are acceptable for the intended release.
