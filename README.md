# Rama Open Notes Mobile

Rama Open Notes is a local-first notes and personal knowledge application for Android and iOS, built with Expo SDK 58, React Native, TypeScript, and Expo Router.

The app combines fast note capture with folders, tags, Markdown-style editing, attachments, audio, reminders, journaling, task extraction, graph views, revision history, privacy controls, and portable backup/restore.

## Product principles

- **Local-first:** a hosted account or notes server is not required for everyday use.
- **User-controlled backup:** backup and restore are explicit, inspectable workflows with bounded archive parsing and validation.
- **Privacy-aware surfaces:** app screens and background features must consistently mask or exclude locked and incognito notes; the release checklist explicitly exercises these boundaries.
- **Cross-platform:** native Android and iOS builds are the primary targets. Web runs with a different persistence adapter and should not be assumed to have identical native capabilities.

## Current capabilities

### Notes and organization
- Create, edit, pin, archive, trash, restore, and permanently delete notes.
- Nested folders, tags, saved searches, ranked search, smart collections, and duplicate review.
- Wiki links, backlinks, revision history, Markdown-style formatting, LaTeX rendering, and syntax-highlighted code.
- Calendar, journal, tasks, kanban, focus timer, graph, and sketch routes.

### Media and capture
- Image, document, PDF, and audio attachments.
- Voice recording and in-app audio playback, with private and trashed media excluded from the shared audio library.
- Persistent focus sessions with background completion alerts, and a review queue with snooze/dismiss decisions.
- An actionable task dashboard that completes checklist items in their source notes.
- Share-sheet intake, deep-link quick capture, Android app shortcuts, and home-screen widgets.
- Local reminders and optional ambient writing/review notifications.

### Privacy and data protection
- App PIN lock, optional biometric unlock, and per-note locking.
- Encrypted note fields for locked notes, plus versioned backup encryption and integrity checks.
- Local SQLite snapshot persistence on native platforms; AsyncStorage fallback on web.
- A diagnostic export designed to avoid note content and credential data.

### Backup and synchronization status

Backups and synchronization are different features. The app supports local/portable backup and restore. The sync module currently provides transport-neutral operation, conflict-resolution, and in-memory outbox primitives only. It is **not** a deployed multi-device sync service: there is no hosted transport, account system, or remote end-to-end-encrypted sync endpoint in this repository.

Device-key backups are tied to the secure key stored on the originating device. For a backup intended to move to another device, use the passphrase-protected export workflow and keep the recovery passphrase separately from the archive.

## Repository layout

The application lives in the RamaOpenNotesMobile directory.

- src/app/ — Expo Router screens.
- src/components/ — shared UI components.
- src/lib/ — storage, backup, security, search, media, and domain logic.
- src/lib/*.test.ts — Node test-runner tests for pure library modules.
- plugins/ — Expo config plugins for native integrations.
- scripts/ — release configuration validation.
- app.json and eas.json — Expo and EAS configuration.

## Development setup

Requirements: Node.js 22, npm, and (for native development) Xcode on macOS and/or Android Studio with the Android SDK.

~~~sh
git clone https://github.com/caes-ran-northiam-1000/Rama_open_notes_mobile_react_native.git
cd Rama_open_notes_mobile_react_native/RamaOpenNotesMobile
npm ci
npx expo start
~~~

For native development builds:

~~~sh
npx expo run:android
npx expo run:ios
~~~

Expo Go may not contain all native modules used by this project. Use a development build for native integrations and config-plugin changes. Review RamaOpenNotesMobile/AGENTS.md before changing Expo or React Native APIs; the project pins an Expo SDK major and expects SDK-compatible packages.

## Verification

Run the complete local quality gate from the RamaOpenNotesMobile directory:

~~~sh
npm run verify
~~~

This runs:
1. Expo/EAS release configuration validation.
2. Strict TypeScript checking.
3. Expo lint.
4. The complete src/lib/*.test.ts suite.
5. Release configuration unit tests.

The root GitHub Actions workflow installs strictly from the committed lockfile, runs the full verification gate, audits dependencies, and exports both Android and iOS JavaScript bundles. It has read-only repository permissions and does not push changes during verification. Dependabot opens separate weekly pull requests for npm dependencies and GitHub Actions updates; review and merge those updates like any other code change. Run npx expo-doctor when changing Expo dependencies or native configuration.

## Project documentation

- Master run delivery summary: docs/MASTER_RUN_SUMMARY.md
- Security and privacy boundaries: SECURITY.md
- Release and device acceptance checklist: docs/RELEASE_CHECKLIST.md
- Next expansion roadmap: docs/NEXT_RUN_ROADMAP.md
- Archived November 2026 examinations: docs/archive/2026-11-28/README.md

## EAS builds

The committed EAS profiles are development, preview, and production.

~~~sh
npx eas-cli build --profile development --platform android
npx eas-cli build --profile preview --platform android
npx eas-cli build --profile production --platform android
npx eas-cli build --profile production --platform ios
~~~

Build signing, provisioning, Play Store/App Store submission, and device-specific behavior still require the relevant EAS credentials and real-device validation. A passing JavaScript bundle is not a substitute for a signed native build or acceptance testing.

## Contribution workflow

1. Create a focused branch from main.
2. Keep changes within the application architecture and avoid committing user note data, local secrets, generated native folders, build outputs, or dependency caches.
3. Run npm ci and npm run verify from RamaOpenNotesMobile/.
4. For native or privacy-sensitive changes, follow docs/RELEASE_CHECKLIST.md.
5. Open a pull request with a summary, test evidence, device coverage, and known limitations.

See SECURITY.md for vulnerability reporting and the current security boundaries.
