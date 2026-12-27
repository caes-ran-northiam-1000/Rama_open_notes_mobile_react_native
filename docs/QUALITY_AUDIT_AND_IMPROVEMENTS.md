# Rama Open Notes — Codebase Quality Audit

**Scope:** Expo / React Native app on branch \`1000\`. The project is local-first; “backend” here means domain functions, local persistence orchestration, search, privacy, reminders, and data models rather than a separate hosted server.

## Frontend: forms, input, and discovery

1. **Folder creation validation:** live field-level feedback for empty, unsafe, overlong, or duplicate names.
2. **Folder rename validation:** keep the form open on invalid input and explain conflicts before accepting a rename.
3. **Consistent folder-name limits:** shared 64-character maximum at the UI and domain boundary.
4. **Parent-folder integrity:** reject missing parent references and provide clear parent selection feedback.
5. **Submit-state correctness:** disable create/rename actions while input is invalid, not merely while empty.
6. **Folder keyboard ergonomics:** use a “Done” action, word capitalization, and no autocorrect for folder identifiers.
7. **Template body protection:** cap custom template bodies at 20,000 characters and show a live counter.
8. **Template form clarity:** accessible limits and live name/body counters while preserving duplicate/limit validation.
9. **Note-title ergonomics:** cap titles at 200 characters and communicate the limit to assistive technology.
10. **Search discoverability:** add Audio, Video, and Attachments quick filters and document quoted-phrase/media operators in accessibility help.

## Domain/backend: correctness, privacy, and reliability

11. **Canonical folder identity:** normalize Unicode and whitespace; enforce globally unique, case-insensitive names because notes and parent links use folder names as identity.
12. **Resilient folder trees:** use iterative construction, break cycles, tolerate missing parents, and suppress duplicate legacy records.
13. **Markdown task compatibility:** parse indented checklists and both lowercase and uppercase completion markers while preserving indentation and list markers on toggle.
14. **Private task aggregation:** exclude locked, incognito, archived, deleted, and primary-file notes from cross-note task totals.
15. **Private wikilink boundary:** exclude locked, incognito, archived, and trashed notes from link graphs, backlinks, and related-note results.
16. **Stable wikilink resolution:** normalize Unicode/case/spacing, select duplicate-title targets deterministically, deduplicate graph edges, escape Markdown labels, and encode note IDs.
17. **Quoted search phrases:** keep quoted phrases together, require each phrase to occur contiguously in a single searchable field, and prevent quoted operator-like text from being interpreted as a filter.
18. **Media-aware search:** support \`has:audio\`, \`has:video\`, and \`has:attachment\`; classify MIME types and common filename extensions, including primary file notes.
19. **Reminder lifecycle reconciliation:** reschedule/cancel reminders when reminder settings, archive/trash state, or privacy flags change, including bulk edits and restores.
20. **Note history invariants:** prevent update/bulk-update patches from changing immutable note IDs or creation timestamps and preserve revision snapshots for widget-only edits.

## Verification notes

Changes add focused unit tests for folder validation/tree construction, media classification, task parsing/privacy, wikilink behavior, and advanced search parsing. Repository CI should run config validation, TypeScript, lint, tests, dependency audit, and Android/iOS JavaScript bundle exports. CI does not replace visual or acceptance testing on physical devices.
