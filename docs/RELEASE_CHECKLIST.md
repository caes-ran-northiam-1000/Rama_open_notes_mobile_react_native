# Release and device acceptance checklist

Use this checklist for every release candidate. Record the app version, Git commit, EAS build ID, device model, OS version, and test result. Do not mark a platform complete based only on a JavaScript export.

## Automated gates

- [ ] Install dependencies with npm ci.
- [ ] Run npm run verify from the RamaOpenNotesMobile directory.
- [ ] Confirm the root-level GitHub Actions workflow passes.
- [ ] Confirm the full dependency audit passes at the configured severity.
- [ ] Confirm Android and iOS JavaScript exports complete.
- [ ] Confirm pull-request CI is read-only, checks out without persisting credentials, pins actions to full commit SHAs, and validates its own policy.
- [ ] Confirm npm and GitHub Actions dependency updates arrive as separate weekly Dependabot PRs.
- [ ] Run Expo Doctor after any Expo/native dependency update.
- [ ] Inspect the release diff for secrets, note content, generated native output, and unrelated changes.

## Android and iOS native checks

Run the applicable checks on at least one current supported Android device and one current supported iPhone/iPad before a public release.

- [ ] Fresh install, first launch, permissions, and empty-state navigation.
- [ ] Upgrade install with existing notes, folders, revisions, and attachments preserved.
- [ ] Cold start into a note deep link, quick capture, and a notification tap.
- [ ] App PIN lock, background timeout, biometric unlock, persistent backoff, and locked-screen privacy.
- [ ] Lock/unlock a note and verify title/body/revision behavior.
- [ ] Verify incognito and locked notes do not leak through Trash, tasks, graph, search, voice/audio, widgets, notifications, exports, diagnostics, mood summaries, journal calendar dots, writing-activity heatmaps, or other insights.
- [ ] Create, play, pause, seek, background, resume, and stop an audio recording/playback session.
- [ ] Verify the global audio player stops immediately if its source note is locked, made incognito, trashed, or deleted.
- [ ] Run a focus timer across route changes, app backgrounding, and a full app restart; verify the absolute deadline and persisted remaining time.
- [ ] With notifications permitted, verify the Focus completion alert fires at the deadline; pause/reset must cancel it, and tapping it must reopen the completed Focus screen.
- [ ] Complete and reopen a task from the Tasks screen; verify the correct Markdown checkbox changes and the note revision updates.
- [ ] Snooze and dismiss Review Queue items, restart the app, and verify decisions persist and expire as expected.
- [ ] Import a backup containing filter-only saved searches and valid custom collections/templates/themes; verify they restore. Confirm malformed/duplicate preferences are dropped safely and missing custom theme references fall back to Daylight.
- [ ] Trigger reminder reconciliation with restored, expired, deleted, locked, and incognito notes; verify only valid future reminders remain and private notification content stays generic.
- [ ] Share text, a URL, one image, multiple files, unsupported types, and over-limit attachments into the app.
- [ ] Exercise reminders, permission denial, repeat schedules, and notification cancellation.
- [ ] Exercise backup, passphrase-protected export, backup inspection, merge restore, replace restore, legacy JSON import, wrong passphrase, corrupt archive, missing attachment, low-storage failure, and recovery.
- [ ] Simulate persistence failure during JSON import and ZIP restore; verify state rollback, staged attachment cleanup, and reminder reconciliation.
- [ ] Edit a note while a large backup is being prepared; verify the stale restore aborts with a clear retry message and preserves the newer edit.
- [ ] Confirm the weekly background backup is device-key encrypted and restores only on the originating device unless a portable passphrase export is used.
- [ ] Import a malformed theme pack (missing fields, invalid mode, invalid color, oversized name) and verify it is rejected without changing the active theme; apply, export, reapply, and delete a valid custom theme.
- [ ] Validate widgets, app shortcuts, file opening, and predictive/back navigation.
- [ ] Check keyboard behavior, safe areas, rotation/tablet layout, large text, VoiceOver/TalkBack, and reduced-motion settings.

## Performance and scale

- [ ] Profile note-list scrolling and search with synthetic libraries of 500, 2,000, and 10,000 notes.
- [ ] Measure note-open latency, save/flush latency, and backup/restore memory use on a lower-end supported device.
- [ ] Check that large attachments and large archives fail with a clear limit/error rather than freezing or exhausting memory.

## Operational readiness

- [ ] Confirm EAS credentials, Android signing, iOS provisioning, and store metadata.
- [ ] Confirm the runtime version/update channel matches the native binary.
- [ ] Verify OTA update, rollback/recovery, and update-disabled/offline behavior.
- [ ] Rehearse migration and restore using a copy of a representative real library; never use the only copy.
- [ ] Confirm release notes, privacy disclosures, support route, and recovery guidance.
- [ ] Archive test evidence for each platform and close all release-blocking findings.
