import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ASSET_PREFIX, BACKUP_LIMITS, BackupError, backupFileName, createBackupArchive,
  decryptBackupFiles, inspectBackup, inspectBackupSource, openBackup, parseBackupPayload, planArtifactCleanup,
  planRestore, referencedAssetKeys, rewriteAssetPaths, sanitizePrefs, validatePayloadAssetReferences,
  type BackupPayload, type InspectedBackup,
} from "./backup.ts";
import { bytesToB64, createZip, readZip } from "./zip.ts";
import CryptoJS from "crypto-js";
import { deriveBackupKey } from "./backupCrypto.ts";
import type { Note, Preferences } from "./types.ts";

const enc = new TextEncoder();
const dec = new TextDecoder();

const mkNote = (over: Partial<Note>): Note => ({
  id: "n" + Math.random().toString(36).slice(2), title: "", body: "", folder: "",
  tags: [], color: "", images: [], files: [], remindAt: null, locked: false,
  pinHash: "", pinned: false, createdAt: 1, updatedAt: 1, deletedAt: null, ...over,
});

const prefs = {
  themeId: "plain-white", filterId: "none", sortBy: "updated", sortAsc: false,
  pinnedFirst: true, viewMode: "grid", passcodeHash: "SECRET",
  pinSalt: "salt", appLockTimeout: 0, defaultFolder: "", haptics: true,
  lastExportAt: 0, customTemplates: [], customThemes: [], translucency: 0,
  highContrast: false, wordGoal: 0, fontFamily: "", fontWeight: 600, language: "es", autoCorrect: true, shareToJournal: false,
  journalPrompt: false, dailyNoteAuto: false, streakFreeze: false,
  autoBackup: true, backupDirUri: "content://x", lastBackupAt: 5,
  lastManualBackupAt: 0, lastManualRestoreAt: 0, savedSearches: [],
  notifyOnThisDay: true, notifyStreakRisk: true, notifyWeeklyReport: true, notifyReview: true,
  reviewIntervalDays: 14, reviewMinWords: 100,
} as Preferences;

const noteA = mkNote({ id: "a", title: "Alpha", images: [`${ASSET_PREFIX}0`] });
const noteB = mkNote({ id: "b", title: "Beta", filePath: `${ASSET_PREFIX}1`, fileName: "doc.pdf", fileKind: "pdf" });

function makePayload(notes: Note[] = [noteA, noteB]): BackupPayload {
  return {
    version: 2, exportedAt: new Date().toISOString(), notes,
    folders: [{ name: "Work", parent: null, createdAt: 1, color: "", icon: "" }],
    prefs, revisions: notes.some((note) => note.id === "a") ? { a: [{ ts: 1, title: "t", body: "b" }] } : {},
    voiceMemos: [],
  };
}

const files = [
  { key: `${ASSET_PREFIX}0`, entry: "attachments/0_photo.png", name: "photo.png", dir: "images" as const, data: enc.encode("PNGDATA") },
  { key: `${ASSET_PREFIX}1`, entry: "attachments/1_doc.pdf", name: "doc.pdf", dir: "files" as const, mime: "application/pdf", data: enc.encode("PDFDATA") },
];

async function materializeInspectedFiles(inspected: InspectedBackup): Promise<Map<string, Uint8Array>> {
  const out = new Map<string, Uint8Array>();
  for (const [name, file] of inspected.files) out.set(name, file instanceof Uint8Array ? file : await file.read());
  return out;
}

function memoryZipSource(bytes: Uint8Array) {
  return {
    size: bytes.length,
    async open() {
      return {
        size: bytes.length,
        async read(offset: number, length: number) { return bytes.slice(offset, offset + length); },
        close() {},
      };
    },
  };
}

