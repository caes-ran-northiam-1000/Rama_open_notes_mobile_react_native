# Full corrections and patch report — 2026-11-28

## 1. Scope, base, and provenance

This is a documentation and mechanical diff-generation artifact. It does not modify application source, commit, push, build, install, or use a phone.

- Project parent and Git top level: `/Users/northiamran/Desktop/code/Rama_open_notes_mobile_2026_north__00`
- Application root: `/Users/northiamran/Desktop/code/Rama_open_notes_mobile_2026_north__00/RamaOpenNotesMobile`
- Branch: `cathy_100`
- Actual base HEAD: `ecae3057dd8b6b430e54ae1fd6e07d2b4b623d46` (`chore: local snapshot of pending changes`, 2026-11-23T04:37:58+05:45)
- Source audit: `/Users/northiamran/Desktop/code/Rama_open_notes_mobile_2026_north__00/audit_ammends/q_audit_27_11.md`
- Patch: `/Users/northiamran/Desktop/code/Rama_open_notes_mobile_2026_north__00/patches/corrections_2026-11-28.patch`
- Patch SHA-256: `462354d3abc99c4cf3703ed9c0981dddccb09a4877f6b6c55a14dea00fc3aa2c`
- Patch size: 458,644 bytes
- Patch inventory: 41 unique files; 5,195 insertions; 1,288 deletions; zero duplicate file entries.

The patch contains every tracked application change under the app root relative to the actual HEAD, plus all seven remediation-created untracked source/test files under that root. It was generated mechanically from the working tree with `git diff --relative --binary HEAD -- .` and `git diff --no-index --binary /dev/null <file>` for each untracked file. No source diff was summarized or hand-edited.

The sibling `north/` tree is unrelated and was neither read into the patch nor modified. The existing audit, generated Android tree, `node_modules`, APKs, logs, and this `patches/` directory are excluded.

## 2. Result summary

The remediation addresses all items in the audit status table, but several boundaries remain explicit:

- Persistence writes are serialized and failure-aware, but the primary notes blob and last-good copy are still separate AsyncStorage writes.
- Backup export is streamed and bounded, but restore still reads the complete ZIP into memory.
- PBKDF2 now yields periodically but still executes on the JavaScript thread.
- Store and filesystem restore cannot commit atomically.
- Accessibility and native behavior have source-level corrections but no completed VoiceOver/TalkBack or physical-device session.
- Selector subscriptions exist, but most large screens still subscribe to the whole store and no 500/2,000/10,000-note benchmarks were run.
- Trash masks locked notes, but current source does **not** mask incognito notes. The audit status row claiming both is broader than the verified implementation.
- Physical-device verification and a fresh APK remain pending. No historical APK/cold-launch result is treated as current release verification.

## 3. Validation ledger

### 3.1 Recorded source/tool validation

These results were recorded in the remediation session and audit. Except for `git diff --check`, they were not rerun during this documentation-only pass.

| ID | Command | Recorded result | Scope |
|---|---|---|---|
| V1 | `npx tsc --noEmit` | Pass | TypeScript source validation |
| V2 | `npx expo lint` | Pass; 0 errors, 0 warnings | ESLint/source validation |
| V3 | `node --test src/lib/*.test.ts` | 47/47 passed | Library unit tests |
| V4 | `git diff --check` | Pass; no output | Tracked diff whitespace validation; rerun for this report |
| V6 | `npx expo-doctor` | 20/20 | Dependency/SDK configuration |
| V7 | `npm audit --omit=dev --json` | 0 vulnerabilities | Production dependency audit |
| V8 | `npx expo config --type public --json` | Pass | Resolved Expo configuration |
| V9 | `npx @expo/fingerprint fingerprint:generate` | Pass | Fingerprint/runtime-version tooling |
| V10 | `npx expo export --platform android` | Pass; 2,200 modules bundled | JS bundle export only; not a fresh APK or device test |

The 47 tests comprise 16 backup tests, 4 ZIP tests, 6 journal tests, 6 cryptography tests, 6 notification tests, and 9 PIN-backoff tests.

### 3.2 Artifact validation executed for this report

The patch was validated against a temporary clean export of the actual HEAD, not against the already-modified live tree:

1. `git archive HEAD RamaOpenNotesMobile` was extracted into a temporary directory.
2. From the exported `RamaOpenNotesMobile` directory, `git apply --check corrections_2026-11-28.patch` succeeded.
3. `git apply --numstat` and `git apply --stat` parsed all 41 files.
4. `git apply` succeeded.
5. Every patched file was byte-compared with the corresponding live working-tree file: 0 mismatches.
6. A patch-header audit found 41 file entries, 41 unique paths, and 0 duplicates.
7. `git diff --check` was rerun at the repository root and produced no output.
8. SHA-256 and byte size were recomputed after patch generation.
9. From the live app directory, `git apply --check --cached --directory=RamaOpenNotesMobile ../patches/corrections_2026-11-28.patch` succeeded against the clean Git index, validating the documented nested-repository invocation without changing the working tree.

Authoritative patch stats:

```text
41 files changed, 5195 insertions(+), 1288 deletions(-)
```

