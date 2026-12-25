# Master run delivery summary

Branch: master-run/first-10-app-hardening  
Base: main at a50710ec42f32bc900ff92f115ae5124ff05d4c9

## Application work delivered in this run

### Privacy and security
- Centralized rules for locked and incognito notes on secondary/public surfaces.
- Masked private-note titles, bodies, previews, and folder names in Trash.
- Excluded private and trashed note audio from the Voice library; stop the global player if its source note is locked, made incognito, trashed, or removed.
- Hardened Markdown link and image URI validation for allowed schemes, malformed URLs, credential-bearing URLs, whitespace/control characters, and untrusted local URI authorities.
- Kept crypto/backup primitives independent from Expo's native module graph so Node can exercise the cryptographic regression suite.
- Installed Expo Crypto's secure random source from the app root on runtimes without WebCrypto, before app backup/key actions execute.

### Productivity and connected workflows
- Persisted focus timer sessions using absolute deadlines; pause/resume, app backgrounding, and app relaunch all restore the correct remaining time. A generic local completion alert is scheduled when permission already exists, cancelled on pause/reset/finish, and routes back to the Focus screen.
- Added unit-tested focus-session normalization and transitions.
- Made task checkboxes actionable in the cross-note task dashboard; each item toggles its original Markdown checkbox and uses a stable note/task key.
- Added a persistent Review Queue with one-day snooze and 90-day dismissal, pruning expired/missing-note decisions and excluding locked/incognito/trashed/archived notes.
- Wired the review notification and the home drawer to the Review Queue.
- Reconciled scheduled note reminders at startup, cancelling stale/trashed/expired reminder IDs and restoring only future reminders for active notes.
- Prevented private-note task counts from leaking into the home drawer count.
- Kept private notes out of focus word-goal statistics.

### Quality and release engineering
- Restored the active GitHub Actions workflow at repository-root .github/workflows/.
- Added npm run verify to run configuration checks, TypeScript, lint, all library tests, and configuration regression tests.
- Added release/EAS configuration unit tests.
- Added production dependency auditing plus Android and iOS JavaScript bundle exports to CI.
- Added security boundaries and Android/iOS device acceptance documentation.
- Archived the November 2026 historical audit and patch artifacts under docs/archive/2026-11-28/, and removed the duplicate root-level app icon.

## Verification state

GitHub Actions completed successfully on the run that regenerated and committed the audited dependency lockfile to this PR branch (run 51786373950). The runner reinstalled from that committed lockfile and passed release configuration validation, strict TypeScript, lint, the complete library/configuration test suite, the full dependency audit at the high-severity threshold, Android JavaScript export, and iOS JavaScript export.

The lockfile now resolves the patched transitive versions used by the successful run, including cross-spawn 7.1.2, css-select 7.0.0, css-what 8.1.0, domutils 4.1.2, minimatch 11.0.23, and node-forge 1.4.5. The audit gate is configured to fail on high and critical findings; passing it is not a claim that no low- or moderate-severity advisories exist.

The CI workflow does not certify signed EAS builds, App Store/Play Store submissions, physical-device behavior, or accessibility acceptance. Those remain release checklist items because they require real platform credentials and devices.

## Preserved existing capabilities

This run did not replace the local-first SQLite/AsyncStorage store, backup archive format, encrypted backup envelopes, ZIP validation, share-sheet intake, widgets, quick capture, reminders, notifications, search ranking, tags/folders, graph, calendar, journal, voice recording, revisions, or note editor. It builds on their existing modules and contracts.

## Further expansion backlog

See NEXT_RUN_ROADMAP.md for the next level of product expansion beyond this master run. Multi-device sync, multi-vault isolation, full native-device acceptance, large-library profiling, and editor/document-model redesign remain separate substantial projects rather than being represented as completed by this source-level pass.


## Follow-up hardening — 25 December 2026

The follow-up work on this same branch closes several issues uncovered while reviewing the first delivery:

- Converted repository CI from a write-capable, self-mutating workflow to a read-only verifier. It now installs with `npm ci`, never repairs or pushes the lockfile from CI, and requests only `contents: read` permissions.
- Configured weekly Dependabot pull requests for app npm dependencies and GitHub Actions dependencies. Pinned the workflow's checkout, setup-node, and artifact-upload actions to immutable commit SHAs.
- Added a regression gate for CI policy itself: permissions, checkout credential persistence, immutable action pins, committed-lockfile installation, high-severity audit, Android/iOS exports, and Dependabot coverage.
- Unified the Settings privacy policy for mood summaries, journal calendar dots, and writing-activity heatmaps. Locked, incognito, archived, and trashed notes (plus malformed or future timestamps where date-based) are excluded.
- Reworked legacy JSON imports to stage merge plans and image materialization before changing live store state. Persistence failure restores the previous snapshot and cleans newly materialized assets; partial image writes are removed.
- Added optimistic revision checks to JSON and ZIP restore commits. A concurrent edit during restore preparation now causes a safe abort rather than replacing a newer library state.
- Deferred reminder cancellation and scheduling until the corresponding restore has committed to storage, and made notification scheduling failures non-fatal to note persistence.

The full release checklist now includes privacy-aggregate assertions, restore rollback/fault-injection, and concurrent-edit acceptance. Native signed builds, physical-device acceptance, accessibility and large-library profiling remain separate release requirements.