async function legacyEncryptedArchive(encryptAttachments: boolean): Promise<Uint8Array> {
  const passphrase = "hunter2";
  const salt = "0011223344556677";
  const key = CryptoJS.enc.Hex.parse(await deriveBackupKey(passphrase, salt));
  const encrypt = (value: string | Uint8Array) => {
    const iv = CryptoJS.lib.WordArray.random(16);
    const plain = CryptoJS.enc.Utf8.parse(typeof value === "string" ? value : bytesToB64(value));
    const data = CryptoJS.AES.encrypt(plain, key, { iv }).ciphertext.toString(CryptoJS.enc.Base64);
    return { salt, iv: iv.toString(CryptoJS.enc.Base64), data };
  };
  const payloadText = JSON.stringify({ enc: "aes-cbc-pbkdf2", ...encrypt(JSON.stringify(makePayload())) });
  const attachments = files.map((file) => ({
    key: file.key, entry: file.entry, name: file.name, dir: file.dir,
    ...(file.mime ? { mime: file.mime } : {}),
    ...(encryptAttachments ? {
      encrypted: true,
      size: file.data.length,
      sha256: CryptoJS.SHA256(CryptoJS.enc.Base64.parse(bytesToB64(file.data))).toString(),
    } : {}),
  }));
  const manifest = {
    format: "rama-open-notes-backup", appName: "Rama Open Notes",
    schemaVersion: encryptAttachments ? 2 : 1,
    exportedAt: new Date().toISOString(), noteCount: 2,
    checksum: CryptoJS.SHA256(payloadText).toString(), encrypted: true,
    ...(encryptAttachments ? { attachmentEncryption: "aes-cbc-pbkdf2", attachmentSalt: salt } : {}),
    attachments,
  };
  return createZip([
    { name: "manifest.json", data: enc.encode(JSON.stringify(manifest)) },
    { name: "payload.json", data: enc.encode(payloadText) },
    ...files.map((file) => ({
      name: file.entry,
      data: encryptAttachments ? enc.encode(JSON.stringify({ enc: "aes-cbc-pbkdf2", ...encrypt(file.data) })) : file.data,
    })),
  ]);
}

test("export → inspect → parse roundtrip preserves notes, manifest and attachments", async () => {
  const payloadWithMemo = makePayload();
  payloadWithMemo.voiceMemos = [{
    id: "memo-1",
    title: "Meeting notes",
    path: "file:///memos/meeting.m4a",
    mime: "audio/mp4",
    size: 120,
    duration: 30,
    createdAt: 1,
    noteId: "a",
  }];
  const { zip, manifest } = await createBackupArchive({ payload: payloadWithMemo, attachmentFiles: files });
  const inspected = inspectBackup(zip);
  assert.equal(inspected.manifest.appName, "Rama Open Notes");
  assert.equal(inspected.manifest.noteCount, 2);
  assert.equal(inspected.manifest.attachments.length, 2);
  assert.equal(inspected.files.get("attachments/0_photo.png")?.size, 7);
  const payload = await parseBackupPayload(inspected.payloadText);
  assert.equal(payload.notes.length, 2);
  assert.equal(payload.notes[0].images[0], `${ASSET_PREFIX}0`);
  assert.equal(payload.folders[0].name, "Work");
  assert.equal(payload.prefs.fontWeight, 600);
  assert.equal(payload.prefs.language, "es");
  assert.equal(payload.voiceMemos[0].noteId, "a");
  assert.equal(manifest.checksum.length, 64);
});

test("legacy backup preferences default the missing font weight", async () => {
  const raw = JSON.parse(JSON.stringify(makePayload())) as Record<string, unknown>;
  delete (raw.prefs as Record<string, unknown>).fontWeight;
  delete (raw.prefs as Record<string, unknown>).language;
  const payload = await parseBackupPayload(JSON.stringify(raw));
  assert.equal(payload.prefs.fontWeight, 400);
  assert.equal(payload.prefs.language, "en");
});

test("mini photo card sizes survive backup and reject invalid image indices", async () => {
  const miniNote = mkNote({ id: "mini-photos", images: [`${ASSET_PREFIX}0`, `${ASSET_PREFIX}1`], miniImageIndices: [1] });
  const restored = await parseBackupPayload(JSON.stringify(makePayload([miniNote])));
  assert.deepEqual(restored.notes[0].miniImageIndices, [1]);

  for (const miniImageIndices of [[2], [0, 0], [-1], [0.5]]) {
    const invalidPayload = makePayload([mkNote({ id: "bad-mini-photos", images: [`${ASSET_PREFIX}0`], miniImageIndices })]);
    await assert.rejects(
      parseBackupPayload(JSON.stringify(invalidPayload)),
      (error: any) => error instanceof BackupError && error.code === "invalid-file",
    );
  }
});