Because the Git top level is the project parent, a plain `git apply` invoked inside the live app subdirectory skips app-relative paths. Use `git apply --directory=RamaOpenNotesMobile` there, or run the parent-root equivalent shown in Section 8. The clean-export validation used plain `git apply` because the exported app directory was not inside a parent Git repository.

### 3.3 Pending device/release verification

The following are **not** claimed as passed:

- Physical Android/iOS cold starts through widget, shortcut, `/new`, `/note/:id`, `/tasks`, `/sketch`, and `/settings` routes.
- Terminated-app notification taps, Android 13+ permission/channel behavior, and lock-screen notification rendering.
- Lock-screen pointer exclusion and accessibility-tree behavior.
- VoiceOver/TalkBack, dynamic type, high contrast, reduce motion, and small-screen/tablet matrices.
- Recorder behavior on Android back, swipe-back, modal dismissal, background, and route replacement.
- Real iOS share-extension provisioning/share-sheet behavior and Android shortcut/widget behavior.
- Large backup/restore under low-memory conditions, including video and many-photo libraries.
- Real-data migration rehearsal, SecureStore key-loss behavior, and legacy backup recovery on device.
- 500/2,000/10,000-note search, duplicate-scan, editor, and subscription benchmarks.
- EAS iOS/Android release builds, OTA compatibility across native changes, and a fresh verified APK.

## 4. Detailed remediation findings

Status terms: **Source-fixed** means the confirmed source defect was corrected and available automated checks pass. **Partially fixed** means a named residual remains. **Open debt** means no broad remediation was attempted. Native/device boundaries remain even where source status is fixed.

### 4.1 Critical findings

#### C1 — App lock did not gate the navigation stack

- **Problem:** `LockScreen` and `Stack` were siblings in the same flex container, leaving the navigator mounted, visible, and potentially interactive/accessibility-visible while locked.
- **Correction:** The root now renders exactly one of loading, lock, or navigator. A locked-note editor likewise renders only its `LockScreen`.
- **Key files/symbols:** `src/app/_layout.tsx:117-177` (`needsLock`, exclusive render branches); `src/app/note/[id].tsx:368-374`; `src/components/LockScreen.tsx:155` (`accessibilityViewIsModal`).
- **Validation:** V1, V2, and source inspection. No automated accessibility-tree or pointer-hit test exists.
- **Residual:** Device verification is still required for Android/iOS pointer handling, screen readers, modal presentation, and lock timeout transitions.

#### C2 — Cold-start routes raced asynchronous store loading

- **Problem:** Routes mounted before hydration; quick capture could create a note before an older AsyncStorage read replaced state, and the editor could redirect a valid deep-linked note before load completed.
- **Correction:** `NoteStore` exposes `loaded` and a shared `loadPromise`; the root gates navigation on successful load; quick capture awaits `store.load()`; the editor redirects only after `store.loaded`; notification handling awaits hydration.
- **Key files/symbols:** `src/lib/store.ts:42-69`; `src/app/_layout.tsx:32-52,66-116,141-177`; `src/app/new.tsx:9-19`; `src/app/note/[id].tsx:327-330`.
- **Validation:** V1, V2, and source-path inspection. Cold-start integration tests are pending.
- **Residual:** Real terminated-app/widget/shortcut/notification deep links must be exercised on both platforms.

#### C3 — Editor autosave retained only the last field patch

- **Problem:** Each 400 ms save replaced the previous pending patch, so rapid title/body/metadata edits could be lost.
- **Correction:** `pendingPatch` merges incoming patches; `flushPending()` applies the merged object; latest local fields are flushed on blur/explicit save, app background, and unmount; backing text-file notes are included in the flush path.
- **Key files/symbols:** `src/app/note/[id].tsx:94-118,332-365` (`pendingPatch`, `flushPending`, `persistAll`, `scheduleSave`).
- **Validation:** V1 and V2. The 47-test suite does not include an editor rapid-edit regression test.
- **Residual:** A process kill inside the debounce window remains possible. Backing text-file writes are initiated but not awaited by the editor flush.

#### C4 — Persistence could lose dirty state and overlap flushes

- **Problem:** Dirty keys were cleared before writes completed, failures were silent, and overlapping flushes could persist an older snapshot after a newer one.
- **Correction:** Dirty state is a versioned `Map`; `persistTail` serializes flushes; keys clear only after all jobs succeed and only when their version is unchanged; failures remain dirty, set `persistenceError`, emit, reject, and retry; the root exposes an accessible retry banner.
- **Key files/symbols:** `src/lib/store.ts:43-48,72-73,156-210`; `src/app/_layout.tsx:124-139`.
- **Validation:** V1, V2, and V4. There is no dedicated persistence-failure/race unit test in the current 47-test suite.
- **Residual:** `NOTES_KEY` and `NOTES_BACKUP_KEY` are still separate `AsyncStorage.setItem` calls at `src/lib/store.ts:180-181`; partial success is possible and AsyncStorage offers no multi-key transaction.

#### C5 — Shared-image deduplication made deletion unsafe

