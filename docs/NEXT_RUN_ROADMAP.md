# Next-run roadmap — expansion beyond the current master run

The original hardening/productivity batch is recorded in MASTER_RUN_SUMMARY.md. This document now contains the next tier of substantial platform expansion, not unfinished work silently carried over from that batch.

## 1. End-to-end encrypted multi-device synchronization
Turn the current transport-neutral sync primitives into an opt-in service with authenticated transport, device identity and key management, durable inbox/outbox, cursor persistence, conflict review, deletion/restore semantics, and offline recovery.

## 2. Native Android and iOS acceptance matrix
Build signed EAS artifacts and validate upgrades, share extensions, widgets, shortcuts, notification cold starts, recorder lifecycle, secure locking, restore, and background behavior on physical devices.

## 3. Markdown document model and editor architecture
Introduce a tested Markdown AST shared by editor, preview, search, and export; cover nested lists, tables, code blocks, block quotes, embeds, malformed input, cursor mapping, and round-trip fidelity.

## 4. Large-library storage and rendering performance
Profile 500, 2,000, and 10,000-note libraries; add indexed/per-note persistence where appropriate, selector-based subscriptions, list virtualization, and p50/p95 performance budgets.

## 5. Full accessibility and adaptive layout
Complete TalkBack/VoiceOver acceptance, focus order, roles/states/hints, dynamic type, reduced motion, contrast, keyboard navigation, tablet layouts, and non-gesture alternatives.

## 6. Transactional restore and disaster recovery
Stage all attachment/database changes, validate each asset, commit using rollback/recovery markers, inject filesystem/database failures, and provide a clear replace/merge preview with orphan cleanup.

## 7. Backup-key recovery and cryptographic lifecycle
Add user-facing recovery guidance for device-key loss, key rotation/migration, passphrase strength checks, portable export verification, and secure key deletion without breaking existing archive versions.

## 8. Release and OTA governance
Add EAS credential checks, artifact provenance, OTA/native-runtime compatibility guards, staged rollout and rollback procedures, store metadata validation, and reproducible release evidence.

## 9. Localization and right-to-left support
Extract all remaining strings, add pluralization and locale formatting, and validate layout in English plus at least one additional locale and RTL mode.

## 10. Multi-vault workspaces and stable organization IDs
Migrate folder identity from mutable names to stable IDs; add isolated workspaces with independent preferences, PIN/backup boundaries, import/export, and safe switching.