test("Pencil notes and strokes survive backup and reject unsafe path data", async () => {
  const pencilNote = mkNote({
    id: "pencil-note-owner",
    pencilNotes: [{
      id: "pencil-1",
      title: "Quick diagram",
      strokes: [
        { color: "#3B82F6", width: 4, points: "M 12.0 18.0 L 24.0 36.0", type: "pen" },
        { color: "#3A3A4A", width: 8, points: "M 32.0 40.0 L 42.0 52.0", type: "eraser" },
      ],
      createdAt: 10,
      updatedAt: 20,
    }],
  });
  const restored = await parseBackupPayload(JSON.stringify(makePayload([pencilNote])));
  assert.deepEqual(restored.notes[0].pencilNotes, pencilNote.pencilNotes);

  const invalidPencilNote = mkNote({
    id: "invalid-pencil-owner",
    pencilNotes: [{
      id: "pencil-invalid",
      title: "Invalid path",
      strokes: [{ color: "#3B82F6", width: 4, points: "M 1 2 L <script>" }],
      createdAt: 10,
      updatedAt: 20,
    }],
  });
  await assert.rejects(
    parseBackupPayload(JSON.stringify(makePayload([invalidPencilNote]))),
    (error: any) => error instanceof BackupError && error.code === "invalid-file",
  );
});

test("file-backed inspection preflights size and retains no attachment buffers", async () => {
  let oversizedOpens = 0;
  await assert.rejects(inspectBackupSource({
    size: BACKUP_LIMITS.MAX_ARCHIVE_BYTES + 1,
    open() { oversizedOpens++; throw new Error("must not open"); },
  }), (error: any) => error instanceof BackupError && error.code === "limit-exceeded");
  assert.equal(oversizedOpens, 0);

  const { zip } = await createBackupArchive({ payload: makePayload(), attachmentFiles: files });
  const reads: { offset: number; length: number }[] = [];
  const source = {
    size: zip.length,
    async open() {
      return {
        size: zip.length,
        async read(offset: number, length: number) {
          reads.push({ offset, length });
          return zip.slice(offset, offset + length);
        },
        close() {},
      };
    },
  };
  const inspected = await inspectBackupSource(source);
  assert.ok([...inspected.files.values()].every((file) => !(file instanceof Uint8Array)));
  const offsets = files.map((file) => {
    const marker = file.data;
    outer: for (let offset = 0; offset + marker.length <= zip.length; offset++) {
      for (let i = 0; i < marker.length; i++) if (zip[offset + i] !== marker[i]) continue outer;
      return offset;
    }
    throw new Error("Missing attachment marker");
  });
  const overlaps = (index: number) => reads.some((read) =>
    read.offset < offsets[index] + files[index].data.length && offsets[index] < read.offset + read.length);
  assert.equal(overlaps(0), false);
  assert.equal(overlaps(1), false);

  const opened = await openBackup(inspected);
  reads.length = 0;
  assert.deepEqual(await opened.decryptFile(opened.manifest.attachments[0]), files[0].data);
  assert.equal(overlaps(0), true);
  assert.equal(overlaps(1), false);
});

test("lazy attachment access checks CRC without caching plaintext in inspected state", async () => {
  const { zip } = await createBackupArchive({ payload: makePayload(), attachmentFiles: files });
  const inspected = inspectBackup(zip);
  const opened = await openBackup(inspected);
  const marker = files[0].data;
  outer: for (let offset = 0; offset + marker.length <= zip.length; offset++) {
    for (let i = 0; i < marker.length; i++) if (zip[offset + i] !== marker[i]) continue outer;
    zip[offset] ^= 0xff;
    break;
  }
  await assert.rejects(opened.decryptFile(opened.manifest.attachments[0]),
    (error: any) => error instanceof BackupError && error.code === "invalid-file" && /CRC mismatch/.test(error.message));
});

test("rejects non-zip / unrelated files", () => {
  assert.throws(() => inspectBackup(enc.encode("hello world, not a zip")), (e: any) => e instanceof BackupError && e.code === "invalid-file");
  const zip = createZip([{ name: "readme.txt", data: enc.encode("hi") }]);
  assert.throws(() => inspectBackup(zip), /not a Rama Open Notes backup/i);
});