- **Problem:** Dedupe hashed only an image prefix/length, and deletion removed paths without checking other notes.
- **Correction:** Image dedupe hashes the complete base64 content; the in-memory index is capped at 500 entries; artifact discovery includes images, files, and primary file paths; deletion accepts retained paths and removes only unreferenced local artifacts.
- **Key files/symbols:** `src/lib/fileNotes.ts:67-100`; `src/lib/store.ts:402-422,654-658`; `src/app/note/[id].tsx:1251,1361`.
- **Validation:** V1, V2, and the backup cleanup-reference regression at `src/lib/backup.test.ts:337`.
- **Residual:** Unmanaged/external files and concurrent filesystem mutations are outside the reference model; deletion behavior still needs device coverage.

#### C6 — Trash exposed locked-note titles and bodies

- **Problem:** Trash rendered decrypted titles/body previews without a locked-note branch.
- **Correction:** `displayTitle()` returns `Locked note`; locked rows replace the body preview with `Unlock after restoring to view contents`.
- **Key files/symbols:** `src/app/trash.tsx:20-21,129-138`.
- **Validation:** V1, V2, and source inspection.
- **Residual:** Current code checks only `note.locked`, not `note.incognito`. Trashed incognito titles/bodies therefore remain visible. This finding is **partially fixed relative to the audit wording** and requires follow-up; no source change was made during this report task.

### 4.2 High-severity findings

#### H1 — PIN changes could make encrypted backups unreadable

- **Problem:** Legacy backup encryption depended on the current global passcode hash; rehash/change/disable could invalidate old backups.
- **Correction:** Automatic backups use an independent SecureStore device key. Credential changes retain the previous hash for legacy recovery; legacy JSON restore tries current and retained historical keys.
- **Key files/symbols:** `src/lib/backupKeys.ts:11-53`; `src/lib/store.ts:223-231,266-280,639-651`.
- **Validation:** V1, V2, and legacy archive coverage at `src/lib/backup.test.ts:222`. SecureStore itself is mocked/no native integration test.
- **Residual:** Loss/reset of SecureStore material makes device-key backups unrecoverable. This is retention/compatibility, not a full re-encryption migration. Credential changes can fail explicitly when SecureStore is unavailable; real-data migration rehearsal remains pending.

#### H2 — Failed decryption returned ciphertext for re-encryption

- **Problem:** Wrong-key/corrupt decryption returned the original `enc:v1` string, which could later be persisted as wrapped ciphertext.
- **Correction:** Current fields use `enc:v2` AES-CBC plus HMAC-SHA256; malformed, wrong-key, tampered, or empty decryptions throw; legacy `enc:v1` remains readable.
- **Key files/symbols:** `src/lib/cryptoNotes.ts:70-113`; `src/lib/store.ts:102-113`.
- **Validation:** `src/lib/cryptoNotes.test.ts:26-51` within V3, plus V1/V2.
- **Residual:** A corrupt locked note fails store loading and reaches the root retry/error UI; there is no per-note quarantine or guided known-good recovery flow.

#### H3 — Portable exports included lock material and plaintext

- **Problem:** JSON/ZIP payloads carried full note objects, including per-note PIN material, and encryption was optional.
- **Correction:** Locked notes require an export passphrase; portable payloads strip `locked`, `pinHash`, and `pinSalt`; restored notes are unlocked; supplied-passphrase JSON uses the authenticated backup envelope.
- **Key files/symbols:** `src/lib/backup.ts:657-671`; `src/lib/store.ts:593-612`.
- **Validation:** `src/lib/backup.test.ts:162` within V3.
- **Residual:** Protection depends on the user supplying and retaining a passphrase. Exports with no locked notes may remain plaintext by policy.

#### H4 — Encrypted ZIP left attachments and manifest metadata exposed

- **Problem:** Only `payload.json` was encrypted; attachment bytes/names and manifest details were readable.
- **Correction:** Schema 3 encrypts/authenticates the payload, each attachment, and the inner manifest. Encrypted attachment entry names are opaque `attachments/<n>.bin`; outer note count is zeroed and exported time is normalized; HMAC contexts separate payload, manifest, and attachment entries.
- **Key files/symbols:** `src/lib/backup.ts:15,60-77,674-753`; `src/lib/backupCrypto.ts:4,50-109`.
- **Validation:** `src/lib/backup.test.ts:189` within V3.
- **Residual:** Minimal outer metadata (format/schema/encryption flag/checksum) remains visible. The cryptographic construction has unit coverage but no independent security review or device-scale test.

#### H5 — ZIP restore bypassed sanitization and structural limits

- **Problem:** Restore cast incoming data with little validation, permitting malformed structures, cycles, oversized content, and unbounded revisions.
- **Correction:** Shared normalization validates notes, folders, preferences, revisions, manifests, ciphertext envelopes, IDs, timestamps, URI/path references, duplicate IDs, folder cycles, orphaned revision owners, counts, and byte limits before state mutation.
- **Key files/symbols:** `src/lib/backup.ts:25-58,316-647,810-882,897-969`.
- **Validation:** `src/lib/backup.test.ts:248,269,291,337` within V3.
- **Residual:** Limits are fixed rather than user-configurable; no fuzzing or low-memory hostile-archive device test was performed. Restore still materializes the full ZIP in memory.

#### H6 — Backup creation was memory-heavy

