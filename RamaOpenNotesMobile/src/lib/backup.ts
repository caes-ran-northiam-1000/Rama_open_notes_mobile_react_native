import CryptoJS from "crypto-js";
import {
  b64ToBytes, bytesToB64, isSafeZipEntryName, openZipArchive, openZipBytes, writeZip,
  ZipLimitError, ZipRandomAccessUnavailableError,
  type ZipArchive, type ZipEntry, type ZipEntryHandle, type ZipRandomAccessSource,
} from "./zip.ts";
import {
  BACKUP_CIPHER, BACKUP_PBKDF2_ITERATIONS, decryptBackupValue,
  deriveBackupKey, encryptBackupValue,
  type BackupCipherEnvelope,
} from "./backupCrypto.ts";
import type { Folder, Note, NoteRevision, NoteWidget, NoteWidgetTask, PencilNote, PencilStroke, Preferences, VoiceMemo } from "./types.ts";
import type { SmartCollection } from "./smartCollections.ts";
import { normalizeTags } from "./tags.ts";
import { DEFAULT_THEME_ID, normalizeCustomTheme, normalizeCustomThemes, normalizeThemeId } from "./shellTheme.ts";
import { normalizeCustomTemplates } from "./templates.ts";
import { normalizeSavedSearches } from "./savedSearches.ts";
import { normalizeSmartCollections } from "./smartCollections.ts";
import { uid } from "./id.ts";
import { extractInlineWidgets } from "./widgets.ts";
import { DEFAULT_APP_LANGUAGE, normalizeAppLanguage } from "./languages.ts";


export const BACKUP_APP_NAME = "Rama Open Notes";
export const BACKUP_FORMAT = "rama-open-notes-backup";
export const BACKUP_SCHEMA_VERSION = 3;
export const PAYLOAD_VERSION = 2;
export const ASSET_PREFIX = "rama-asset://";
export const MANIFEST_ENTRY = "manifest.json";
export const PAYLOAD_ENTRY = "payload.json";
export const ATTACHMENT_DIR = "attachments/";
export const ATTACHMENT_ENCRYPTION = BACKUP_CIPHER;
const LEGACY_ATTACHMENT_ENCRYPTION = "aes-cbc-pbkdf2";

const MIB = 1024 * 1024;
const BACKUP_ZIP_READ_CHUNK_BYTES = 64 * 1024;

export const BACKUP_LIMITS = Object.freeze({
  MAX_ARCHIVE_BYTES: 512 * MIB,
  MAX_MANIFEST_BYTES: 2 * MIB,
  MAX_PAYLOAD_BYTES: 64 * MIB,
  MAX_PAYLOAD_ENTRY_BYTES: Math.ceil(64 * MIB * 4 / 3) + 64 * 1024,
  MAX_ATTACHMENT_BYTES: 64 * MIB,
  MAX_ATTACHMENT_ENTRY_BYTES: Math.ceil(64 * MIB * 4 / 3) + 64 * 1024,
  MAX_TOTAL_ATTACHMENT_BYTES: 256 * MIB,
  MAX_ATTACHMENTS: 2000,
  MAX_ATTACHMENT_REFERENCES: 10000,
  MAX_NOTES: 10000,
  MAX_FOLDERS: 2000,
  MAX_REVISIONS_PER_NOTE: 200,
  MAX_REVISIONS_TOTAL: 50000,
  MAX_IMAGES_PER_NOTE: 200,
  MAX_FILES_PER_NOTE: 100,
  MAX_WIDGETS_PER_NOTE: 100,
  MAX_WIDGET_TASKS: 500,
  MAX_PENCIL_NOTES_PER_NOTE: 100,
  MAX_PENCIL_STROKES_PER_NOTE: 2000,
  MAX_PENCIL_PATH_BYTES: 128 * 1024,
  MAX_PENCIL_DATA_PER_NOTE: 8 * MIB,
  MAX_BODY_BYTES: 8 * MIB,
  MAX_TITLE_BYTES: 100 * 1024,
});

export class BackupError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "BackupError";
    this.code = code;
  }
}

export interface BackupAttachmentMeta {
  key: string;          // ASSET_PREFIX + key, as referenced inside payload notes
  entry: string;        // zip entry path
  name: string;         // original file name
  dir: "images" | "files";
  mime?: string;
  /** New encrypted backups set this on every attachment. Missing means legacy plaintext. */
  encrypted?: boolean;
  size?: number;
  sha256?: string;
}

export interface BackupManifest {
  format: typeof BACKUP_FORMAT;
  appName: typeof BACKUP_APP_NAME;
  schemaVersion: number;
  exportedAt: string;
  noteCount: number;
  checksum: string;     // SHA-256 hex of payload.json entry contents
  encrypted: boolean;
  attachments: BackupAttachmentMeta[];
  attachmentEncryption?: typeof ATTACHMENT_ENCRYPTION;
  attachmentSalt?: string;
  encryptedManifest?: BackupCipherEnvelope;
}

export interface BackupPayload {
  version: number;
  exportedAt: string;
  notes: Note[];
  folders: Folder[];
  prefs: Preferences;
  revisions: Record<string, NoteRevision[]>;
  voiceMemos: VoiceMemo[];
}

export interface BackupFileEntry {
  key: string;
  entry: string;
  name: string;
  dir: "images" | "files";
  mime?: string;
  data?: Uint8Array;
  read?: () => Promise<Uint8Array>;
}

export interface BackupArchivePlan {
  manifest: BackupManifest;
  payloadEntry: Uint8Array;
  attachments: { meta: BackupAttachmentMeta; data?: Uint8Array; read?: () => Promise<Uint8Array> }[];
  key?: string;
}

export type InspectedBackupFile = Uint8Array | ZipEntryHandle;

export interface InspectedBackup {
  manifest: BackupManifest;
  payloadText: string;
  /** File-backed inspections retain lazy handles, not attachment plaintext buffers. */
  files: Map<string, InspectedBackupFile>;
}

const enc = new TextEncoder();
const dec = new TextDecoder("utf-8", { fatal: true });
const HEX_64 = /^[0-9a-f]{64}$/;
const HEX_16 = /^[0-9a-f]{16}$/;
const ASSET_KEY = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
const CONTROL = /[\u0000-\u001f\u007f]/;
const UNSAFE_OBJECT_KEYS = new Set([...Object.getOwnPropertyNames(Object.prototype), "prototype"]);

type UnknownRecord = Record<string, unknown>;

function invalid(message: string): never {
  throw new BackupError("invalid-file", `Invalid backup data: ${message}`);
}

function limit(message: string): never {
  throw new BackupError("limit-exceeded", `Backup exceeds the allowed ${message}`);
}

function isRecord(value: unknown): value is UnknownRecord {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function hasOwn(value: UnknownRecord, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function byteLength(text: string): number { return enc.encode(text).length; }

function stringValue(value: unknown, label: string, max: number, fallback = ""): string {
  if (value === undefined) return fallback;
  if (typeof value !== "string") invalid(`${label} must be a string`);
  if (byteLength(value) > max) limit(`${label} size`);
  return value;
}

function optionalString(value: UnknownRecord, key: string, max: number, label = key): string | undefined {
  return hasOwn(value, key) ? stringValue(value[key], label, max) : undefined;
}

function integerValue(value: unknown, label: string, fallback: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    invalid(`${label} must be a non-negative integer`);
  }
  return value;
}

function nullableInteger(value: unknown, label: string): number | null {
  if (value === undefined || value === null) return null;
  return integerValue(value, label, 0);
}

function timestampValue(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) invalid(`${label} must be a finite timestamp`);
  return value;
}

function booleanValue(value: unknown, label: string, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  if (typeof value !== "boolean") invalid(`${label} must be a boolean`);
  return value;
}

function arrayValue(value: unknown, label: string, max: number): unknown[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) invalid(`${label} must be an array`);
  if (value.length > max) limit(`${label} count`);
  return value;
}

function recordValue(value: unknown, label: string): UnknownRecord {
  if (!isRecord(value)) invalid(`${label} must be an object`);
  return value;
}

function validId(value: string): boolean {
  return !!value && !CONTROL.test(value) && !UNSAFE_OBJECT_KEYS.has(value);
}

function safeDisplayName(value: string, label: string): string {
  if (!value || value === "." || value === ".." || /[\/\\]/.test(value) || CONTROL.test(value)) {
    invalid(`${label} is not a safe file name`);
  }
  return value;
}

function safeAssetKey(value: string): boolean {
  return value.startsWith(ASSET_PREFIX) && ASSET_KEY.test(value.slice(ASSET_PREFIX.length));
}

function safeReference(value: string, label: string): string {
  if (!value || CONTROL.test(value)) invalid(`${label} is empty or contains control characters`);
  if (value.startsWith(ASSET_PREFIX)) {
    if (!safeAssetKey(value)) invalid(`${label} contains an unsafe asset key`);
    return value;
  }
  if (value.startsWith("data:")) {
    if (!/^data:[^,]*;base64,[A-Za-z0-9+/=\s]+$/.test(value)) invalid(`${label} is not a valid base64 data URI`);
    return value;
  }
  if (!(value.startsWith("file:") || value.startsWith("content:") || value.startsWith("/"))) {
    invalid(`${label} is not a supported local asset reference`);
  }
  let decoded: string;
  try { decoded = decodeURIComponent(value); }
  catch { invalid(`${label} has invalid URI encoding`); }
  if (decoded.includes("\\") || decoded.split("/").includes("..") || decoded.split("/").includes(".")) {
    invalid(`${label} contains path traversal`);
  }
  return value;
}

