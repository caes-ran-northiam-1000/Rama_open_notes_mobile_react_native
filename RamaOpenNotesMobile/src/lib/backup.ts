import CryptoJS from "crypto-js";
import { createZip, readZip, type ZipEntry } from "./zip.ts";
import type { Folder, Note, NoteRevision, Preferences } from "./types";

export const BACKUP_APP_NAME = "Rama Open Notes";
export const BACKUP_FORMAT = "rama-open-notes-backup";
export const BACKUP_SCHEMA_VERSION = 1;
export const PAYLOAD_VERSION = 2;
export const ASSET_PREFIX = "rama-asset://";
export const MANIFEST_ENTRY = "manifest.json";
export const PAYLOAD_ENTRY = "payload.json";
export const ATTACHMENT_DIR = "attachments/";

export class BackupError extends Error {
  code: string;
  constructor(code: string, message: string) { super(message); this.code = code; }
}

export interface BackupAttachmentMeta {
  key: string;          // ASSET_PREFIX + entry name, as referenced inside payload notes
  entry: string;        // zip entry path
  name: string;         // original file name
  dir: "images" | "files";
  mime?: string;
}

export interface BackupManifest {
  format: typeof BACKUP_FORMAT;
  appName: typeof BACKUP_APP_NAME;
  schemaVersion: number;
  exportedAt: string;   // ISO-8601
  noteCount: number;
  checksum: string;     // SHA-256 hex of payload.json entry contents
  encrypted: boolean;
  attachments: BackupAttachmentMeta[];
}

export interface BackupPayload {
  version: number;
  exportedAt: string;
  notes: Note[];
  folders: Folder[];
  prefs: Preferences;
  revisions: Record<string, NoteRevision[]>;
}

export interface BackupFileEntry { key: string; entry: string; name: string; dir: "images" | "files"; mime?: string; data: Uint8Array }

const enc = new TextEncoder();
const dec = new TextDecoder();

function sha256Hex(text: string): string {
  return CryptoJS.SHA256(text).toString();
}

// ---- optional passphrase encryption (AES-CBC + PBKDF2-SHA256) ----

const PBKDF2_ITERATIONS = 10000;

function deriveKey(passphrase: string, salt: string): any {
  return CryptoJS.PBKDF2(passphrase, salt, { keySize: 256 / 32, iterations: PBKDF2_ITERATIONS, hasher: CryptoJS.algo.SHA256 });
}

function encryptPayload(text: string, passphrase: string): { salt: string; iv: string; data: string } {
  const salt = CryptoJS.lib.WordArray.random(8).toString();
  const iv = CryptoJS.lib.WordArray.random(16);
  const key = deriveKey(passphrase, salt);
  const cipher = CryptoJS.AES.encrypt(text, key, { iv }).toString();
  return { salt, iv: iv.toString(CryptoJS.enc.Base64), data: cipher };
}

function decryptPayload(encObj: { salt: string; iv: string; data: string }, passphrase: string): string {
  try {
    const key = deriveKey(passphrase, encObj.salt);
    const bytes = CryptoJS.AES.decrypt(encObj.data, key, { iv: CryptoJS.enc.Base64.parse(encObj.iv) });
    const out = bytes.toString(CryptoJS.enc.Utf8);
    if (!out) throw new Error("empty");
    return out;
  } catch {
    throw new BackupError("wrong-passphrase", "Wrong backup passphrase or corrupted encrypted payload");
  }
}

/** Preferences fields that must never leave the device or be restored onto another one. */
export function sanitizePrefs(prefs: Preferences): Preferences {
  return {
    ...prefs,
    passcodeHash: "",
    pinSalt: "",
    backupDirUri: "",
    autoBackup: false,
    lastBackupAt: 0,
  };
}

/** Build the .zip archive bytes for a backup. Pure — no device APIs. */
export function createBackupArchive(opts: {
  payload: BackupPayload;
  attachmentFiles: BackupFileEntry[];
  passphrase?: string;
}): { zip: Uint8Array; manifest: BackupManifest } {
  const payloadJson = JSON.stringify(opts.payload);
  const passphrase = opts.passphrase?.trim();
  const encrypted = !!passphrase;
  const payloadText = encrypted
    ? JSON.stringify({ enc: "aes-cbc-pbkdf2", ...encryptPayload(payloadJson, passphrase!) })
    : payloadJson;

  const manifest: BackupManifest = {
    format: BACKUP_FORMAT,
    appName: BACKUP_APP_NAME,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: opts.payload.exportedAt,
    noteCount: opts.payload.notes.length,
    checksum: sha256Hex(payloadText),
    encrypted,
    attachments: opts.attachmentFiles.map(({ key, entry, name, dir, mime }) => ({ key, entry, name, dir, mime })),
  };

  const entries: ZipEntry[] = [
    { name: MANIFEST_ENTRY, data: enc.encode(JSON.stringify(manifest, null, 2)) },
    { name: PAYLOAD_ENTRY, data: enc.encode(payloadText) },
    ...opts.attachmentFiles.map((f) => ({ name: f.entry, data: f.data })),
  ];
  return { zip: createZip(entries), manifest };
}

export interface InspectedBackup {
  manifest: BackupManifest;
  payloadText: string;
  files: Map<string, Uint8Array>; // attachment entry name → bytes
}