- **Problem:** All attachments and a contiguous ZIP output were retained in memory.
- **Correction:** Payload collection stores lazy attachment readers; ZIP output is streamed to a temporary file and atomically moved; writes use bounded chunks; archive/attachment/count limits and unreadable-asset failures are explicit.
- **Key files/symbols:** `src/lib/cloudBackup.ts:15,31-135,138-176`; `src/lib/zip.ts:210-220`; `src/lib/backup.ts:741-753`.
- **Validation:** `src/lib/zip.test.ts:17,44` and backup limit/encryption tests within V3.
- **Residual:** Each attachment is read to compute metadata and again while streaming, so peak memory is still proportional to the largest attachment plus cloned note/revision JSON. Restore reads the entire archive at `src/lib/cloudBackup.ts:179-190`. Low-memory device testing remains pending.

#### H7 — PBKDF2 blocked the JavaScript thread

- **Problem:** PBKDF2 ran synchronously despite an async signature.
- **Correction:** PBKDF2-HMAC-SHA256 yields every 1,024 iterations, uses block index 1 correctly, and verification ignores stale candidate results.
- **Key files/symbols:** `src/lib/cryptoNotes.ts:15-35,52-65`; `src/components/LockScreen.tsx:127-142`.
- **Validation:** `src/lib/cryptoNotes.test.ts:6-24` within V3.
- **Residual:** Computation still runs on the JavaScript thread; 4–8 digit candidates can trigger multiple derivations. Native/background execution and low-end device benchmarks remain open.

#### H8 — Notifications exposed private note titles

- **Problem:** Reminder notifications used raw titles; ambient routes could surface locked/incognito notes.
- **Correction:** Locked/incognito reminders use generic title/body; on-this-day/review routing excludes locked/incognito notes; ambient notification sync follows preference toggles.
- **Key files/symbols:** `src/lib/notifications.ts:54-73,142-150`; `src/app/_layout.tsx:85-96`.
- **Validation:** `src/lib/notifications.test.ts:143-200` within V3.
- **Residual:** Actual delivery, lock-screen rendering, and terminated-app taps require device verification.

#### H9 — iOS share-extension identifiers were placeholders

- **Problem:** iOS bundle/share-extension/app-group identifiers were missing or `undefined.*`.
- **Correction:** Configuration now uses `com.ramaopennotes.app`, `com.ramaopennotes.app.share-extension`, and `group.com.ramaopennotes.app`; the obsolete placeholder EAS extension block was removed in favor of the configured share-intent plugin.
- **Key files/symbols:** `app.json:9-15,36-47`.
- **Validation:** V8 and source inspection.
- **Residual:** Apple provisioning, entitlements, EAS iOS build, and real share-sheet behavior are pending.

#### H10 — Archived search bypassed privacy rules

- **Problem:** Archived mode performed its own raw title+body substring search, exposing incognito notes and locked bodies.
- **Correction:** Home uses `store.query({ archived, ... })`; query centralizes incognito exclusion and title-only matching for locked notes across active/archived/trashed selection.
- **Key files/symbols:** `src/lib/store.ts:522-566`; `src/app/index.tsx:142`.
- **Validation:** V1, V2, and source-path inspection.
- **Residual:** Other screens must continue to use the centralized policy; Trash incognito preview remains a verified exception. Large-library search benchmarks were not run.

### 4.3 Medium-severity findings

#### M1 — Weekly auto-backup had no scheduler

- **Problem:** The toggle never invoked backup and `lastBackupAt` was not maintained by `backupNow()`.
- **Correction:** Startup and foreground call `runAutoBackupIfDue()`; it requires loaded state, enabled backup, a directory, and seven-day staleness; concurrent runs are coalesced; success/failure timestamps/errors are recorded. Non-SAF directory paths support a local backup-directory fallback.
- **Key files/symbols:** `src/app/_layout.tsx:34-42,53-65`; `src/lib/store.ts:266-315`.
- **Validation:** V1 and V2; no scheduler unit test.
- **Residual:** This is not a guaranteed terminated-app scheduler. iOS/local-directory behavior and actual weekly execution require device verification.

#### M2 — CI omitted backup/cryptography tests

- **Problem:** CI explicitly ran only the journal test.
- **Correction:** CI runs TypeScript, Expo lint, and every `src/lib/*.test.ts`; `npm test` runs the same suite.
- **Key files/symbols:** `.github/workflows/ci.yml:11-14`; `package.json:67-74`.
- **Validation:** V3 and CI-source inspection.
- **Residual:** No editor/store/navigation integration tests or coverage thresholds were added.

#### M3 — Expo Doctor found dependency mismatches

- **Problem:** Missing `expo-asset` and SDK 58 patch mismatches were reported.
- **Correction:** Dependencies were aligned to SDK 58-compatible versions; `expo-asset` and `expo-secure-store` were added; the lockfile was regenerated.
- **Key files/symbols:** `package.json:20-54`; `package-lock.json`.
- **Validation:** V6 reported 20/20.
- **Residual:** Native builds and device runtime behavior remain pending.

#### M4 — Production audit reported minimatch advisories