function sha256Hex(text: string): string { return CryptoJS.SHA256(text).toString(); }

function sha256Bytes(bytes: Uint8Array): string {
  return CryptoJS.SHA256(CryptoJS.enc.Base64.parse(bytesToB64(bytes))).toString();
}

// ---- passphrase encryption (AES-CBC + HMAC-SHA256, one PBKDF2 key per archive) ----

function encryptionEnvelope(
  value: string | Uint8Array,
  key: string,
  context: string,
  salt: string,
): BackupCipherEnvelope {
  return {
    enc: BACKUP_CIPHER,
    salt,
    iter: BACKUP_PBKDF2_ITERATIONS,
    ...encryptBackupValue(value, key, context),
  };
}

function decryptEnvelope(
  envelope: { iv?: unknown; data?: unknown; mac?: unknown },
  key: string,
  context: string,
  output: "text" | "bytes",
): string | Uint8Array {
  try {
    return decryptBackupValue(envelope, key, context, output);
  } catch {
    throw new BackupError("wrong-passphrase", "Wrong backup passphrase or corrupted encrypted backup");
  }
}

async function decryptLegacyPayload(encObj: UnknownRecord, passphrase: string): Promise<string> {
  try {
    if (typeof encObj.salt !== "string" || !HEX_16.test(encObj.salt) ||
        typeof encObj.data !== "string" || !encObj.data || typeof encObj.iv !== "string") {
      throw new Error("invalid");
    }
    const keyHex = await deriveBackupKey(passphrase, encObj.salt);
    const key = CryptoJS.enc.Hex.parse(keyHex);
    const iv = CryptoJS.enc.Base64.parse(encObj.iv);
    if (iv.sigBytes !== 16) throw new Error("invalid iv");
    const out = CryptoJS.AES.decrypt(encObj.data, key, { iv }).toString(CryptoJS.enc.Utf8);
    if (!out) throw new Error("empty");
    return out;
  } catch {
    throw new BackupError("wrong-passphrase", "Wrong backup passphrase or corrupted encrypted payload");
  }
}

async function decryptLegacyAttachment(raw: Uint8Array, passphrase: string, salt: string, keyHex?: string): Promise<Uint8Array> {
  let envelope: unknown;
  try { envelope = JSON.parse(dec.decode(raw)); }
  catch { throw new BackupError("wrong-passphrase", "Wrong backup passphrase or corrupted attachment"); }
  if (!isRecord(envelope) || envelope.enc !== LEGACY_ATTACHMENT_ENCRYPTION ||
      typeof envelope.data !== "string" || typeof envelope.iv !== "string") {
    throw new BackupError("wrong-passphrase", "Wrong backup passphrase or corrupted attachment");
  }
  try {
    const key = CryptoJS.enc.Hex.parse(keyHex ?? await deriveBackupKey(passphrase, salt));
    const iv = CryptoJS.enc.Base64.parse(envelope.iv);
    if (iv.sigBytes !== 16) throw new Error("invalid iv");
    const plain = CryptoJS.AES.decrypt(envelope.data, key, { iv }).toString(CryptoJS.enc.Utf8);
    if (!plain) throw new Error("empty");
    return b64ToBytes(plain);
  } catch {
    throw new BackupError("wrong-passphrase", "Wrong backup passphrase or corrupted attachment");
  }
}

/** Preferences fields that must never leave the device or be restored onto another one. */
export function sanitizePrefs(prefs: Preferences): Preferences {
  const customThemes = normalizeCustomThemes(prefs.customThemes);
  const prefsWithoutZoom = { ...prefs } as Preferences & { textScale?: unknown };
  delete prefsWithoutZoom.textScale;
  return {
    ...prefsWithoutZoom,
    themeId: normalizeThemeId(prefs.themeId, customThemes),
    customTemplates: normalizeCustomTemplates(prefs.customTemplates),
    customThemes,
    savedSearches: normalizeSavedSearches(prefs.savedSearches),
    smartCollections: normalizeSmartCollections(prefs.smartCollections),
    fontWeight: [400, 500, 600, 700].includes(prefs.fontWeight) ? prefs.fontWeight : 400,
    language: normalizeAppLanguage(prefs.language),
    passcodeHash: "",
    pinSalt: "",
    backupDirUri: "",
    autoBackup: false,
    lastBackupError: undefined,
    lastBackupAt: 0,
  };
}

const DEFAULT_PREFS: Preferences = {
  themeId: DEFAULT_THEME_ID, filterId: "none", sortBy: "updated", sortAsc: false,
  pinnedFirst: true, viewMode: "grid", passcodeHash: "", pinSalt: "",
  appLockTimeout: 0, defaultFolder: "", haptics: true, lastExportAt: 0,
  customTemplates: [], customThemes: [], savedSearches: [], translucency: 0, highContrast: false, wordGoal: 0, fontFamily: "", fontWeight: 400, language: DEFAULT_APP_LANGUAGE,
  autoCorrect: true, shareToJournal: false, journalPrompt: false, dailyNoteAuto: false,
  streakFreeze: false, autoBackup: false, backupDirUri: "", lastBackupAt: 0,
  lastManualBackupAt: 0, lastManualRestoreAt: 0, notifyOnThisDay: true,
  notifyStreakRisk: true, notifyWeeklyReport: true, notifyReview: true,
  reviewIntervalDays: 7, reviewMinWords: 50, smartCollections: [],
};

