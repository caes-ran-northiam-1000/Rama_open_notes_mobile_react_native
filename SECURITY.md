# Security and privacy

Rama Open Notes is designed as a local-first notes application. This document describes the intended security boundary; it is not a claim that the app has undergone a third-party security assessment.

## Reporting a vulnerability

Please do not publish exploit details, private note content, credentials, backup archives, or personal data in a public issue. Use GitHub's private vulnerability reporting or Security Advisory workflow for this repository when available. If private reporting is unavailable, contact the repository owner privately and provide a minimal reproduction without real user data.

Include the affected app version, platform and OS version, impact, reproduction steps, and whether the issue requires physical access or an unlocked device.

## Data and trust boundaries

- The application stores its working notes locally. Native platforms use SQLite-backed snapshot persistence; the web fallback uses AsyncStorage.
- The app does not require a hosted account or notes backend for core note-taking.
- Expo Updates is configured, and the application uses platform integrations such as notifications and share intents. Do not describe the application as making no network requests.
- App locking and per-note locking are application privacy controls. They do not replace the operating-system device passcode, secure device configuration, or physical-device protections.
- Locked-note field encryption, backup encryption, and local database persistence are distinct layers. Do not assume every attachment is encrypted at rest merely because its parent note is locked.
- Scheduled local background backups use the device-key encrypted backup format. Device-key backups depend on the secure key stored by the originating installation. Loss of that key can make those backups unrecoverable. Use a passphrase-protected portable export when independent recovery is required, and protect the passphrase separately.
- The sync module contains local protocol primitives only. It is not a deployed remote sync service, and its checksums are not cryptographic authentication for an untrusted network transport.

## Safe development practices

- Never commit .env files, signing keys, provisioning profiles, real backup files, database snapshots, or user note content.
- Treat imported JSON, ZIP entries, shared files, URLs, and attachment metadata as untrusted input.
- Keep URL scheme validation and archive size/path validation in place.
- Do not add telemetry containing note text, attachment paths, URLs, PINs, hashes, recovery phrases, or backup keys.
- Keep pull-request CI read-only: dependency installation and verification must not receive repository write permission or push commits to the branch being tested. Checkout must not persist credentials; pin every third-party action to a full commit SHA. Dependabot updates should arrive as separate reviewable pull requests.
- Keep CI policy under regression test: the release configuration gate verifies read-only permissions, immutable action references, committed-lockfile installation, dependency auditing, both platform bundle exports, and weekly Dependabot coverage.
- Run the complete verification gate and the device checklist for changes to storage, encryption, restore, authentication, notifications, or native integrations.

## Release and disclosure

A source-level CI pass is not a security certification. Native storage behavior, OS permissions, biometric flows, screen capture behavior, share extensions, widgets, restore failure handling, and accessibility must be checked on supported devices before release.