- **Problem:** Three moderate findings traced through Expo to `@expo/fingerprint` → `minimatch`.
- **Correction:** A scoped override selects patched `minimatch` `^11.0.1`; the lockfile resolves `11.0.9` at `package-lock.json:8864-8865` without downgrading Expo.
- **Key files/symbols:** `package.json:62-65`; `package-lock.json:8864-8865`.
- **Validation:** V7 reported 0 vulnerabilities.
- **Residual:** Continue monitoring the Expo SDK 58 upstream dependency path; no `npm audit fix --force` was used.

#### M5 — Notification lifecycle was incomplete

- **Problem:** No initial/cold-start response consumption; scheduling lacked permission/channel gating and failure containment.
- **Correction:** Android channels are created before permission checks; channel/permission failures return false; cold-start responses are consumed after hydration; response subscriptions unsubscribe; ambient schedules are synchronized.
- **Key files/symbols:** `src/lib/notifications.ts:16-43,161-178`; `src/app/_layout.tsx:66-116`.
- **Validation:** `src/lib/notifications.test.ts:158,173,201,215` within V3.
- **Residual:** `scheduleReminder()` itself does not catch a native `scheduleNotificationAsync` rejection; the startup rescheduling loop at `src/app/_layout.tsx:38-40` awaits it without a local catch. Device taps and native scheduling failures remain unverified.

#### M6 — PIN backoff was memory-only and per-note salts were reused

- **Problem:** Restarting reset backoff; new per-note locks reused the global salt.
- **Correction:** Versioned coarse backoff persists per global/note scope, serializes writes, enforces cooldown and bounded delay, and resets on success; storage failure falls back to in-memory enforcement. New note locks use `newPinSalt()`; legacy missing salts inherit the previous global salt during passcode change.
- **Key files/symbols:** `src/lib/pinBackoff.ts:1-156`; `src/components/LockScreen.tsx:37-150`; `src/app/note/[id].tsx:937`; `src/lib/store.ts:223-231`.
- **Validation:** All 9 `src/lib/pinBackoff.test.ts` tests within V3.
- **Residual:** AsyncStorage is not secure hardware storage; coarse state can be tampered with on a rooted/compromised device. PBKDF2 remains JS-thread work.

#### M7 — Replace restore left old attachments and incomplete rollback

- **Problem:** Attachments were materialized before snapshot; replace left obsolete files; rollback did not cover filesystem changes.
- **Correction:** Only required attachments are decrypted/written one at a time; paths are tracked before writing; pre-commit failure restores the store snapshot and deletes created files; replace deletes obsolete files only after commit; cleanup/rollback failures are surfaced.
- **Key files/symbols:** `src/lib/cloudBackup.ts:198-291`; `src/lib/store.ts:654-658`.
- **Validation:** V1/V2 and backup replace/cleanup-reference coverage at `src/lib/backup.test.ts:134,337`.
- **Residual:** Store and filesystem still cannot commit atomically. Post-commit cleanup can fail after data has committed; no native filesystem failure-injection test exists.

#### M8 — Unreadable backup assets were silently preserved

- **Problem:** Missing assets became device-local paths in an apparently successful portable backup.
- **Correction:** Asset readers throw typed `unreadable-asset` or `limit-exceeded` errors; portable references cannot remain unresolved.
- **Key files/symbols:** `src/lib/cloudBackup.ts:31-69,88-125`.
- **Validation:** V1/V2 and source inspection; no native missing-asset test.
- **Residual:** Real permission revocation, SAF/provider loss, and low-storage conditions need device testing.

#### M9 — Duplicate scan was quadratic and merge cleanup incomplete

- **Problem:** Every pair was compared without bounds; merge copied into an unmanaged `dup/` directory and could retain broken source references.
- **Correction:** Prefix-filtered candidate indexing caps at 2,000 notes, 5,000 probes, and 50 displayed pairs. Merge copies into managed `files/`/`images/`, verifies copies, tracks created paths, cleans up on failure, and makes no note changes if copying fails.
- **Key files/symbols:** `src/app/dupes.tsx:10-12,34-85,87-148`.
- **Validation:** V1/V2; no duplicate-screen unit/UI test.
- **Residual:** Work remains on the JS thread and capped scans can omit pairs. Large-library/device benchmarks remain pending.

#### M10 — HTML export allowed unsafe URL schemes

- **Problem:** Markdown link destinations were inserted into `href` without scheme validation.
- **Correction:** `noteToHtml()` uses `safeUrl()` for links and images, allowing relative references and `http`, `https`, `mailto`, and `tel`; unsafe schemes render as text and quotes are escaped.
- **Key files/symbols:** `src/app/note/[id].tsx:1438-1455,1468-1473`.
- **Validation:** V1/V2; no HTML-export regression test.
- **Residual:** The in-app Markdown renderer still calls `Linking.openURL(link[2])` directly at `src/components/MarkdownText.tsx:39-50`; `safeUrl()` is currently an export-layer control, not a universal link policy.

#### M11 — Accessibility coverage was minimal