function normalizePrefs(value: unknown): Preferences {
  if (value === undefined) return sanitizePrefs({ ...DEFAULT_PREFS, customTemplates: [], customThemes: [] });
  const raw = recordValue(value, "prefs");
  const templates = arrayValue(raw.customTemplates, "prefs.customTemplates", 200).map((item, i) => {
    const t = recordValue(item, `prefs.customTemplates[${i}]`);
    return {
      name: stringValue(t.name, "template name", 200),
      body: stringValue(t.body, "template body", 100 * 1024),
    };
  });
  const themes = arrayValue(raw.customThemes, "prefs.customThemes", 100).map((item, i) => {
    const t = recordValue(item, "prefs.customThemes[" + i + "]");
    const rawColors = t.colors === undefined ? {} : recordValue(t.colors, "theme colors");
    const colorKeys = Object.keys(rawColors);
    if (colorKeys.length > 32) limit("theme color count");
    const colors: Record<string, string> = {};
    for (const key of colorKeys) {
      if (!validId(key) || byteLength(key) > 80) invalid("theme color key");
      colors[key] = stringValue(rawColors[key], "theme color", 100);
    }
    const normalized = normalizeCustomTheme({
      id: stringValue(t.id, "theme id", 120),
      name: stringValue(t.name, "theme name", 200),
      mode: stringValue(t.mode, "theme mode", 40),
      colors,
    });
    if (!normalized) invalid("custom theme");
    return normalized;
  });

  const savedSearches = arrayValue(raw.savedSearches, "prefs.savedSearches", 30).map((item, i) => {
    const search = recordValue(item, `prefs.savedSearches[${i}]`);
    const id = stringValue(search.id, "saved search id", 80);
    const name = stringValue(search.name, "saved search name", 120).trim();
    const query = stringValue(search.query, "saved search query", 500).trim();
    const folder = search.folder === undefined || search.folder === null || search.folder === "" ? null : stringValue(search.folder, "saved search folder", 500);
    const tag = search.tag === undefined || search.tag === null || search.tag === "" ? null : stringValue(search.tag, "saved search tag", 60);
    if (!validId(id) || !name || (!query && folder === null && tag === null)) invalid("saved search");
    return {
      id, name, query, folder, tag,
      archived: booleanValue(search.archived, "saved search archived", false),
    };
  });

  const smartCollections = arrayValue(raw.smartCollections, "prefs.smartCollections", 50).map((item, i) => {
    const c = recordValue(item, `prefs.smartCollections[${i}]`);
    const rules = arrayValue(c.rules, `prefs.smartCollections[${i}].rules`, 20).map((rule, j) => {
      const r = recordValue(rule, `prefs.smartCollections[${i}].rules[${j}]`);
      const type = stringValue(r.type, "collection rule type", 30);
      const operator = stringValue(r.operator, "collection rule operator", 30);
      const value = r.value;
      if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") {
        invalid("collection rule value");
      }
      return { type: type as SmartCollection["rules"][number]["type"], operator: operator as SmartCollection["rules"][number]["operator"], value };
    });
    return {
      id: stringValue(c.id, "collection id", 80),
      name: stringValue(c.name, "collection name", 120),
      icon: stringValue(c.icon, "collection icon", 60, "albums-outline"),
      rules,
      ...(c.color !== undefined ? { color: stringValue(c.color, "collection color", 40) } : {}),
    };
  });

  const sortBy = stringValue(raw.sortBy, "prefs.sortBy", 20, "updated");
  if (!["updated", "created", "title", "folder", "manual"].includes(sortBy)) invalid("prefs.sortBy");
  const viewMode = stringValue(raw.viewMode, "prefs.viewMode", 10, "grid");
  if (viewMode !== "grid" && viewMode !== "list") invalid("prefs.viewMode");
  const translucency = integerValue(raw.translucency, "prefs.translucency", 0);
  const wordGoal = integerValue(raw.wordGoal, "prefs.wordGoal", 0);
  const appLockTimeout = integerValue(raw.appLockTimeout, "prefs.appLockTimeout", 0);
  const fontWeight = integerValue(raw.fontWeight, "prefs.fontWeight", 400);
  const reviewIntervalDays = integerValue(raw.reviewIntervalDays, "prefs.reviewIntervalDays", 7);
  const reviewMinWords = integerValue(raw.reviewMinWords, "prefs.reviewMinWords", 50);
  if (translucency > 100 || wordGoal > 10_000_000 || appLockTimeout > 10080
    || ![400, 500, 600, 700].includes(fontWeight)
    || reviewIntervalDays < 1 || reviewIntervalDays > 365
    || reviewMinWords < 1 || reviewMinWords > 1_000_000) invalid("preference numeric range");

  const prefs: Preferences = {
    themeId: normalizeThemeId(
      stringValue(raw.themeId, "prefs.themeId", 120, DEFAULT_THEME_ID),
      themes,
      raw.darkMode === true ? "plain-dark" : DEFAULT_THEME_ID,
    ),
    filterId: stringValue(raw.filterId, "prefs.filterId", 120, "none"),
    sortBy: sortBy as Preferences["sortBy"],
    sortAsc: booleanValue(raw.sortAsc, "prefs.sortAsc", false),
    pinnedFirst: booleanValue(raw.pinnedFirst, "prefs.pinnedFirst", true),
    viewMode,
    passcodeHash: stringValue(raw.passcodeHash, "prefs.passcodeHash", 1000),
    pinSalt: stringValue(raw.pinSalt, "prefs.pinSalt", 1000),
    appLockTimeout,
    defaultFolder: stringValue(raw.defaultFolder, "prefs.defaultFolder", 500),
    haptics: booleanValue(raw.haptics, "prefs.haptics", true),
    lastExportAt: integerValue(raw.lastExportAt, "prefs.lastExportAt", 0),
    customTemplates: templates,
    customThemes: themes,
    savedSearches,
    translucency,
    highContrast: booleanValue(raw.highContrast, "prefs.highContrast", false),
    wordGoal,
    fontFamily: stringValue(raw.fontFamily, "prefs.fontFamily", 200),
    fontWeight: fontWeight as Preferences["fontWeight"],
    language: normalizeAppLanguage(stringValue(raw.language, "prefs.language", 20, DEFAULT_APP_LANGUAGE)),
    autoCorrect: booleanValue(raw.autoCorrect, "prefs.autoCorrect", true),
    shareToJournal: booleanValue(raw.shareToJournal, "prefs.shareToJournal", false),
    journalPrompt: booleanValue(raw.journalPrompt, "prefs.journalPrompt", false),
    dailyNoteAuto: booleanValue(raw.dailyNoteAuto, "prefs.dailyNoteAuto", false),
    streakFreeze: booleanValue(raw.streakFreeze, "prefs.streakFreeze", false),
    autoBackup: booleanValue(raw.autoBackup, "prefs.autoBackup", false),
    backupDirUri: stringValue(raw.backupDirUri, "prefs.backupDirUri", 4096),
    lastBackupAt: integerValue(raw.lastBackupAt, "prefs.lastBackupAt", 0),
    ...(raw.lastBackupError !== undefined ? { lastBackupError: stringValue(raw.lastBackupError, "prefs.lastBackupError", 500) } : {}),
    lastManualBackupAt: integerValue(raw.lastManualBackupAt, "prefs.lastManualBackupAt", 0),
    lastManualRestoreAt: integerValue(raw.lastManualRestoreAt, "prefs.lastManualRestoreAt", 0),
    notifyOnThisDay: booleanValue(raw.notifyOnThisDay, "prefs.notifyOnThisDay", true),
    notifyStreakRisk: booleanValue(raw.notifyStreakRisk, "prefs.notifyStreakRisk", true),
    notifyWeeklyReport: booleanValue(raw.notifyWeeklyReport, "prefs.notifyWeeklyReport", true),
    notifyReview: booleanValue(raw.notifyReview, "prefs.notifyReview", true),
    reviewIntervalDays,
    reviewMinWords,
    smartCollections,
  };
  return sanitizePrefs(prefs);
}

function normalizeNote(value: unknown, index: number): Note {
  const raw = recordValue(value, `notes[${index}]`);
  const id = stringValue(raw.id, `notes[${index}].id`, 80);
  if (!validId(id)) invalid(`notes[${index}].id`);
  const body = stringValue(raw.body, "note body", BACKUP_LIMITS.MAX_BODY_BYTES);
  const images = arrayValue(raw.images, `notes[${index}].images`, BACKUP_LIMITS.MAX_IMAGES_PER_NOTE)
    .map((uri, i) => safeReference(stringValue(uri, `notes[${index}].images[${i}]`, 4096), `notes[${index}].images[${i}]`));
  const miniImageIndices = arrayValue(raw.miniImageIndices, `notes[${index}].miniImageIndices`, BACKUP_LIMITS.MAX_IMAGES_PER_NOTE)
    .map((imageIndex, i) => integerValue(imageIndex, `notes[${index}].miniImageIndices[${i}]`, 0));
  if (miniImageIndices.some((imageIndex) => imageIndex >= images.length) ||
      new Set(miniImageIndices).size !== miniImageIndices.length) {
    invalid(`notes[${index}].miniImageIndices must contain unique indices for existing images`);
  }
  const inlineImages = arrayValue(raw.inlineImages, `notes[${index}].inlineImages`, BACKUP_LIMITS.MAX_IMAGES_PER_NOTE)
    .map((item, i) => {
      const position = recordValue(item, `notes[${index}].inlineImages[${i}]`);
      const label = `notes[${index}].inlineImages[${i}]`;
      return {
        imageIndex: integerValue(position.imageIndex, `${label}.imageIndex`, 0),
        offset: integerValue(position.offset, `${label}.offset`, 0),
      };
    });
  if (inlineImages.some(({ imageIndex, offset }) => imageIndex >= images.length || offset > body.length) ||
      new Set(inlineImages.map(({ imageIndex }) => imageIndex)).size !== inlineImages.length) {
    invalid(`notes[${index}].inlineImages must reference unique existing images and valid body offsets`);
  }
  const canvasLayout = arrayValue(raw.canvasLayout, `notes[${index}].canvasLayout`, 64)
    .map((item, i) => {
      const position = recordValue(item, `notes[${index}].canvasLayout[${i}]`);
      const key = stringValue(position.key, `notes[${index}].canvasLayout[${i}].key`, 40);
      const x = integerValue(position.x, `notes[${index}].canvasLayout[${i}].x`, 0);
      const y = integerValue(position.y, `notes[${index}].canvasLayout[${i}].y`, 0);
      const width = integerValue(position.width, `notes[${index}].canvasLayout[${i}].width`, 80);
      const imageIndex = /^image-(\d+)$/.exec(key)?.[1];
      if (!/^(text|image)-\d+$/.test(key) || x > 1_000_000 || y > 1_000_000 || width > 4096 ||
          (imageIndex !== undefined && Number(imageIndex) >= images.length)) {
        invalid(`notes[${index}].canvasLayout[${i}] is invalid`);
      }
      return { key, x, y, width };
    });
  if (new Set(canvasLayout.map(({ key }) => key)).size !== canvasLayout.length) {
    invalid(`notes[${index}].canvasLayout keys must be unique`);
  }
  const files = arrayValue(raw.files, `notes[${index}].files`, BACKUP_LIMITS.MAX_FILES_PER_NOTE)
    .map((item, i) => {
      const f = recordValue(item, `notes[${index}].files[${i}]`);
      const path = safeReference(stringValue(f.path, "attachment path", 4096), "attachment path");
      const name = safeDisplayName(stringValue(f.name, "attachment name", 300, "file"), "attachment name");
      const size = integerValue(f.size, "attachment size", 0);
      if (size > BACKUP_LIMITS.MAX_ATTACHMENT_BYTES) limit("attachment size");
      return {
        id: stringValue(f.id, "attachment id", 80, `attachment-${index}-${i}`),
        name, path,
        mime: stringValue(f.mime, "attachment mime", 120),
        size,
      };
    });
  const filePath = hasOwn(raw, "filePath") && raw.filePath !== undefined
    ? safeReference(stringValue(raw.filePath, "filePath", 4096), "filePath") : undefined;
  const repeat = raw.remindRepeat === undefined ? null : raw.remindRepeat;
  if (repeat !== null && repeat !== "daily" && repeat !== "weekly") invalid("notes.remindRepeat");
  const storedWidgets = hasOwn(raw, "widgets")
    ? normalizeWidgets(raw.widgets, `notes[${index}].widgets`)
    : [];
  const pencilNotes = hasOwn(raw, "pencilNotes")
    ? normalizePencilNotes(raw.pencilNotes, `notes[${index}].pencilNotes`)
    : undefined;
  const extracted = extractInlineWidgets(body, uid);
  const widgets = [...storedWidgets, ...extracted.widgets];

  return {
    id,
    title: stringValue(raw.title, "note title", BACKUP_LIMITS.MAX_TITLE_BYTES),
    body: extracted.body,
    ...(widgets.length || hasOwn(raw, "widgets") ? { widgets } : {}),
    folder: stringValue(raw.folder, "note folder", 500),
    tags: normalizeTags(arrayValue(raw.tags, "note tags", 10).map((tag, i) =>
      stringValue(tag, `note tag ${i}`, 60))),
    color: stringValue(raw.color, "note color", 60),
    images,
    ...(hasOwn(raw, "inlineImages") ? { inlineImages } : {}),
    ...(hasOwn(raw, "canvasLayout") ? { canvasLayout } : {}),
    ...(hasOwn(raw, "miniImageIndices") ? { miniImageIndices } : {}),
    ...(pencilNotes ? { pencilNotes } : {}),
    files,
    remindAt: nullableInteger(raw.remindAt, "note remindAt"),
    remindSilent: booleanValue(raw.remindSilent, "note remindSilent", false),
    remindRepeat: repeat,
    locked: booleanValue(raw.locked, "note locked", false),
    pinHash: stringValue(raw.pinHash, "note pinHash", 500),
    pinSalt: optionalString(raw, "pinSalt", 500),
    pinned: booleanValue(raw.pinned, "note pinned", false),
    fileName: hasOwn(raw, "fileName") && raw.fileName !== undefined
      ? safeDisplayName(stringValue(raw.fileName, "fileName", 300), "fileName") : undefined,
    filePath,
    fileKind: optionalString(raw, "fileKind", 40),
    createdAt: integerValue(raw.createdAt, "note createdAt", 0),
    updatedAt: integerValue(raw.updatedAt, "note updatedAt", 0),
    deletedAt: nullableInteger(raw.deletedAt, "note deletedAt"),
    archivedAt: nullableInteger(raw.archivedAt, "note archivedAt"),
    incognito: booleanValue(raw.incognito, "note incognito", false),
  };
}