/** Unpack + validate a backup archive. Throws BackupError with a machine-readable code. */
export function inspectBackup(bytes: Uint8Array): InspectedBackup {
  let entries;
  try { entries = readZip(bytes); }
  catch (e: any) { throw new BackupError("invalid-file", e?.message?.includes("ZIP") ? "Not a Rama Open Notes backup file" : `Unreadable backup: ${e?.message ?? "unknown error"}`); }

  const byName = new Map(entries.map((e) => [e.name, e]));
  const manifestEntry = byName.get(MANIFEST_ENTRY);
  const payloadEntry = byName.get(PAYLOAD_ENTRY);
  if (!manifestEntry || !payloadEntry) throw new BackupError("invalid-file", "Not a Rama Open Notes backup file");

  let manifest: BackupManifest;
  try { manifest = JSON.parse(dec.decode(manifestEntry.data)); }
  catch { throw new BackupError("invalid-file", "Backup manifest is corrupted"); }

  if (manifest?.format !== BACKUP_FORMAT || manifest?.appName !== BACKUP_APP_NAME) {
    throw new BackupError("invalid-file", "This file is not a Rama Open Notes backup");
  }
  if (typeof manifest.schemaVersion !== "number") throw new BackupError("invalid-file", "Backup manifest is missing a schema version");
  if (manifest.schemaVersion > BACKUP_SCHEMA_VERSION) {
    throw new BackupError("unsupported-version", "This backup was made by a newer version of the app — please update Rama Open Notes");
  }

  const payloadText = dec.decode(payloadEntry.data);
  if (sha256Hex(payloadText) !== manifest.checksum) {
    throw new BackupError("checksum-mismatch", "Backup failed its integrity check — the file is corrupted or truncated");
  }

  const files = new Map<string, Uint8Array>();
  for (const e of entries) if (e.name.startsWith(ATTACHMENT_DIR)) files.set(e.name, e.data);
  return { manifest, payloadText, files };
}

/** Decrypt (if needed) and parse the payload JSON. */
export function parseBackupPayload(payloadText: string, passphrase?: string): BackupPayload {
  let text = payloadText;
  try {
    const probe = JSON.parse(text);
    if (probe && typeof probe === "object" && probe.enc === "aes-cbc-pbkdf2") {
      if (!passphrase?.trim()) throw new BackupError("needs-passphrase", "This backup is encrypted — enter its passphrase");
      text = decryptPayload(probe, passphrase.trim());
    }
  } catch (e) {
    if (e instanceof BackupError) throw e;
    throw new BackupError("invalid-file", "Backup payload is not valid JSON");
  }
  let data: any;
  try { data = JSON.parse(text); }
  catch { throw new BackupError("invalid-file", "Backup payload is not valid JSON"); }
  if (!data || typeof data !== "object" || !Array.isArray(data.notes)) {
    throw new BackupError("invalid-file", "Backup payload is missing notes data");
  }
  const v = typeof data.version === "number" ? data.version : 1;
  if (v > PAYLOAD_VERSION) throw new BackupError("unsupported-version", "This backup was made by a newer version of the app — please update Rama Open Notes");
  return {
    version: v,
    exportedAt: typeof data.exportedAt === "string" ? data.exportedAt : "",
    notes: data.notes,
    folders: Array.isArray(data.folders) ? data.folders : [],
    prefs: (data.prefs && typeof data.prefs === "object" ? data.prefs : {}) as Preferences,
    revisions: data.revisions && typeof data.revisions === "object" ? data.revisions : {},
  };
}

// ---- merge / replace planning (pure) ----

export interface RestorePlan {
  notes: Note[];
  folders: Folder[];
  revisions: Record<string, NoteRevision[]>;
  added: number;
  skipped: number;
}

/** Merge incoming notes into current state (skip existing ids) or replace entirely. */
export function planRestore(
  current: { notes: Note[]; folders: Folder[]; revisions: Record<string, NoteRevision[]> },
  incoming: BackupPayload,
  mode: "merge" | "replace",
): RestorePlan {
  if (mode === "replace") {
    return {
      notes: incoming.notes,
      folders: incoming.folders,
      revisions: incoming.revisions,
      added: incoming.notes.length,
      skipped: 0,
    };
  }
  const ids = new Set(current.notes.map((n) => n.id));
  const fresh = incoming.notes.filter((n) => n && typeof n.id === "string" && !ids.has(n.id));
  const revisions = { ...current.revisions };
  for (const n of fresh) {
    const revs = incoming.revisions?.[n.id];
    if (Array.isArray(revs) && revs.length && !revisions[n.id]) revisions[n.id] = revs;
  }
  const folders = [...current.folders];
  for (const f of incoming.folders ?? []) {
    if (f && typeof f.name === "string" && !folders.some((x) => x.name === f.name && x.parent === (f.parent ?? null))) {
      folders.push({ name: f.name, parent: f.parent ?? null, createdAt: f.createdAt ?? Date.now(), color: f.color ?? "", icon: f.icon ?? "" });
    }
  }
  return { notes: [...current.notes, ...fresh], folders, revisions, added: fresh.length, skipped: incoming.notes.length - fresh.length };
}

export function backupFileName(d: Date = new Date()): string {
  const p = (x: number) => String(x).padStart(2, "0");
  return `rama-open-notes-backup-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.zip`;
}