- **Problem:** Icon-only controls lacked labels/roles/states; custom animation and gesture flows lacked alternatives.
- **Correction:** Labels, roles, states, hints, alerts/live regions, modal semantics, radio groups, timer semantics, non-gesture sketch actions, and reduce-motion behavior were added across core screens/components.
- **Key files/symbols:** `src/components/Animated.tsx:7-22`; `src/components/LockScreen.tsx:155-199`; `src/components/Snackbar.tsx:70-79`; `src/components/shell/Shell.tsx:102-138`; `src/app/index.tsx:333-350,1127-1131`; `src/app/sketch.tsx:43-47`; `src/app/focus.tsx:110-123`.
- **Validation:** V1/V2 and source inspection.
- **Residual:** No VoiceOver/TalkBack session, dynamic-type/high-contrast audit, or full small-screen/tablet matrix was completed. Custom gestures may still need alternatives.

#### M12 — OTA runtime version was tied to static app version

- **Problem:** `runtimeVersion.policy` was `appVersion` while marketing version stayed `1.0.0`.
- **Correction:** Runtime version now uses Expo fingerprint policy.
- **Key files/symbols:** `app.json:72-74`; dependency override at `package.json:62-65`.
- **Validation:** V8 and V9 passed.
- **Residual:** OTA/native compatibility across real builds and update channels remains a release check.

#### M13 — Recorder cleanup did not explicitly stop recording

- **Problem:** Unmount cleared timers but did not call `recorder.stop()` or reset audio mode.
- **Correction:** Unmount stops the recorder and disables recording audio mode; finish/cancel paths explicitly stop and reset recording state/timers.
- **Key files/symbols:** `src/app/note/[id].tsx:212-269`.
- **Validation:** V1/V2; no native recorder test.
- **Residual:** Android/iOS back, swipe, modal dismissal, background, and route-replacement behavior remains a device check.

#### M14 — Reminder presets became stale

- **Problem:** Preset timestamps were computed once when the editor mounted.
- **Correction:** Presets are functions evaluated at press time; `Tonight 6 PM` rolls to tomorrow when already past; selected preset state is explicit.
- **Key files/symbols:** `src/app/note/[id].tsx:1124-1142,1417-1431`.
- **Validation:** V1/V2; no reminder-preset test.
- **Residual:** OS delivery, time-zone changes, and device clock behavior remain native checks.

#### M15 — Focus timer drifted during JS suspension

- **Problem:** Remaining time decremented per interval rather than against an absolute deadline.
- **Correction:** An absolute deadline ref drives remaining time; ticks and foreground reconcile from `Date.now()`; pause/resume/reset clear or reset the deadline.
- **Key files/symbols:** `src/app/focus.tsx:20,41-84`.
- **Validation:** V1/V2; no timer unit test.
- **Residual:** Completion is reconciled on the next tick/foreground rather than guaranteed exactly while suspended; clock changes remain OS-dependent.

#### M16 — Global store subscriptions rerendered every consumer

- **Problem:** Every `useStore()` consumer rerendered on every emit.
- **Correction:** `useStore` accepts a selector and optional equality function; root lock/text settings, theme, and font selectors use it.
- **Key files/symbols:** `src/lib/useStore.ts:5-28`; `src/app/_layout.tsx:20-23`; `src/lib/hooks.ts:19-21`; `src/lib/fonts.ts:44`.
- **Validation:** V1/V2.
- **Residual:** Most large screens still call whole-store `useStore()`. No 500/2,000/10,000-note benchmarks were run.

### 4.4 Low-severity findings and technical debt

#### Low 1 — Lint warnings and stale suppressions

- **Problem:** Dynamic imports produced warnings and one stale broad suppression remained.
- **Correction:** Four intentional dynamic imports now have narrow, reason-specific suppressions; stale suppression was removed.
- **Key files/symbols:** `src/app/note/[id].tsx:200,206,1546`; `src/lib/fonts.ts:71`.
- **Validation:** V2 reported 0 warnings.
- **Residual:** Intentional hook/ref suppressions remain; no broad module refactor was attempted.

#### Low 2 — Fixed graph dimensions

- **Problem:** Graph used a fixed 360×480 canvas.
- **Correction:** Graph measures available layout/window dimensions and provides labeled nodes plus a text-list alternative; private/file notes are excluded.
- **Key files/symbols:** `src/app/graph.tsx:16-22,65-67,87-94`.
- **Validation:** V1/V2.
- **Residual:** Device layout, tablet, and screen-reader graph navigation remain unverified; display is capped at 60 notes.

#### Low 3 — Sketch save UX and metadata

- **Problem:** No unsaved-exit protection; repeated Save could duplicate notes; size metadata used stroke count.
- **Correction:** `usePreventRemove` guards dirty/saving state; a save lock prevents duplicates; written files are verified; attachment size comes from filesystem metadata; failed writes are cleaned; accessibility and radio/reduce-motion behavior were added.
- **Key files/symbols:** `src/app/sketch.tsx:43-47,83-139,151-198`.
- **Validation:** V1/V2.
- **Residual:** Native file-write behavior and gesture/back interactions require device testing.

#### Low 4 — Large modules, `any`, and localization

- **Problem:** Editor/home/settings/store concentrate responsibilities; pragmatic `any` remains; much UI is hardcoded English.
- **Correction:** None; this remains explicit open debt rather than a remediation regression.
- **Key files/symbols:** Large route/store modules including `src/app/note/[id].tsx`, `src/app/index.tsx`, `src/app/settings.tsx`, and `src/lib/store.ts`.
- **Validation:** V1/V2 still pass under the current TypeScript/ESLint configuration.
- **Residual:** Maintainability, typing, and localization work remain unscheduled.