function normalizePencilNotes(value: unknown, path: string): PencilNote[] {
  const ids = new Set<string>();
  let totalBytes = 0;
  return arrayValue(value, path, BACKUP_LIMITS.MAX_PENCIL_NOTES_PER_NOTE).map((item, index) => {
    const raw = recordValue(item, `${path}[${index}]`);
    const label = `${path}[${index}]`;
    const id = stringValue(raw.id, `${label}.id`, 80);
    if (!validId(id) || ids.has(id)) invalid(`${label}.id`);
    ids.add(id);
    const title = safeDisplayName(stringValue(raw.title, `${label}.title`, 200), "Pencil note title");
    const strokes: PencilStroke[] = arrayValue(
      raw.strokes,
      `${label}.strokes`,
      BACKUP_LIMITS.MAX_PENCIL_STROKES_PER_NOTE,
    ).map((stroke, strokeIndex) => {
      const strokeRaw = recordValue(stroke, `${label}.strokes[${strokeIndex}]`);
      const strokeLabel = `${label}.strokes[${strokeIndex}]`;
      const color = stringValue(strokeRaw.color, `${strokeLabel}.color`, 16);
      if (!/^#[\da-f]{6}$/i.test(color)) invalid(`${strokeLabel}.color`);
      const width = integerValue(strokeRaw.width, `${strokeLabel}.width`, 0);
      if (width < 1 || width > 64) invalid(`${strokeLabel}.width`);
      const points = stringValue(strokeRaw.points, `${strokeLabel}.points`, BACKUP_LIMITS.MAX_PENCIL_PATH_BYTES);
      totalBytes += byteLength(points);
      if (totalBytes > BACKUP_LIMITS.MAX_PENCIL_DATA_PER_NOTE) limit(`${path} data`);
      if (!/^M -?\d+(?:\.\d+)? -?\d+(?:\.\d+)?(?: L -?\d+(?:\.\d+)? -?\d+(?:\.\d+)?)*$/.test(points)) {
        invalid(`${strokeLabel}.points`);
      }
      const type = strokeRaw.type === undefined ? "pen" : stringValue(strokeRaw.type, `${strokeLabel}.type`, 10);
      if (type !== "pen" && type !== "eraser") invalid(`${strokeLabel}.type`);
      return { color, width, points, type };
    });
    return {
      id,
      title,
      strokes,
      createdAt: integerValue(raw.createdAt, `${label}.createdAt`, 0),
      updatedAt: integerValue(raw.updatedAt, `${label}.updatedAt`, 0),
    };
  });
}

function normalizeWidgets(value: unknown, path: string): NoteWidget[] {
  return arrayValue(value, path, BACKUP_LIMITS.MAX_WIDGETS_PER_NOTE).map((item, index) => {
    const raw = recordValue(item, `${path}[${index}]`);
    const id = stringValue(raw.id, `${path}[${index}].id`, 80);
    if (!id) invalid(`${path}[${index}].id`);
    const type = stringValue(raw.type, `${path}[${index}].type`, 20);
    if (type === "date") {
      const format = raw.format === undefined ? undefined : stringValue(raw.format, `${path}[${index}].format`, 20);
      if (format !== undefined && format !== "long" && format !== "short" && format !== "iso") invalid(`${path}[${index}].format`);
      return { id, type, ...(format ? { format } : {}) };
    }
    if (type === "tasks") {
      const items: NoteWidgetTask[] = arrayValue(raw.items, `${path}[${index}].items`, BACKUP_LIMITS.MAX_WIDGET_TASKS).map((task, taskIndex) => {
        const taskRaw = recordValue(task, `${path}[${index}].items[${taskIndex}]`);
        const taskId = stringValue(taskRaw.id, `${path}[${index}].items[${taskIndex}].id`, 80);
        if (!taskId) invalid(`${path}[${index}].items[${taskIndex}].id`);
        return {
          id: taskId,
          text: stringValue(taskRaw.text, `${path}[${index}].items[${taskIndex}].text`, 20_000),
          done: booleanValue(taskRaw.done, `${path}[${index}].items[${taskIndex}].done`, false),
          ...(taskRaw.notes === undefined ? {} : {
            notes: stringValue(taskRaw.notes, `${path}[${index}].items[${taskIndex}].notes`, 100_000),
          }),
          ...(taskRaw.createdAt === undefined ? {} : {
            createdAt: timestampValue(taskRaw.createdAt, `${path}[${index}].items[${taskIndex}].createdAt`),
          }),
          ...(taskRaw.completedAt === undefined ? {} : {
            completedAt: taskRaw.completedAt === null
              ? null
              : timestampValue(taskRaw.completedAt, `${path}[${index}].items[${taskIndex}].completedAt`),
          }),
          ...(taskRaw.sharedFolderName === undefined ? {} : {
            sharedFolderName: stringValue(taskRaw.sharedFolderName, `${path}[${index}].items[${taskIndex}].sharedFolderName`, 500),
          }),
          ...(taskRaw.subtasks === undefined ? {} : {
            subtasks: arrayValue(taskRaw.subtasks, `${path}[${index}].items[${taskIndex}].subtasks`, BACKUP_LIMITS.MAX_WIDGET_TASKS)
              .map((subtask, subtaskIndex) => {
                const subtaskRaw = recordValue(subtask, `${path}[${index}].items[${taskIndex}].subtasks[${subtaskIndex}]`);
                const subtaskId = stringValue(subtaskRaw.id, `${path}[${index}].items[${taskIndex}].subtasks[${subtaskIndex}].id`, 80);
                if (!subtaskId) invalid(`${path}[${index}].items[${taskIndex}].subtasks[${subtaskIndex}].id`);
                return {
                  id: subtaskId,
                  text: stringValue(subtaskRaw.text, `${path}[${index}].items[${taskIndex}].subtasks[${subtaskIndex}].text`, 20_000),
                  done: booleanValue(subtaskRaw.done, `${path}[${index}].items[${taskIndex}].subtasks[${subtaskIndex}].done`, false),
                };
              }),
          }),
        };
      });
      return { id, type, items };
    }
    if (type === "code") {
      return {
        id, type,
        code: stringValue(raw.code, `${path}[${index}].code`, BACKUP_LIMITS.MAX_BODY_BYTES),
        lang: stringValue(raw.lang, `${path}[${index}].lang`, 100),
      };
    }
    if (type === "link") {
      return { id, type, url: stringValue(raw.url, `${path}[${index}].url`, 4096) };
    }
    invalid(`${path}[${index}].type`);
  });
}

function normalizeFolders(value: unknown): Folder[] {
  const items = arrayValue(value, "folders", BACKUP_LIMITS.MAX_FOLDERS);
  const folders = items.map((item, i) => {
    const raw = recordValue(item, `folders[${i}]`);
    const name = stringValue(raw.name, `folders[${i}].name`, 500);
    if (!name || CONTROL.test(name)) invalid(`folders[${i}].name`);
    const parent = raw.parent === undefined || raw.parent === null || raw.parent === ""
      ? null : stringValue(raw.parent, `folders[${i}].parent`, 500);
    return {
      name, parent,
      createdAt: integerValue(raw.createdAt, "folder createdAt", 0),
      color: stringValue(raw.color, "folder color", 60),
      icon: stringValue(raw.icon, "folder icon", 32),
    };
  });
  const seen = new Set<string>();
  for (const folder of folders) {
    const key = JSON.stringify([folder.name, folder.parent]);
    if (seen.has(key)) invalid("duplicate folder");
    seen.add(key);
    if (folder.parent === folder.name) invalid("folder parent cycle");
  }
  for (const folder of folders) {
    const visited = new Set<string>([folder.name]);
    let parent = folder.parent;
    while (parent) {
      if (visited.has(parent)) invalid("folder parent cycle");
      visited.add(parent);
      parent = folders.find((candidate) => candidate.name === parent)?.parent ?? null;
    }
  }
  return folders;
}

function normalizeRevisions(value: unknown): Record<string, NoteRevision[]> {
  if (value === undefined) return {};
  const raw = recordValue(value, "revisions");
  const keys = Object.keys(raw);
  if (keys.length > BACKUP_LIMITS.MAX_REVISIONS_TOTAL) limit("revision note count");
  const out: Record<string, NoteRevision[]> = {};
  let total = 0;
  for (const key of keys) {
    if (!validId(key) || byteLength(key) > 80) invalid("revision note id");
    const items = arrayValue(raw[key], `revisions.${key}`, BACKUP_LIMITS.MAX_REVISIONS_PER_NOTE);
    total += items.length;
    if (total > BACKUP_LIMITS.MAX_REVISIONS_TOTAL) limit("revision count");
    out[key] = items.map((item, i) => {
      const revision = recordValue(item, `revisions.${key}[${i}]`);
      if (!hasOwn(revision, "ts")) invalid("revision ts");
      return {
        ts: integerValue(revision.ts, "revision ts", 0),
        title: stringValue(revision.title, "revision title", BACKUP_LIMITS.MAX_TITLE_BYTES),
        body: stringValue(revision.body, "revision body", BACKUP_LIMITS.MAX_BODY_BYTES),
        ...(hasOwn(revision, "widgets") ? { widgets: normalizeWidgets(revision.widgets, `revisions.${key}[${i}].widgets`) } : {}),
        pinned: booleanValue(revision.pinned, "revision pinned", false),
      };
    });
  }
  return out;
}

function normalizePayload(value: unknown): BackupPayload {
  const raw = recordValue(value, "payload");
  const version = integerValue(raw.version, "payload version", 1);
  if (version < 1) invalid("payload version");
  if (version > PAYLOAD_VERSION) {
    throw new BackupError("unsupported-version", "This backup was made by a newer version of the app — please update Rama Open Notes");
  }
  const exportedAt = stringValue(raw.exportedAt, "payload exportedAt", 64);
  if (exportedAt && !Number.isFinite(Date.parse(exportedAt))) invalid("payload exportedAt");
  const notes = arrayValue(raw.notes, "notes", BACKUP_LIMITS.MAX_NOTES).map(normalizeNote);
  const voiceMemos = normalizeVoiceMemos(raw.voiceMemos ?? []);
  const ids = new Set<string>();
  let references = voiceMemos.length;
  for (const note of notes) {
    if (ids.has(note.id)) invalid("duplicate note id");
    ids.add(note.id);
    references += note.images.length + note.files.length + (note.filePath ? 1 : 0);
    if (references > BACKUP_LIMITS.MAX_ATTACHMENT_REFERENCES) limit("attachment reference count");
  }
  const revisions = normalizeRevisions(raw.revisions);
  for (const noteId of Object.keys(revisions)) {
    if (!ids.has(noteId)) invalid("revision note ownership");
  }
  return {
    version,
    exportedAt,
    notes,
    folders: normalizeFolders(raw.folders),
    prefs: normalizePrefs(raw.prefs),
    revisions,
    voiceMemos,
  };
}

function normalizeVoiceMemos(value: unknown): VoiceMemo[] {
  const ids = new Set<string>();
  return arrayValue(value, "voice memos", BACKUP_LIMITS.MAX_ATTACHMENTS).map((item, index) => {
    const raw = recordValue(item, `voiceMemos[${index}]`);
    const id = stringValue(raw.id, `voiceMemos[${index}].id`, 80);
    if (!validId(id) || ids.has(id)) invalid(`voiceMemos[${index}].id`);
    ids.add(id);
    const title = safeDisplayName(stringValue(raw.title, `voiceMemos[${index}].title`, 500), "voice memo title");
    const path = safeReference(stringValue(raw.path, `voiceMemos[${index}].path`, 4096), "voice memo path");
    const mime = stringValue(raw.mime, `voiceMemos[${index}].mime`, 120, "audio/mp4");
    if (!mime.startsWith("audio/")) invalid(`voiceMemos[${index}].mime`);
    const size = integerValue(raw.size, `voiceMemos[${index}].size`, 0);
    if (size > BACKUP_LIMITS.MAX_ATTACHMENT_BYTES) limit("voice memo size");
    const duration = integerValue(raw.duration, `voiceMemos[${index}].duration`, 0);
    const createdAt = integerValue(raw.createdAt, `voiceMemos[${index}].createdAt`, 0);
    const noteId = optionalString(raw, "noteId", 80);
    return { id, title, path, mime, size, duration, createdAt, ...(noteId ? { noteId } : {}) };
  });
}

function normalizeAttachment(value: unknown, index: number): BackupAttachmentMeta {
  const raw = recordValue(value, `attachments[${index}]`);
  const key = stringValue(raw.key, "attachment key", ASSET_PREFIX.length + 80);
  if (!safeAssetKey(key)) invalid("attachment key");
  const entry = stringValue(raw.entry, "attachment entry", 4096);
  if (!entry.startsWith(ATTACHMENT_DIR) || !isSafeZipEntryName(entry) || entry.length === ATTACHMENT_DIR.length) {
    invalid("attachment entry path");
  }
  const name = safeDisplayName(stringValue(raw.name, "attachment name", 300), "attachment name");
  const dir = raw.dir;
  if (dir !== "images" && dir !== "files") invalid("attachment directory");
  const encrypted = hasOwn(raw, "encrypted") ? booleanValue(raw.encrypted, "attachment encrypted", false) : undefined;
  const size = hasOwn(raw, "size") ? integerValue(raw.size, "attachment size", 0) : undefined;
  if (size !== undefined && size > BACKUP_LIMITS.MAX_ATTACHMENT_BYTES) limit("attachment size");
  const sha256 = optionalString(raw, "sha256", 64);
  if (sha256 !== undefined && !HEX_64.test(sha256)) invalid("attachment checksum");
  const mime = optionalString(raw, "mime", 120);
  if (mime !== undefined && CONTROL.test(mime)) invalid("attachment mime");
  return { key, entry, name, dir, ...(mime !== undefined ? { mime } : {}),
    ...(encrypted !== undefined ? { encrypted } : {}),
    ...(size !== undefined ? { size } : {}),
    ...(sha256 !== undefined ? { sha256 } : {}) };
}

function normalizeCipherEnvelope(value: unknown, label: string): BackupCipherEnvelope {
  const raw = recordValue(value, label);
  if (raw.enc !== BACKUP_CIPHER || typeof raw.salt !== "string" || !HEX_16.test(raw.salt) ||
      typeof raw.iv !== "string" || typeof raw.data !== "string" || !raw.data ||
      typeof raw.mac !== "string" || !HEX_64.test(raw.mac)) {
    invalid(`${label} is malformed`);
  }
  const iter = integerValue(raw.iter, `${label}.iter`, BACKUP_PBKDF2_ITERATIONS);
  if (iter < 1 || iter > 1_000_000) invalid(`${label}.iter`);
  return {
    enc: BACKUP_CIPHER, salt: raw.salt, iter, iv: raw.iv, data: raw.data, mac: raw.mac,
  };
}

function normalizeManifest(value: unknown): BackupManifest {
  const raw = recordValue(value, "manifest");
  if (raw.format !== BACKUP_FORMAT || raw.appName !== BACKUP_APP_NAME) {
    throw new BackupError("invalid-file", "This file is not a Rama Open Notes backup");
  }
  const schemaVersion = integerValue(raw.schemaVersion, "manifest schemaVersion", 0);
  if (schemaVersion < 1) invalid("manifest schemaVersion");
  if (schemaVersion > BACKUP_SCHEMA_VERSION) {
    throw new BackupError("unsupported-version", "This backup was made by a newer version of the app — please update Rama Open Notes");
  }
  const exportedAt = stringValue(raw.exportedAt, "manifest exportedAt", 64);
  if (!exportedAt || !Number.isFinite(Date.parse(exportedAt))) invalid("manifest exportedAt");
  const noteCount = integerValue(raw.noteCount, "manifest noteCount", 0);
  if (noteCount > BACKUP_LIMITS.MAX_NOTES) limit("note count");
  const checksum = stringValue(raw.checksum, "manifest checksum", 64);
  if (!HEX_64.test(checksum)) invalid("manifest checksum");
  const encrypted = booleanValue(raw.encrypted, "manifest encrypted", false);
  const attachments = arrayValue(raw.attachments, "manifest attachments", BACKUP_LIMITS.MAX_ATTACHMENTS)
    .map(normalizeAttachment);
  const keys = new Set<string>();
  const entries = new Set<string>();
  let declaredSize = 0;
  for (const attachment of attachments) {
    if (keys.has(attachment.key)) invalid("duplicate attachment key");
    if (entries.has(attachment.entry)) invalid("duplicate attachment entry");
    keys.add(attachment.key);
    entries.add(attachment.entry);
    if (attachment.size !== undefined) declaredSize += attachment.size;
  }
  if (declaredSize > BACKUP_LIMITS.MAX_TOTAL_ATTACHMENT_BYTES) limit("total attachment size");

  const mode = raw.attachmentEncryption;
  if (mode !== undefined && mode !== ATTACHMENT_ENCRYPTION && mode !== LEGACY_ATTACHMENT_ENCRYPTION) {
    invalid("attachment encryption mode");
  }
  if (mode !== undefined) {
    if (!encrypted || typeof raw.attachmentSalt !== "string" || !HEX_16.test(raw.attachmentSalt)) {
      invalid("attachment encryption metadata");
    }
    for (const attachment of attachments) {
      if (attachment.encrypted !== true || attachment.size === undefined || attachment.sha256 === undefined) {
        invalid("encrypted attachment metadata");
      }
    }
  } else {
    if (raw.attachmentSalt !== undefined || attachments.some((attachment) => attachment.encrypted === true)) {
      invalid("attachment encryption metadata");
    }
  }
  if (schemaVersion >= 2) {
    if (attachments.some((attachment) => attachment.size === undefined || attachment.sha256 === undefined)) {
      invalid("attachment integrity metadata");
    }
    if (encrypted && attachments.length > 0 && mode === undefined) {
      invalid("attachment encryption metadata");
    }
  }
  const encryptedManifest = raw.encryptedManifest !== undefined
    ? normalizeCipherEnvelope(raw.encryptedManifest, "encryptedManifest") : undefined;
  if (encryptedManifest && (schemaVersion < BACKUP_SCHEMA_VERSION || !encrypted ||
      mode !== ATTACHMENT_ENCRYPTION || attachments.length !== 0 || noteCount !== 0)) {
    invalid("encrypted manifest metadata");
  }
  return {
    format: BACKUP_FORMAT, appName: BACKUP_APP_NAME, schemaVersion, exportedAt,
    noteCount, checksum, encrypted, attachments,
    ...(mode !== undefined ? { attachmentEncryption: mode as typeof ATTACHMENT_ENCRYPTION } : {}),
    ...(mode !== undefined ? { attachmentSalt: raw.attachmentSalt as string } : {}),
    ...(encryptedManifest ? { encryptedManifest } : {}),
  };
}

async function readAttachment(file: Pick<BackupFileEntry, "data" | "read">): Promise<Uint8Array> {
  if (file.data !== undefined) return file.data;
  if (file.read) return file.read();
  invalid("attachment data or reader");
}

function portablePayload(payload: BackupPayload, passphrase?: string): BackupPayload {
  const hasLocks = payload.notes.some((note) => note.locked || !!note.pinHash);
  if (hasLocks && !passphrase) {
    throw new BackupError("needs-passphrase", "Locked notes require a backup passphrase; their PINs are not exported");
  }
  return {
    ...payload,
    notes: payload.notes.map((note) => ({
      ...note,
      locked: false,
      pinHash: "",
      pinSalt: undefined,
    })),
  };
}

/** Build a reusable archive plan. Device code can stream backupArchiveEntries(plan) to disk. */
export async function createBackupArchivePlan(opts: {
  payload: BackupPayload;
  attachmentFiles: BackupFileEntry[];
  passphrase?: string;
}): Promise<BackupArchivePlan> {
  if (!Array.isArray(opts.attachmentFiles)) invalid("attachmentFiles");
  if (opts.attachmentFiles.length > BACKUP_LIMITS.MAX_ATTACHMENTS) limit("attachment count");
  const passphrase = opts.passphrase?.trim();
  const encrypted = !!passphrase;
  const payload = portablePayload(normalizePayload(opts.payload), passphrase);
  const payloadJson = JSON.stringify(payload);
  if (byteLength(payloadJson) > BACKUP_LIMITS.MAX_PAYLOAD_BYTES) limit("payload size");
  const attachmentSalt = encrypted ? CryptoJS.lib.WordArray.random(8).toString() : undefined;
  const key = encrypted ? await deriveBackupKey(passphrase!, attachmentSalt!) : undefined;
  const payloadText = encrypted
    ? JSON.stringify(encryptionEnvelope(payloadJson, key!, "payload", attachmentSalt!))
    : payloadJson;
  if (byteLength(payloadText) > BACKUP_LIMITS.MAX_PAYLOAD_ENTRY_BYTES) limit("payload size");

  const attachments: BackupArchivePlan["attachments"] = [];
  let totalSize = 0;
  for (const file of opts.attachmentFiles) {
    const data = await readAttachment(file);
    if (!(data instanceof Uint8Array)) invalid("attachment data");
    if (data.length > BACKUP_LIMITS.MAX_ATTACHMENT_BYTES) limit("attachment size");
    totalSize += data.length;
    if (totalSize > BACKUP_LIMITS.MAX_TOTAL_ATTACHMENT_BYTES) limit("total attachment size");
    const meta = normalizeAttachment({
      key: file.key,
      entry: encrypted ? `${ATTACHMENT_DIR}${attachments.length}.bin` : file.entry,
      name: file.name,
      dir: file.dir,
      ...(file.mime !== undefined ? { mime: file.mime } : {}),
      ...(encrypted ? { encrypted: true } : {}),
      size: data.length,
      sha256: sha256Bytes(data),
    }, attachments.length);
    attachments.push({
      meta,
      ...(file.data !== undefined ? { data: file.data } : {}),
      ...(file.read ? { read: file.read } : {}),
    });
  }

  const fullManifest: BackupManifest = {
    format: BACKUP_FORMAT,
    appName: BACKUP_APP_NAME,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: payload.exportedAt || new Date().toISOString(),
    noteCount: payload.notes.length,
    checksum: sha256Hex(payloadText),
    encrypted,
    attachments: attachments.map((attachment) => attachment.meta),
    ...(attachmentSalt ? { attachmentEncryption: ATTACHMENT_ENCRYPTION, attachmentSalt } : {}),
  };
  const manifest: BackupManifest = encrypted ? {
    ...fullManifest,
    exportedAt: new Date(0).toISOString(),
    noteCount: 0,
    attachments: [],
    encryptedManifest: encryptionEnvelope(JSON.stringify(fullManifest), key!, "manifest", attachmentSalt!),
  } : fullManifest;
  normalizeManifest(manifest);
  validatePayloadAssetReferences(payload, fullManifest);
  return { manifest, payloadEntry: enc.encode(payloadText), attachments, ...(key ? { key } : {}) };
}

export async function* backupArchiveEntries(plan: BackupArchivePlan): AsyncGenerator<ZipEntry> {
  yield { name: MANIFEST_ENTRY, data: enc.encode(JSON.stringify(plan.manifest, null, 2)) };
  yield { name: PAYLOAD_ENTRY, data: plan.payloadEntry };
  for (const attachment of plan.attachments) {
    const plaintext = await readAttachment(attachment);
    if (plaintext.length !== attachment.meta.size || sha256Bytes(plaintext) !== attachment.meta.sha256) {
      invalid("attachment changed while creating the backup");
    }
    const data = plan.key
      ? enc.encode(JSON.stringify(encryptionEnvelope(plaintext, plan.key, `attachment:${attachment.meta.entry}`, plan.manifest.attachmentSalt!)))
      : plaintext;
    if (data.length > BACKUP_LIMITS.MAX_ATTACHMENT_ENTRY_BYTES) limit("attachment size");
    yield { name: attachment.meta.entry, data };
  }
}

/** Build the .zip archive bytes in memory. Compatibility API for tests and small callers. */
export async function createBackupArchive(opts: {
  payload: BackupPayload;
  attachmentFiles: BackupFileEntry[];
  passphrase?: string;
}): Promise<{ zip: Uint8Array; manifest: BackupManifest }> {
  const plan = await createBackupArchivePlan(opts);
  const chunks: Uint8Array[] = [];
  await writeZip(backupArchiveEntries(plan), (chunk) => { chunks.push(chunk); }, 64 * 1024);
  const zip = new Uint8Array(chunks.reduce((size, chunk) => size + chunk.length, 0));
  let offset = 0;
  for (const chunk of chunks) { zip.set(chunk, offset); offset += chunk.length; }
  return { zip, manifest: plan.manifest };
}

function inspectedFileSize(file: InspectedBackupFile): number {
  if (file instanceof Uint8Array) return file.length;
  if (!file || typeof file.read !== "function" || !Number.isSafeInteger(file.size) || file.size < 0) {
    invalid("attachment data or reader");
  }
  return file.size;
}

export function validateInspectedBackup(inspected: InspectedBackup): BackupManifest {
  const manifest = normalizeManifest(inspected.manifest);
  if (typeof inspected.payloadText !== "string") invalid("payload entry");
  if (byteLength(inspected.payloadText) > BACKUP_LIMITS.MAX_PAYLOAD_ENTRY_BYTES) limit("payload size");
  if (sha256Hex(inspected.payloadText) !== manifest.checksum) {
    throw new BackupError("checksum-mismatch", "Backup failed its integrity check — the file is corrupted or truncated");
  }
  if (!(inspected.files instanceof Map)) invalid("attachment entries");
  const declared = new Set(manifest.attachments.map((attachment) => attachment.entry));
  const wrapped = !!manifest.encryptedManifest;
  let total = 0;
  for (const [entry, file] of inspected.files) {
    if (!isSafeZipEntryName(entry)) invalid("unsafe attachment entry");
    if (wrapped ? !/^attachments\/\d+\.bin$/.test(entry) : !declared.has(entry)) {
      invalid("unexpected attachment entry");
    }
    const size = inspectedFileSize(file);
    if (size > BACKUP_LIMITS.MAX_ATTACHMENT_ENTRY_BYTES) limit("attachment size");
    total += size;
  }
  if (total > BACKUP_LIMITS.MAX_ARCHIVE_BYTES) limit("archive size");
  if (wrapped) return manifest;
  for (const attachment of manifest.attachments) {
    const file = inspected.files.get(attachment.entry);
    if (!file) invalid(`missing attachment ${attachment.entry}`);
    const size = inspectedFileSize(file);
    if (attachment.encrypted) {
      if (size > BACKUP_LIMITS.MAX_ATTACHMENT_ENTRY_BYTES) limit("attachment size");
    } else {
      if (size > BACKUP_LIMITS.MAX_ATTACHMENT_BYTES) limit("attachment size");
      if (attachment.size !== undefined && size !== attachment.size) invalid("attachment size");
    }
  }
  if (total > BACKUP_LIMITS.MAX_TOTAL_ATTACHMENT_BYTES && !manifest.attachmentEncryption) {
    limit("total attachment size");
  }
  return manifest;
}

function backupZipOptions() {
  return {
    maxArchiveBytes: BACKUP_LIMITS.MAX_ARCHIVE_BYTES,
    maxEntries: BACKUP_LIMITS.MAX_ATTACHMENTS + 2,
    maxEntryBytes: BACKUP_LIMITS.MAX_ATTACHMENT_ENTRY_BYTES,
    readChunkBytes: BACKUP_ZIP_READ_CHUNK_BYTES,
  };
}

function unreadableZip(error: unknown): never {
  if (error instanceof BackupError || error instanceof ZipRandomAccessUnavailableError) throw error;
  if (error instanceof ZipLimitError) throw new BackupError("limit-exceeded", error.message);
  const message = error instanceof Error ? error.message : "unreadable ZIP";
  throw new BackupError("invalid-file", `Unreadable backup: ${message}`);
}

function requiredBackupEntries(archive: ZipArchive): { manifest: ZipEntryHandle; payload: ZipEntryHandle } {
  const byName = new Map(archive.entries.map((entry) => [entry.name, entry]));
  const manifest = byName.get(MANIFEST_ENTRY);
  const payload = byName.get(PAYLOAD_ENTRY);
  if (!manifest || !payload) throw new BackupError("invalid-file", "Not a Rama Open Notes backup file");
  if (manifest.size > BACKUP_LIMITS.MAX_MANIFEST_BYTES) limit("manifest size");
  if (payload.size > BACKUP_LIMITS.MAX_PAYLOAD_ENTRY_BYTES) limit("payload size");
  return { manifest, payload };
}

function buildInspectedBackup(archive: ZipArchive, manifestData: Uint8Array, payloadData: Uint8Array): InspectedBackup {
  let rawManifest: unknown;
  try { rawManifest = JSON.parse(dec.decode(manifestData)); }
  catch { throw new BackupError("invalid-file", "Backup manifest is corrupted"); }
  const manifest = normalizeManifest(rawManifest);
  let payloadText: string;
  try { payloadText = dec.decode(payloadData); }
  catch { throw new BackupError("invalid-file", "Backup payload is corrupted"); }

  const declared = new Map(manifest.attachments.map((attachment) => [attachment.entry, attachment]));
  const files = new Map<string, ZipEntryHandle>();
  for (const entry of archive.entries) {
    if (entry.name === MANIFEST_ENTRY || entry.name === PAYLOAD_ENTRY) continue;
    if (!entry.name.startsWith(ATTACHMENT_DIR) || !isSafeZipEntryName(entry.name) ||
        (manifest.encryptedManifest ? !/^attachments\/\d+\.bin$/.test(entry.name) : !declared.has(entry.name))) {
      throw new BackupError("invalid-file", `Unexpected backup entry: ${entry.name}`);
    }
    const meta = declared.get(entry.name);
    const maxSize = meta?.encrypted ? BACKUP_LIMITS.MAX_ATTACHMENT_ENTRY_BYTES : BACKUP_LIMITS.MAX_ATTACHMENT_BYTES;
    if (!manifest.encryptedManifest && entry.size > maxSize) limit("attachment size");
    files.set(entry.name, entry);
  }
  const inspected: InspectedBackup = { manifest, payloadText, files };
  validateInspectedBackup(inspected);
  return inspected;
}

/** Unpack + validate an owned buffer without decrypting protected metadata or copying attachments. */
export function inspectBackup(bytes: Uint8Array): InspectedBackup {
  if (!(bytes instanceof Uint8Array)) invalid("archive bytes");
  let archive: ZipArchive;
  try { archive = openZipBytes(bytes, backupZipOptions()); }
  catch (error) { unreadableZip(error); }
  const required = requiredBackupEntries(archive);
  let manifestData: Uint8Array;
  let payloadData: Uint8Array;
  try {
    if (!required.manifest.readSync || !required.payload.readSync) throw new Error("Synchronous ZIP reads are unavailable");
    manifestData = required.manifest.readSync();
    payloadData = required.payload.readSync();
  } catch (error) { unreadableZip(error); }
  return buildInspectedBackup(archive, manifestData, payloadData);
}

/** Validate an already-open archive, materializing only manifest.json and payload.json. */
export async function inspectBackupArchive(archive: ZipArchive): Promise<InspectedBackup> {
  const required = requiredBackupEntries(archive);
  let manifestData: Uint8Array;
  let payloadData: Uint8Array;
  try {
    manifestData = await required.manifest.read();
    payloadData = await required.payload.read();
  } catch (error) { unreadableZip(error); }
  return buildInspectedBackup(archive, manifestData, payloadData);
}

/** Inspect a file through bounded random-access reads; attachment bytes stay lazy. */
export async function inspectBackupSource(source: ZipRandomAccessSource): Promise<InspectedBackup> {
  let archive: ZipArchive;
  try { archive = await openZipArchive(source, backupZipOptions()); }
  catch (error) { unreadableZip(error); }
  return inspectBackupArchive(archive);
}

async function parsePayloadText(payloadText: string, passphrase?: string, archiveKey?: string): Promise<BackupPayload> {
  if (typeof payloadText !== "string") invalid("payload entry");
  if (byteLength(payloadText) > BACKUP_LIMITS.MAX_PAYLOAD_ENTRY_BYTES) limit("payload size");
  let text = payloadText;
  let encrypted = false;
  let probe: unknown;
  try { probe = JSON.parse(text); }
  catch { throw new BackupError("invalid-file", "Backup payload is not valid JSON"); }
  if (isRecord(probe) && hasOwn(probe, "enc")) {
    if (probe.enc !== ATTACHMENT_ENCRYPTION && probe.enc !== LEGACY_ATTACHMENT_ENCRYPTION) {
      invalid("payload encryption mode");
    }
    encrypted = true;
    if (!passphrase?.trim()) throw new BackupError("needs-passphrase", "This backup is encrypted — enter its passphrase");
    if (probe.enc === ATTACHMENT_ENCRYPTION) {
      const envelope = normalizeCipherEnvelope(probe, "payload");
      const key = archiveKey ?? await deriveBackupKey(passphrase.trim(), envelope.salt!, envelope.iter);
      text = decryptEnvelope(envelope, key, "payload", "text") as string;
    } else {
      text = await decryptLegacyPayload(probe, passphrase.trim());
    }
  }
  if (byteLength(text) > BACKUP_LIMITS.MAX_PAYLOAD_BYTES) limit("payload size");
  let data: unknown;
  try { data = JSON.parse(text); }
  catch {
    if (encrypted) throw new BackupError("wrong-passphrase", "Wrong backup passphrase or corrupted encrypted payload");
    throw new BackupError("invalid-file", "Backup payload is not valid JSON");
  }
  return normalizePayload(data);
}

/** Decrypt and parse (if needed) the payload, then strictly validate every restored field. */
export async function parseBackupPayload(payloadText: string, passphrase?: string): Promise<BackupPayload> {
  return parsePayloadText(payloadText, passphrase);
}

export interface OpenedBackup {
  manifest: BackupManifest;
  payload: BackupPayload;
  decryptFile(meta: BackupAttachmentMeta): Promise<Uint8Array>;
}

/** Authenticate metadata and derive the archive key once for restore. */
export async function openBackup(inspected: InspectedBackup, passphrase?: string): Promise<OpenedBackup> {
  const outer = validateInspectedBackup(inspected);
  let manifest = outer;
  let key: string | undefined;
  if (outer.encryptedManifest) {
    if (!passphrase?.trim()) throw new BackupError("needs-passphrase", "This backup is encrypted — enter its passphrase");
    key = await deriveBackupKey(passphrase.trim(), outer.attachmentSalt!);
    const manifestText = decryptEnvelope(outer.encryptedManifest, key, "manifest", "text") as string;
    if (byteLength(manifestText) > BACKUP_LIMITS.MAX_MANIFEST_BYTES) limit("manifest size");
    let raw: unknown;
    try { raw = JSON.parse(manifestText); }
    catch { throw new BackupError("wrong-passphrase", "Wrong backup passphrase or corrupted manifest"); }
    manifest = normalizeManifest(raw);
    if (manifest.encryptedManifest || !manifest.encrypted || manifest.schemaVersion !== outer.schemaVersion ||
        manifest.attachmentSalt !== outer.attachmentSalt || manifest.checksum !== outer.checksum) {
      invalid("encrypted manifest metadata");
    }
    validateInspectedBackup({ ...inspected, manifest });
  } else if (manifest.attachmentEncryption) {
    if (!passphrase?.trim()) throw new BackupError("needs-passphrase", "This backup is encrypted — enter its passphrase");
    key = await deriveBackupKey(passphrase.trim(), manifest.attachmentSalt!);
  }
  const payload = await parsePayloadText(inspected.payloadText, passphrase, key);
  if (payload.notes.length !== manifest.noteCount) invalid("manifest note count");
  validatePayloadAssetReferences(payload, manifest);
  return {
    manifest,
    payload,
    async decryptFile(meta: BackupAttachmentMeta): Promise<Uint8Array> {
      const file = inspected.files.get(meta.entry);
      if (!file) invalid(`missing attachment ${meta.entry}`);
      let raw: Uint8Array;
      try {
        raw = file instanceof Uint8Array ? file : await file.read();
      } catch (error) { unreadableZip(error); }
      if (raw.length > BACKUP_LIMITS.MAX_ATTACHMENT_ENTRY_BYTES) limit("attachment size");
      let data = raw;
      if (meta.encrypted) {
        if (manifest.attachmentEncryption === ATTACHMENT_ENCRYPTION) {
          let envelope: unknown;
          try { envelope = JSON.parse(dec.decode(raw)); }
          catch { throw new BackupError("wrong-passphrase", "Wrong backup passphrase or corrupted attachment"); }
          data = decryptEnvelope(normalizeCipherEnvelope(envelope, "attachment"), key!, `attachment:${meta.entry}`, "bytes") as Uint8Array;
        } else {
          data = await decryptLegacyAttachment(raw, passphrase!.trim(), manifest.attachmentSalt!, key);
        }
      }
      if (meta.size !== undefined && data.length !== meta.size) invalid("decrypted attachment size");
      if (meta.sha256 !== undefined && sha256Bytes(data) !== meta.sha256) {
        throw new BackupError("checksum-mismatch", `Attachment failed its integrity check: ${meta.name}`);
      }
      return data;
    },
  };
}

/** Return plaintext attachment bytes, verifying the size/hash added by new backups. */
export async function decryptBackupFiles(inspected: InspectedBackup, passphrase?: string): Promise<Map<string, Uint8Array>> {
  const opened = await openBackup(inspected, passphrase);
  const out = new Map<string, Uint8Array>();
  for (const meta of opened.manifest.attachments) out.set(meta.entry, await opened.decryptFile(meta));
  return out;
}

export function referencedAssetKeys(payload: BackupPayload): Set<string> {
  const keys = new Set<string>();
  for (const note of payload.notes) {
    for (const uri of note.images) if (uri.startsWith(ASSET_PREFIX)) keys.add(uri);
    for (const file of note.files) if (file.path.startsWith(ASSET_PREFIX)) keys.add(file.path);
    if (note.filePath?.startsWith(ASSET_PREFIX)) keys.add(note.filePath);
  }
  for (const memo of payload.voiceMemos ?? []) {
    if (memo.path.startsWith(ASSET_PREFIX)) keys.add(memo.path);
  }
  return keys;
}

export function validatePayloadAssetReferences(payload: BackupPayload, manifest: BackupManifest): void {
  const declared = new Set(manifest.attachments.map((attachment) => attachment.key));
  for (const key of referencedAssetKeys(payload)) {
    if (!declared.has(key)) invalid(`payload references missing attachment ${key}`);
  }
}

/** Replace portable keys in-place; unresolved keys are errors, never dangling local paths. */
export function rewriteAssetPaths(payload: BackupPayload, keyToUri: Map<string, string>): void {
  const mapUri = (uri: string): string => {
    if (!uri.startsWith(ASSET_PREFIX)) return uri;
    const local = keyToUri.get(uri);
    if (!local) throw new BackupError("invalid-file", `Attachment data is missing for ${uri}`);
    return local;
  };
  for (const note of payload.notes) {
    note.images = note.images.map(mapUri);
    for (const file of note.files) file.path = mapUri(file.path);
    if (note.filePath) note.filePath = mapUri(note.filePath);
  }
  for (const memo of payload.voiceMemos ?? []) memo.path = mapUri(memo.path);
}

// ---- merge / replace planning (pure) ----

export interface RestorePlan {
  notes: Note[];
  folders: Folder[];
  revisions: Record<string, NoteRevision[]>;
  voiceMemos: VoiceMemo[];
  added: number;
  skipped: number;
}

/** Merge incoming notes into current state (skip existing ids) or replace entirely. */
export function planRestore(
  current: { notes: Note[]; folders: Folder[]; revisions: Record<string, NoteRevision[]>; voiceMemos?: VoiceMemo[] },
  incoming: BackupPayload,
  mode: "merge" | "replace",
): RestorePlan {
  if (mode === "replace") {
    return {
      notes: incoming.notes,
      folders: incoming.folders,
      revisions: incoming.revisions,
      voiceMemos: incoming.voiceMemos ?? [],
      added: incoming.notes.length,
      skipped: 0,
    };
  }
  const ids = new Set(current.notes.map((note) => note.id));
  const fresh = incoming.notes.filter((note) => note && typeof note.id === "string" && !ids.has(note.id));
  const revisions = { ...current.revisions };
  for (const note of fresh) {
    const revs = incoming.revisions?.[note.id];
    if (Array.isArray(revs) && revs.length && !revisions[note.id]) revisions[note.id] = revs;
  }
  const voiceMemoIds = new Set((current.voiceMemos ?? []).map((memo) => memo.id));
  const voiceMemos = [...(current.voiceMemos ?? [])];
  for (const memo of incoming.voiceMemos ?? []) {
    if (!voiceMemoIds.has(memo.id)) {
      voiceMemoIds.add(memo.id);
      voiceMemos.push(memo);
    }
  }
  const folders = [...current.folders];
  for (const folder of incoming.folders ?? []) {
    if (folder && typeof folder.name === "string" &&
        !folders.some((existing) => existing.name === folder.name && existing.parent === (folder.parent ?? null))) {
      folders.push({
        name: folder.name, parent: folder.parent ?? null,
        createdAt: folder.createdAt ?? Date.now(), color: folder.color ?? "", icon: folder.icon ?? "",
      });
    }
  }
  return { notes: [...current.notes, ...fresh], folders, revisions, voiceMemos, added: fresh.length, skipped: incoming.notes.length - fresh.length };
}

function noteArtifactPaths(note: Note): string[] {
  return [...note.images, ...note.files.map((file) => file.path), ...(note.filePath ? [note.filePath] : [])];
}

function isManagedArtifactPath(path: string, documentDirectory: string): boolean {
  const root = documentDirectory.endsWith("/") ? documentDirectory : `${documentDirectory}/`;
  if (!root || !path.startsWith(root)) return false;
  let relative: string;
  try { relative = decodeURIComponent(path.slice(root.length)); }
  catch { return false; }
  if (!relative || relative.includes("\\")) return false;
  const parts = relative.split("/");
  return parts.length >= 2 && (parts[0] === "images" || parts[0] === "files") &&
    parts.slice(1).every((part) => !!part && part !== "." && part !== "..");
}

/** Old replace-only artifacts safe to delete after commit; shared/foreign paths are retained. */
export function planArtifactCleanup(
  previous: Note[],
  next: Note[],
  documentDirectory: string,
  previousVoiceMemos: VoiceMemo[] = [],
  nextVoiceMemos: VoiceMemo[] = [],
): string[] {
  const retained = new Set([...next.flatMap(noteArtifactPaths), ...nextVoiceMemos.map((memo) => memo.path)]);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const path of [...previous.flatMap(noteArtifactPaths), ...previousVoiceMemos.map((memo) => memo.path)]) {
    if (!retained.has(path) && !seen.has(path) && isManagedArtifactPath(path, documentDirectory)) {
      seen.add(path);
      out.push(path);
    }
  }
  return out;
}

export function backupFileName(d: Date = new Date()): string {
  const p = (x: number) => String(x).padStart(2, "0");
  return `rama-open-notes-backup-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.zip`;
}
