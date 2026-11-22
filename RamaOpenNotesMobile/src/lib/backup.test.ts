import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ASSET_PREFIX, BackupError, backupFileName, createBackupArchive, inspectBackup,
  parseBackupPayload, planRestore, sanitizePrefs,
  type BackupPayload,
} from "./backup.ts";
import { createZip } from "./zip.ts";
import CryptoJS from "crypto-js";
import type { Note, Preferences } from "./types.ts";

const enc = new TextEncoder();

const mkNote = (over: Partial<Note>): Note => ({
  id: "n" + Math.random().toString(36).slice(2), title: "", body: "", folder: "",
  tags: [], color: "", images: [], files: [], remindAt: null, locked: false,
  pinHash: "", pinned: false, createdAt: 1, updatedAt: 1, deletedAt: null, ...over,
});

const prefs = {
  themeId: "daylight", filterId: "none", sortBy: "updated", sortAsc: false,
  pinnedFirst: true, viewMode: "grid", textScale: 1, passcodeHash: "SECRET",
  pinSalt: "salt", appLockTimeout: 0, defaultFolder: "", haptics: true,
  lastExportAt: 0, customTemplates: [], customThemes: [], translucency: 0,
  wordGoal: 0, fontFamily: "", autoCorrect: true, shareToJournal: false,
  journalPrompt: false, dailyNoteAuto: false, streakFreeze: false,
  autoBackup: true, backupDirUri: "content://x", lastBackupAt: 5,
  lastManualBackupAt: 0, lastManualRestoreAt: 0,
} as Preferences;

const noteA = mkNote({ id: "a", title: "Alpha", images: [`${ASSET_PREFIX}0`] });
const noteB = mkNote({ id: "b", title: "Beta", filePath: `${ASSET_PREFIX}1`, fileName: "doc.pdf", fileKind: "pdf" });

function makePayload(notes: Note[] = [noteA, noteB]): BackupPayload {
  return {
    version: 2, exportedAt: new Date().toISOString(), notes,
    folders: [{ name: "Work", parent: null, createdAt: 1, color: "", icon: "" }],
    prefs, revisions: { a: [{ ts: 1, title: "t", body: "b" }] },
  };
}

const files = [
  { key: `${ASSET_PREFIX}0`, entry: "attachments/0_photo.png", name: "photo.png", dir: "images" as const, data: enc.encode("PNGDATA") },
  { key: `${ASSET_PREFIX}1`, entry: "attachments/1_doc.pdf", name: "doc.pdf", dir: "files" as const, mime: "application/pdf", data: enc.encode("PDFDATA") },
];

test("export → inspect → parse roundtrip preserves notes, manifest and attachments", () => {
  const { zip, manifest } = createBackupArchive({ payload: makePayload(), attachmentFiles: files });
  const inspected = inspectBackup(zip);
  assert.equal(inspected.manifest.appName, "Rama Open Notes");
  assert.equal(inspected.manifest.noteCount, 2);
  assert.equal(inspected.manifest.attachments.length, 2);
  assert.equal(inspected.files.get("attachments/0_photo.png")?.length, 7);
  const payload = parseBackupPayload(inspected.payloadText);
  assert.equal(payload.notes.length, 2);
  assert.equal(payload.notes[0].images[0], `${ASSET_PREFIX}0`);
  assert.equal(payload.folders[0].name, "Work");
  assert.equal(manifest.checksum.length, 64);
});

test("rejects non-zip / unrelated files", () => {
  assert.throws(() => inspectBackup(enc.encode("hello world, not a zip")), (e: any) => e instanceof BackupError && e.code === "invalid-file");
  const zip = createZip([{ name: "readme.txt", data: enc.encode("hi") }]);
  assert.throws(() => inspectBackup(zip), /not a Rama Open Notes backup/i);
});

test("rejects checksum mismatch (corrupted payload)", () => {
  const manifest = {
    format: "rama-open-notes-backup", appName: "Rama Open Notes", schemaVersion: 1,
    exportedAt: new Date().toISOString(), noteCount: 0, checksum: "deadbeef", encrypted: false, attachments: [],
  };
  const zip = createZip([
    { name: "manifest.json", data: enc.encode(JSON.stringify(manifest)) },
    { name: "payload.json", data: enc.encode("{}") },
  ]);
  assert.throws(() => inspectBackup(zip), (e: any) => e.code === "checksum-mismatch");
});

test("rejects newer schema versions", () => {
  const payloadText = JSON.stringify(makePayload([]));
  const manifest = {
    format: "rama-open-notes-backup", appName: "Rama Open Notes", schemaVersion: 99,
    exportedAt: new Date().toISOString(), noteCount: 0,
    checksum: CryptoJS.SHA256(payloadText).toString(), encrypted: false, attachments: [],
  };
  const zip = createZip([
    { name: "manifest.json", data: enc.encode(JSON.stringify(manifest)) },
    { name: "payload.json", data: enc.encode(payloadText) },
  ]);
  assert.throws(() => inspectBackup(zip), (e: any) => e.code === "unsupported-version");
});

test("merge skips existing ids, replace takes backup exactly", () => {
  const current = {
    notes: [mkNote({ id: "a", title: "Old A" }), mkNote({ id: "keep", title: "Keep" })],
    folders: [{ name: "Old", parent: null, createdAt: 1, color: "", icon: "" }],
    revisions: {},
  };
  const incoming = makePayload([mkNote({ id: "a", title: "New A" }), mkNote({ id: "c", title: "C" })]);
  const merged = planRestore(current, incoming, "merge");
  assert.equal(merged.added, 1);
  assert.equal(merged.skipped, 1);
  assert.equal(merged.notes.length, 3);
  assert.ok(merged.notes.some((n) => n.id === "keep"));
  assert.ok(merged.folders.some((f) => f.name === "Work"));
  const replaced = planRestore(current, incoming, "replace");
  assert.equal(replaced.notes.length, 2);
  assert.equal(replaced.folders.length, 1);
});

test("encrypted backups require the right passphrase", () => {
  const { zip } = createBackupArchive({ payload: makePayload([mkNote({ id: "x" })]), attachmentFiles: [], passphrase: "hunter2" });
  const inspected = inspectBackup(zip);
  assert.equal(inspected.manifest.encrypted, true);
  assert.throws(() => parseBackupPayload(inspected.payloadText), (e: any) => e.code === "needs-passphrase");
  assert.throws(() => parseBackupPayload(inspected.payloadText, "wrong"), (e: any) => e.code === "wrong-passphrase");
  const ok = parseBackupPayload(inspected.payloadText, "hunter2");
  assert.equal(ok.notes.length, 1);
});

test("sanitizePrefs strips secrets and device-bound fields", () => {
  const clean = sanitizePrefs(prefs);
  assert.equal(clean.passcodeHash, "");
  assert.equal(clean.pinSalt, "");
  assert.equal(clean.backupDirUri, "");
  assert.equal(clean.autoBackup, false);
  assert.equal(clean.themeId, "daylight");
});

test("backupFileName is timestamped", () => {
  assert.match(backupFileName(new Date(2026, 10, 22, 9, 5)), /^rama-open-notes-backup-2026-11-22-0905\.zip$/);
});