#### Low 5 — Report drift

- **Problem:** Prior reports described older behavior and validation.
- **Correction:** This report, the mechanical patch, and `patches/README.md` record the actual HEAD, inventory, checksum, current source behavior, and pending device/release boundaries.
- **Key files/symbols:** The three artifacts in `/Users/northiamran/Desktop/code/Rama_open_notes_mobile_2026_north__00/patches/`.
- **Validation:** V4 and clean-HEAD patch validation in Section 3.2.
- **Residual:** These documents must be regenerated if the working tree or base HEAD changes.

### 4.5 Latest editor Back/autosave correction

- **Problem:** Header Back saved only the current store/debounce state and could leave before the latest local fields or pending AsyncStorage writes were durable. Swipe/hardware back also needed a save-before-removal path.
- **Correction:** Header Back now calls `router.back()`. `usePreventRemove` intercepts removal for non-empty/edited notes or while saving. `saveBeforeExit()` calls `persistAllRef.current()` to merge current fields, then awaits `store.flushPersist()`. Only after success does it set `allowExit` and call `repeat()`. Failure resets the save guard, keeps the editor open, and shows an alert. A duplicate-exit guard prevents overlapping attempts.
- **Key files/symbols:** `src/app/note/[id].tsx:94-146` (`pendingPatch`, `persistAllRef`, `saveBeforeExit`, `usePreventRemove`); header handlers at `504` and `601`; durable flush at `src/lib/store.ts:169-210`.
- **Validation:** V1, V2, V4, and source inspection. No automated Expo Router navigation/gesture test was run.
- **Residual:** The text-file backing write started by `persistAll()` is not awaited before navigation. Physical back/swipe/gesture behavior and kill-during-save remain device checks. The unmount fallback at `src/app/note/[id].tsx:337-353` updates the store but does not itself await durable persistence.

### 4.6 Native Android package and cold-start fixes

- **Problem:** At base HEAD, `app.json` already declared `com.ramaopennotesandroid.app`, but `withAppShortcuts.js` still hardcoded `com.anonymous.ramaopennotes`, so generated shortcut intents targeted the wrong package/class. Cold-start routes could also run before store hydration.
- **Correction:** The shortcut plugin reads `config.android.package` and generates both `targetPackage` and `targetClass` from it. Root/new/editor/notification paths now wait for hydration as described in C2/M5. iOS identifiers and required Expo plugins were added in the same native configuration delta.
- **Key tracked files/symbols:** `app.json:9-25,30-74`; `plugins/withAppShortcuts.js:11-31,52-56`; `src/app/_layout.tsx:32-116`; `src/app/new.tsx:9-19`; `src/app/note/[id].tsx:327-330`.
- **Generated evidence, excluded from patch because `android/` is ignored:** `android/app/build.gradle:90-92` uses namespace/applicationId `com.ramaopennotesandroid.app`; `android/app/src/main/res/xml/shortcuts.xml:11-12` and later entries target that package and `.MainActivity`; `android/app/src/main/java/com/ramaopennotesandroid/app/MainActivity.kt:1`; `android/app/src/main/AndroidManifest.xml:52-59` references shortcuts and the package-specific widget action.
- **Validation:** V8–V10 were recorded as passing; generated native files were inspected; V5 confirmed the tracked patch applies cleanly.
- **Residual:** The generated Android tree is not in the Git patch and must be regenerated by the normal Expo/prebuild/build flow. The Android applicationId was already present in the base HEAD; this patch fixes the shortcut mismatch rather than introducing an applicationId migration. A fresh APK, shortcut/widget cold starts, signing, and physical-device verification remain pending.

## 5. Complete changed/new-file inventory

Line counts below are patch numstat values (`insertions/deletions`), not total file lengths. New files have zero deletions.

### 5.1 Application source — 31 files

| File | + / - |
|---|---:|
| `src/app/_layout.tsx` | 92 / 29 |
| `src/app/dupes.tsx` | 170 / 33 |
| `src/app/focus.tsx` | 98 / 23 |
| `src/app/graph.tsx` | 62 / 30 |
| `src/app/index.tsx` | 516 / 133 |
| `src/app/new.tsx` | 12 / 4 |
| `src/app/note/[id].tsx` | 196 / 69 |
| `src/app/settings.tsx` | 127 / 30 |
| `src/app/sketch.tsx` | 137 / 33 |
| `src/app/tasks.tsx` | 13 / 6 |
| `src/app/trash.tsx` | 106 / 31 |
| `src/components/Animated.tsx` | 56 / 11 |
| `src/components/LockScreen.tsx` | 178 / 50 |
| `src/components/MarkdownText.tsx` | 39 / 5 |
| `src/components/Snackbar.tsx` | 58 / 9 |
| `src/components/shell/Shell.tsx` | 80 / 24 |
| `src/lib/backup.ts` | 919 / 95 |
| `src/lib/cloudBackup.ts` | 212 / 82 |
| `src/lib/cryptoNotes.ts` | 81 / 12 |
| `src/lib/fileNotes.ts` | 17 / 7 |
| `src/lib/fonts.ts` | 15 / 2 |
| `src/lib/hooks.ts` | 14 / 6 |
| `src/lib/journal.ts` | 2 / 2 |
| `src/lib/notifications.ts` | 63 / 18 |
| `src/lib/store.ts` | 284 / 146 |
| `src/lib/types.ts` | 6 / 0 |
| `src/lib/useStore.ts` | 26 / 5 |
| `src/lib/zip.ts` | 228 / 37 |
| `src/lib/backupCrypto.ts` **(new)** | 137 / 0 |
| `src/lib/backupKeys.ts` **(new)** | 55 / 0 |
| `src/lib/pinBackoff.ts` **(new)** | 156 / 0 |