test("rejects checksum mismatch (corrupted payload)", () => {
  const manifest = {
    format: "rama-open-notes-backup", appName: "Rama Open Notes", schemaVersion: 1,
    exportedAt: new Date().toISOString(), noteCount: 0, checksum: "deadbeef".padEnd(64, "0"), encrypted: false, attachments: [],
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

test("voice memo metadata and audio assets round-trip through backup planning", async () => {
  const memoPath = `${ASSET_PREFIX}memo-audio`;
  const payload = await parseBackupPayload(JSON.stringify({
    ...makePayload([]),
    voiceMemos: [{
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      title: "Morning idea",
      path: memoPath,
      mime: "audio/mp4",
      size: 12,
      duration: 9,
      createdAt: 1_798_000_000_000,
    }],
  }));
  assert.deepEqual([...referencedAssetKeys(payload)], [memoPath]);
  rewriteAssetPaths(payload, new Map([[memoPath, "file:///memos/morning.m4a"]]));
  const plan = planRestore({ notes: [], folders: [], revisions: {}, voiceMemos: [] }, payload, "replace");
  assert.equal(plan.voiceMemos[0].title, "Morning idea");
  assert.equal(plan.voiceMemos[0].path, "file:///memos/morning.m4a");
});

test("encrypted backups require the right passphrase", async () => {
  const { zip } = await createBackupArchive({ payload: makePayload([mkNote({ id: "x" })]), attachmentFiles: [], passphrase: "hunter2" });
  const inspected = inspectBackup(zip);
  assert.equal(inspected.manifest.encrypted, true);
  await assert.rejects(parseBackupPayload(inspected.payloadText), (e: any) => e.code === "needs-passphrase");
  await assert.rejects(parseBackupPayload(inspected.payloadText, "wrong"), (e: any) => e.code === "wrong-passphrase");
  const ok = await parseBackupPayload(inspected.payloadText, "hunter2");
  assert.equal(ok.notes.length, 1);
});

test("locked-note exports require a passphrase and never restore PIN verifiers", async () => {
  const locked = mkNote({ id: "locked", body: "private", locked: true, pinHash: "hash", pinSalt: "salt" });
  await assert.rejects(
    createBackupArchive({ payload: makePayload([locked]), attachmentFiles: [] }),
    (e: any) => e.code === "needs-passphrase",
  );
  const { zip } = await createBackupArchive({ payload: makePayload([locked]), attachmentFiles: [], passphrase: "hunter2" });
  const restored = await openBackup(inspectBackup(zip), "hunter2");
  assert.equal(restored.payload.notes[0].body, "private");
  assert.equal(restored.payload.notes[0].locked, false);
  assert.equal(restored.payload.notes[0].pinHash, "");
  assert.equal(restored.payload.notes[0].pinSalt, undefined);
});

test("sanitizePrefs strips secrets and device-bound fields", () => {
  const clean = sanitizePrefs({ ...prefs, textScale: 1.5 } as Preferences);
  assert.equal(clean.passcodeHash, "");
  assert.equal(clean.pinSalt, "");
  assert.equal(clean.backupDirUri, "");
  assert.equal("textScale" in clean, false);
  assert.equal(clean.autoBackup, false);
  assert.equal(clean.themeId, "plain-white");
  assert.equal(clean.reviewIntervalDays, 14);
  assert.equal(clean.reviewMinWords, 100);
});

test("restore preserves review settings and defaults missing values", async () => {
  const payload = JSON.parse(JSON.stringify(makePayload([])));
  const restored = await parseBackupPayload(JSON.stringify(payload));
  assert.equal(restored.prefs.themeId, "plain-white");
  assert.equal(restored.prefs.reviewIntervalDays, 14);
  assert.equal(restored.prefs.reviewMinWords, 100);

  delete payload.prefs.reviewIntervalDays;
  delete payload.prefs.reviewMinWords;
  const defaults = await parseBackupPayload(JSON.stringify(payload));
  assert.equal(defaults.prefs.themeId, "plain-white");
  assert.equal(defaults.prefs.reviewIntervalDays, 7);
  assert.equal(defaults.prefs.reviewMinWords, 50);
});

test("restore rejects out-of-range review settings", async () => {
  for (const [key, value] of [["reviewIntervalDays", 0], ["reviewIntervalDays", 366], ["reviewMinWords", 0], ["reviewMinWords", 1_000_001]] as const) {
    const payload = JSON.parse(JSON.stringify(makePayload([])));
    payload.prefs[key] = value;
    await assert.rejects(parseBackupPayload(JSON.stringify(payload)), (error: any) => error instanceof BackupError && error.code === "invalid-file");
  }
});

test("restore preserves saved searches, high contrast, and normalized tags", async () => {
  const payload = JSON.parse(JSON.stringify(makePayload()));
  payload.prefs.highContrast = true;
  payload.prefs.savedSearches = [
    { id: "search-work", name: "Active work", query: "plan is:open", folder: "Work", tag: "work", archived: false },
  ];
  payload.notes[0].tags = [" Work ", "work", "Two Words"];
  const restored = await parseBackupPayload(JSON.stringify(payload));
  assert.equal(restored.prefs.highContrast, true);
  assert.deepEqual(restored.prefs.savedSearches, payload.prefs.savedSearches);
  assert.deepEqual(restored.notes[0].tags, ["work", "two-words"]);
});

test("restore migrates inline widgets and preserves standalone widget data", async () => {
  const payload = JSON.parse(JSON.stringify(makePayload([
    mkNote({
      id: "widgets",
      body: "Keep this text\n\n::date::\n\n::tasks::\n- [ ] Plan\n- [x] Ship\n::end::\n\n::link::https://example.com",
    }),
    mkNote({
      id: "standalone",
      widgets: [
        { id: "widget-1", type: "code", lang: "ts", code: "const answer = 42;" },
        { id: "tasks-1", type: "tasks", items: [{
          id: "task-1",
          text: "Ship manager",
          done: false,
          notes: "Keep it attached to this note",
          createdAt: 1_798_426_492_000,
          completedAt: null,
          sharedFolderName: "Work",
          subtasks: [{ id: "subtask-1", text: "Add tests", done: true }],
        }] },
      ],
    }),
  ])));
  payload.revisions = {
    standalone: [{ ts: 1, title: "Earlier", body: "", widgets: [{ id: "date-old", type: "date", format: "iso" }] }],
  };
  const restored = await parseBackupPayload(JSON.stringify(payload));

  assert.equal(restored.notes[0].body, "Keep this text");
  assert.deepEqual(restored.notes[0].widgets?.map((widget) => widget.type), ["date", "tasks", "link"]);
  const tasks = restored.notes[0].widgets?.find((widget) => widget.type === "tasks");
  assert.equal(tasks?.type, "tasks");
  if (tasks?.type === "tasks") assert.deepEqual(tasks.items.map(({ text, done }) => ({ text, done })), [
    { text: "Plan", done: false },
    { text: "Ship", done: true },
  ]);
  assert.deepEqual(restored.notes[1].widgets, [
    { id: "widget-1", type: "code", lang: "ts", code: "const answer = 42;" },
    {
      id: "tasks-1",
      type: "tasks",
      items: [{
        id: "task-1",
        text: "Ship manager",
        done: false,
        notes: "Keep it attached to this note",
        createdAt: 1_798_426_492_000,
        completedAt: null,
        sharedFolderName: "Work",
        subtasks: [{ id: "subtask-1", text: "Add tests", done: true }],
      }],
    },
  ]);
  assert.deepEqual(restored.revisions.standalone[0].widgets, [{ id: "date-old", type: "date", format: "iso" }]);
});

test("restore defaults optional saved searches and rejects malformed searches", async () => {
  const payload = JSON.parse(JSON.stringify(makePayload([])));
  delete payload.prefs.savedSearches;
  delete payload.prefs.highContrast;
  const defaults = await parseBackupPayload(JSON.stringify(payload));
  assert.deepEqual(defaults.prefs.savedSearches, []);
  assert.equal(defaults.prefs.highContrast, false);

  for (const search of [{ id: "bad", name: "", query: "x" }, { id: "bad", name: "Name", query: "" }, { id: "__proto__", name: "Name", query: "x" }]) {
    const invalid = JSON.parse(JSON.stringify(makePayload([])));
    invalid.prefs.savedSearches = [search];
    await assert.rejects(parseBackupPayload(JSON.stringify(invalid)), (error: any) => error instanceof BackupError && error.code === "invalid-file");
  }
});

test("backupFileName is timestamped", () => {
  assert.match(backupFileName(new Date(2026, 10, 22, 9, 5)), /^rama-open-notes-backup-2026-11-22-0905\.zip$/);
});

test("encrypted backups hide metadata, encrypt attachments and verify plaintext hashes", async () => {
  const { zip, manifest } = await createBackupArchive({ payload: makePayload(), attachmentFiles: files, passphrase: "hunter2" });
  assert.equal(manifest.attachmentEncryption, "aes-cbc-hmac-pbkdf2");
  assert.equal(manifest.noteCount, 0);
  assert.deepEqual(manifest.attachments, []);
  assert.ok(manifest.encryptedManifest);
  const inspected = await inspectBackupSource(memoryZipSource(zip));
  const opened = await openBackup(inspected, "hunter2");
  assert.ok(opened.manifest.attachments.every((meta) => meta.encrypted && meta.sha256 && meta.size !== undefined));
  for (const [index, file] of files.entries()) {
    const meta = opened.manifest.attachments[index];
    assert.notEqual(meta.entry, file.entry);
    const raw = dec.decode(await inspected.files.get(meta.entry)!.read());
    assert.ok(!raw.includes(dec.decode(file.data)));
    assert.equal(JSON.parse(raw).enc, "aes-cbc-hmac-pbkdf2");
    assert.equal(meta.size, file.data.length);
  }
  const plaintext = await decryptBackupFiles(inspected, "hunter2");
  assert.deepEqual(plaintext.get(opened.manifest.attachments[0].entry), files[0].data);
  assert.deepEqual(plaintext.get(opened.manifest.attachments[1].entry), files[1].data);
  await assert.rejects(decryptBackupFiles(inspected, "wrong"), (e: any) => e.code === "wrong-passphrase");

  const badHash = "0".repeat(64);
  const tampered = {
    ...inspected,
    manifest: {
      ...opened.manifest,
      attachments: opened.manifest.attachments.map((meta, i) => i === 0 ? { ...meta, sha256: badHash } : meta),
    },
  };
  await assert.rejects(decryptBackupFiles(tampered, "hunter2"), (e: any) => e.code === "checksum-mismatch");
});

test("legacy plaintext and encrypted archives remain restorable", async () => {
  const plain = await createBackupArchive({ payload: makePayload(), attachmentFiles: files });
  const plainInspected = inspectBackup(plain.zip);
  const oldPlainManifest = {
    ...plainInspected.manifest,
    schemaVersion: 1,
    attachments: plainInspected.manifest.attachments.map(({ key, entry, name, dir, mime }) => ({ key, entry, name, dir, mime })),
  };
  const oldPlainZip = createZip([
    { name: "manifest.json", data: enc.encode(JSON.stringify(oldPlainManifest)) },
    { name: "payload.json", data: enc.encode(plainInspected.payloadText) },
    ...(await materializeInspectedFiles(plainInspected)).entries().map(([name, data]) => ({ name, data })),
  ]);
  const oldPlain = inspectBackup(oldPlainZip);
  assert.equal((await parseBackupPayload(oldPlain.payloadText)).notes.length, 2);
  assert.deepEqual((await decryptBackupFiles(oldPlain)).get(files[0].entry), files[0].data);

  const oldPayloadOnly = inspectBackup(await legacyEncryptedArchive(false));
  assert.equal((await parseBackupPayload(oldPayloadOnly.payloadText, "hunter2")).notes.length, 2);
  assert.deepEqual((await decryptBackupFiles(oldPayloadOnly, "hunter2")).get(files[1].entry), files[1].data);

  const oldEncrypted = await inspectBackupSource(memoryZipSource(await legacyEncryptedArchive(true)));
  assert.equal((await parseBackupPayload(oldEncrypted.payloadText, "hunter2")).notes.length, 2);
  assert.deepEqual((await decryptBackupFiles(oldEncrypted, "hunter2")).get(files[1].entry), files[1].data);
});

test("restore parsing rejects malformed notes, folders, revisions and preferences", async () => {
  const cases: ((payload: any) => void)[] = [
    (p) => { p.notes = {}; },
    (p) => { p.notes[0].id = ""; },
    (p) => { p.notes[0].id = "toString"; },
    (p) => { p.notes[0].body = 42; },
    (p) => { p.notes[0].images = ["../../secret.png"]; },
    (p) => { p.notes[1].id = p.notes[0].id; },
    (p) => { p.folders[0].parent = p.folders[0].name; },
    (p) => { p.revisions.a = [{ title: "missing timestamp" }]; },
    (p) => { p.revisions.orphan = [{ ts: 1, title: "", body: "" }]; },
    (p) => { p.revisions = JSON.parse('{"__proto__":[]}'); },
    (p) => { p.prefs.themeId = 7; },
  ];
  for (const mutate of cases) {
    const payload = JSON.parse(JSON.stringify(makePayload()));
    mutate(payload);
    await assert.rejects(parseBackupPayload(JSON.stringify(payload)), (e: any) => e instanceof BackupError && e.code === "invalid-file");
  }
});

test("restore resource limits reject excessive notes, folders, revisions and attachments", async () => {
  const manyNotes = Array.from({ length: BACKUP_LIMITS.MAX_NOTES + 1 }, (_, i) => mkNote({ id: `limit-${i}` }));
  await assert.rejects(parseBackupPayload(JSON.stringify(makePayload(manyNotes))), (e: any) => e.code === "limit-exceeded");

  const manyFolders = Array.from({ length: BACKUP_LIMITS.MAX_FOLDERS + 1 }, (_, i) => ({
    name: `folder-${i}`, parent: null, createdAt: 1, color: "", icon: "",
  }));
  const folderPayload = makePayload([]);
  folderPayload.folders = manyFolders;
  await assert.rejects(parseBackupPayload(JSON.stringify(folderPayload)), (e: any) => e.code === "limit-exceeded");

  const manyRevisions = Array.from({ length: BACKUP_LIMITS.MAX_REVISIONS_PER_NOTE + 1 }, (_, i) => ({ ts: i, title: "", body: "" }));
  const revisionPayload = makePayload([]);
  revisionPayload.revisions = { a: manyRevisions };
  await assert.rejects(parseBackupPayload(JSON.stringify(revisionPayload)), (e: any) => e.code === "limit-exceeded");

  const manyAttachments = Array.from({ length: BACKUP_LIMITS.MAX_ATTACHMENTS + 1 }, (_, i) => ({
    key: `${ASSET_PREFIX}${i}`, entry: `attachments/${i}.bin`, name: `${i}.bin`, dir: "files" as const, data: new Uint8Array(),
  }));
  await assert.rejects(createBackupArchive({ payload: makePayload([]), attachmentFiles: manyAttachments }), (e: any) => e.code === "limit-exceeded");
});

test("inspection rejects missing, duplicate and unexpected attachment entries", async () => {
  const { zip } = await createBackupArchive({ payload: makePayload(), attachmentFiles: files });
  const inspected = inspectBackup(zip);
  const payloadEntry = { name: "payload.json", data: enc.encode(inspected.payloadText) };
  const attachmentEntries = [...(await materializeInspectedFiles(inspected)).entries()].map(([name, data]) => ({ name, data }));

  const missingZip = createZip([
    { name: "manifest.json", data: enc.encode(JSON.stringify(inspected.manifest)) },
    payloadEntry,
    attachmentEntries[0],
  ]);
  assert.throws(() => inspectBackup(missingZip), (e: any) => e.code === "invalid-file");

  const duplicateManifest = {
    ...inspected.manifest,
    attachments: inspected.manifest.attachments.map((meta, i) => i === 1 ? { ...meta, key: inspected.manifest.attachments[0].key } : meta),
  };
  const duplicateZip = createZip([
    { name: "manifest.json", data: enc.encode(JSON.stringify(duplicateManifest)) },
    payloadEntry,
    ...attachmentEntries,
  ]);
  assert.throws(() => inspectBackup(duplicateZip), (e: any) => e.code === "invalid-file");

  const unexpectedZip = createZip([
    { name: "manifest.json", data: enc.encode(JSON.stringify(inspected.manifest)) },
    payloadEntry,
    ...attachmentEntries,
    { name: "attachments/unlisted.bin", data: enc.encode("bad") },
  ]);
  assert.throws(() => inspectBackup(unexpectedZip), (e: any) => e.code === "invalid-file");
});

test("ZIP traversal names are rejected by the reader", () => {
  const safeName = "attachments/aaaaaaaa";
  const unsafeName = "attachments/../../xx";
  assert.equal(safeName.length, unsafeName.length);
  const zip = createZip([{ name: safeName, data: enc.encode("data") }]);
  const safeBytes = enc.encode(safeName);
  const unsafeBytes = enc.encode(unsafeName);
  for (let i = 0; i + safeBytes.length <= zip.length; i++) {
    if (safeBytes.every((byte, j) => zip[i + j] === byte)) zip.set(unsafeBytes, i);
  }
  assert.throws(() => readZip(zip), /Unsafe ZIP entry name/);
});

test("asset references must resolve and cleanup retains shared or foreign paths", async () => {
  const payload = makePayload();
  const { manifest } = await createBackupArchive({ payload, attachmentFiles: files });
  validatePayloadAssetReferences(payload, manifest);
  assert.throws(() => validatePayloadAssetReferences(payload, { ...manifest, attachments: [] }), (e: any) => e.code === "invalid-file");
  const unresolved = JSON.parse(JSON.stringify(payload)) as BackupPayload;
  assert.throws(() => rewriteAssetPaths(unresolved, new Map([[`${ASSET_PREFIX}0`, "file:///new.png"]])), (e: any) => e.code === "invalid-file");

  const root = "file:///documents/";
  const shared = `${root}images/shared.png`;
  const obsolete = `${root}images/obsolete.png`;
  const obsoleteFile = `${root}files/obsolete.pdf`;
  const previous = [
    mkNote({ id: "old", images: [shared, obsolete, "/outside.png", "content://provider/file", `${ASSET_PREFIX}0`, `${root}images/../escape.png`] }),
    mkNote({ id: "old-file", files: [{ id: "f", name: "same.pdf", path: shared, mime: "", size: 1 }, { id: "g", name: "old.pdf", path: obsoleteFile, mime: "", size: 1 }] }),
  ];
  const next = [mkNote({ id: "new", images: [shared] })];
  assert.deepEqual(planArtifactCleanup(previous, next, root), [obsolete, obsoleteFile]);
});


test("sanitizePrefs preserves theme packs but resets unsupported selected themes", () => {
  const validTheme = {
    id: "pack:ocean", name: "Ocean", mode: "dark",
    colors: {
      window: "#101820", sidebar: "#0b1117", card: "#17232d",
      border: "#30404d", text: "#eff6ff", muted: "#9ca3af", accent: "#38bdf8",
    },
  };
  const validCollection = {
    id: "collection-work", name: "Work > 10 words", icon: "albums-outline",
    rules: [{ type: "folder", operator: "equals", value: "Work" }],
  };
  const clean = sanitizePrefs({
    ...prefs,
    themeId: "pack:ocean",
    customThemes: [validTheme, validTheme, { ...validTheme, id: "invalid", colors: { accent: "url(javascript:1)" } }],
    customTemplates: [
      { name: "Daily", body: "# {{date}}" },
      { name: " daily ", body: "duplicate name" },
      { name: "", body: "invalid" },
    ],
    savedSearches: [
      { id: "folder-only", name: "Work folder", query: "", folder: "Work", tag: null, archived: false },
      { id: "empty", name: "Empty", query: "", folder: null, tag: null, archived: false },
    ],
    smartCollections: [validCollection, validCollection, { id: "bad", name: "Bad", rules: [{ type: "nope", operator: "equals", value: "x" }] }],
  } as Preferences);
  assert.equal(clean.themeId, "pack:ocean");
  assert.equal(clean.customThemes.length, 1);
  assert.equal(clean.customTemplates.length, 1);
  assert.deepEqual(clean.savedSearches.map((item) => item.id), ["folder-only"]);
  assert.equal(clean.smartCollections.length, 1);
});

test("sanitizePrefs migrates missing custom theme references to the default", () => {
  const clean = sanitizePrefs({
    ...prefs,
    themeId: "pack:missing",
    customThemes: [],
  } as Preferences);
  assert.equal(clean.themeId, "plain-white");
});

test("legacy automatic appearance maps to an independent light or dark theme", async () => {
  const payload = JSON.parse(JSON.stringify(makePayload([])));
  payload.prefs.themeId = "system";
  payload.prefs.darkMode = true;
  const dark = await parseBackupPayload(JSON.stringify(payload));
  assert.equal(dark.prefs.themeId, "plain-dark");

  payload.prefs.darkMode = false;
  const light = await parseBackupPayload(JSON.stringify(payload));
  assert.equal(light.prefs.themeId, "plain-white");
});
