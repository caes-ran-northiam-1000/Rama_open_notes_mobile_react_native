# Next master run — remaining 10 substantial improvements

This is the reserved second batch. Items 1–10 from the 20-point examination are delivered in the current hardening branch; do not treat the items below as implemented until their own tests and platform evidence are committed.

## 11. Native iOS and Android acceptance matrix
Build real EAS artifacts and exercise upgrades, deep links, notification cold starts, widgets, shortcuts, share extensions, recorder lifecycle, lock behavior, and app backgrounding on physical devices.

## 12. End-to-end encrypted multi-device synchronization
Turn the transport-neutral sync primitives into an opt-in transport with authenticated encryption, device identity/key management, durable outbox/inbox, cursor persistence, conflict review, deletion/restore semantics, and offline recovery. Do not ship a partial sync path that can silently lose or expose notes.

## 13. Markdown document model and editor architecture
Introduce a tested Markdown AST shared by editing, preview, search, and export. Cover nested lists, tables, code fences, block quotes, links, embeds, malformed input, cursor/selection mapping, and round-trip fidelity.

## 14. Large-library storage and rendering performance
Profile 500, 2,000, and 10,000-note libraries; move toward per-note/indexed persistence where useful; add selector-based subscriptions and list virtualization; measure p50/p95 search, open, save, and scroll performance.

## 15. Full accessibility and adaptive layout
Complete TalkBack and VoiceOver testing, focus order, roles/states/hints, dynamic text scaling, reduced motion, contrast, keyboard navigation, tablet split-view, and non-gesture alternatives for essential operations.

## 16. Backup/restore transaction and disaster recovery
Stage attachments and database state, validate every asset, commit with rollback/recovery markers, and inject filesystem/database failures. Add a restore preview with explicit replace/merge consequences and orphan cleanup.

## 17. Backup-key recovery and cryptographic lifecycle
Design a user-facing recovery flow for device-key loss, rotation and migration for backup keys, passphrase strength guidance, export verification, and secure key deletion. Preserve compatibility with existing archive versions.

## 18. Release engineering and OTA governance
Add EAS build profiles and credential checks, signed artifact provenance, OTA compatibility guardrails, staged rollout/rollback instructions, store metadata validation, and reproducible release records.

## 19. Localization and right-to-left support
Extract remaining strings, add locale/pluralization infrastructure, date/number formatting, fallback behavior, and RTL layout validation. Start with English plus one fully verified additional locale.

## 20. Multi-vault workspaces and stable organization IDs
Replace folder-name identity with stable IDs and migration; introduce isolated workspaces/vaults with independent preferences, PIN/backup boundaries, import/export, and safe switching without cross-vault leakage.