### 5.2 Tests — 5 files

| File | + / - |
|---|---:|
| `src/lib/backup.test.ts` | 236 / 13 |
| `src/lib/cryptoNotes.test.ts` **(new)** | 51 / 0 |
| `src/lib/notifications.test.ts` **(new)** | 229 / 0 |
| `src/lib/pinBackoff.test.ts` **(new)** | 129 / 0 |
| `src/lib/zip.test.ts` **(new)** | 78 / 0 |

### 5.3 Configuration and CI — 3 files

| File | + / - |
|---|---:|
| `.github/workflows/ci.yml` | 1 / 1 |
| `package-lock.json` | 287 / 311 |
| `package.json` | 15 / 7 |

### 5.4 Native-affecting tracked configuration — 2 files

| File | + / - |
|---|---:|
| `app.json` | 9 / 20 |
| `plugins/withAppShortcuts.js` | 5 / 4 |

No generated file under `android/` is tracked or included.

### 5.5 Documentation artifacts — 3 files, excluded from the patch

| File | Purpose |
|---|---|
| `patches/full_patch_report_2026-11-28.md` | This standalone report |
| `patches/corrections_2026-11-28.patch` | Mechanical app-root-relative source/test/config diff |
| `patches/README.md` | Artifact index and application instructions |

The existing audit remains outside the patch. The unrelated sibling `north/` tree remains untouched and excluded.

## 6. Exclusions and integrity boundaries

Excluded from the patch:

- Generated `android/` output and other generated native build output.
- `node_modules`, APKs, logs, caches, and temporary files.
- The existing audit.
- Unrelated sibling `north/`.
- This `patches/` directory and its reports/README.
- Any application content or user note data not represented by source/test/config diffs.

The patch contains no duplicate file entries. Its 41 file results matched the live working tree byte-for-byte after application to a clean HEAD export.

## 7. Residual risk register

| Area | Remaining boundary |
|---|---|
| Persistence | Primary/last-good notes writes are not atomic; no transaction API. |
| Locked-note corruption | Load fails explicitly; no per-note quarantine/recovery UI. |
| Backup key custody | SecureStore loss can make device-key backups unrecoverable. |
| Backup memory | Restore loads full ZIP; largest attachment and cloned JSON still drive peak memory. |
| PIN derivation | PBKDF2 remains on the JS thread; low-end device performance unknown. |
| Restore atomicity | Store and filesystem cannot commit together; post-commit cleanup can fail. |
| Trash privacy | Incognito trashed titles/bodies are not masked in current source. |
| Link policy | Exported HTML is scheme-restricted; in-app Markdown links are not. |
| Accessibility | No VoiceOver/TalkBack or full device matrix completed. |
| Performance | Selector adoption is partial; large-library benchmarks not run. |
| Notifications | Native scheduling rejection in startup reschedule path lacks a local catch; device taps pending. |
| Native/release | Generated Android output excluded; fresh APK, EAS/iOS, share extension, widget/shortcut, and OTA checks pending. |
| Migration | No real-data migration rehearsal completed. |

## 8. Patch application instructions

### 8.1 From the live app directory in this repository layout

The Git top level is the project parent, so use `--directory=RamaOpenNotesMobile` to keep the patch's app-root-relative paths aligned with the current app directory:

```bash
cd /Users/northiamran/Desktop/code/Rama_open_notes_mobile_2026_north__00/RamaOpenNotesMobile
git apply --check --directory=RamaOpenNotesMobile ../patches/corrections_2026-11-28.patch
git apply --directory=RamaOpenNotesMobile ../patches/corrections_2026-11-28.patch
```

Equivalent parent-root form:

```bash
cd /Users/northiamran/Desktop/code/Rama_open_notes_mobile_2026_north__00
git apply --check --directory=RamaOpenNotesMobile patches/corrections_2026-11-28.patch
git apply --directory=RamaOpenNotesMobile patches/corrections_2026-11-28.patch
```

Apply only to a clean tree based on `ecae3057dd8b6b430e54ae1fd6e07d2b4b623d46`; do not apply over the already-remediated working tree.

### 8.2 From a clean exported app directory

If `HEAD` has been exported so that `RamaOpenNotesMobile/` is the current directory and no parent Git repository is present:

```bash
cd /path/to/exported/RamaOpenNotesMobile
git apply --check /path/to/patches/corrections_2026-11-28.patch
git apply /path/to/patches/corrections_2026-11-28.patch
```

After applying, run the project's normal source checks. Device/release checks listed in Section 3.3 remain separate and pending.
