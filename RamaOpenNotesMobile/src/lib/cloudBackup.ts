import * as FileSystem from "expo-file-system/legacy";
import { File, FileMode } from "expo-file-system";
import { store } from "./store";
import { uid } from "./id";
import {
  b64ToBytes, bytesToB64, writeZip, ZipLimitError, ZipRandomAccessUnavailableError,
  type ZipRandomAccessSource, type ZipReadSession,
} from "./zip";
import {
  ASSET_PREFIX, BACKUP_LIMITS, BackupError, backupFileName, createBackupArchivePlan,
  backupArchiveEntries, inspectBackup, inspectBackupSource, openBackup,
  planArtifactCleanup, planRestore, referencedAssetKeys, rewriteAssetPaths,
  sanitizePrefs,
  type BackupFileEntry, type BackupPayload, type InspectedBackup, type OpenedBackup,
} from "./backup";
import type { Note } from "./types";

const EXT_RE = /\.([a-z0-9]+)$/i;
const WRITE_CHUNK_BYTES = 192 * 1024; // multiple of 3, so each base64 chunk is independent
const BUFFERED_ARCHIVE_FALLBACK_BYTES = 16 * 1024 * 1024;

function baseName(path: string): string {
  const clean = (path.split("/").pop() ?? "").split("?")[0];
  return clean.replace(/[^\w.-]+/g, "_") || "file";
}

function extOf(name: string, mime?: string): string {
  const match = EXT_RE.exec(name);
  if (match) return match[1].toLowerCase();
  if (mime?.includes("png")) return "png";
  if (mime?.includes("jpeg") || mime?.includes("jpg")) return "jpg";
  if (mime?.includes("pdf")) return "pdf";
  return "bin";
}

/** Read a local/data URI into bytes. Unreadable assets abort the export explicitly. */
async function readAssetBytes(uri: string): Promise<Uint8Array> {
  try {
    if (uri.startsWith("data:")) {
      const comma = uri.indexOf(",");
      const header = uri.slice(5, comma);
      const encoded = uri.slice(comma + 1);
      if (comma < 0 || !header.includes(";base64")) {
        throw new BackupError("unreadable-asset", `Unsupported attachment data URI: ${baseName(uri)}`);
      }
      if (encoded.length > Math.ceil(BACKUP_LIMITS.MAX_ATTACHMENT_BYTES * 4 / 3) + 4) {
        throw new BackupError("limit-exceeded", `Attachment is too large: ${baseName(uri)}`);
      }
      const data = b64ToBytes(encoded);
      if (data.length > BACKUP_LIMITS.MAX_ATTACHMENT_BYTES) {
        throw new BackupError("limit-exceeded", `Attachment is too large: ${baseName(uri)}`);
      }
      return data;
    }
    if (uri.startsWith("file:") || uri.startsWith("content:") || uri.startsWith("/")) {
      const info = await FileSystem.getInfoAsync(uri);
      if (!info.exists || info.isDirectory) {
        throw new BackupError("unreadable-asset", `Attachment no longer exists: ${baseName(uri)}`);
      }
      if (info.size > BACKUP_LIMITS.MAX_ATTACHMENT_BYTES) {
        throw new BackupError("limit-exceeded", `Attachment is too large: ${baseName(uri)}`);
      }
      const b64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
      const data = b64ToBytes(b64);
      if (data.length > BACKUP_LIMITS.MAX_ATTACHMENT_BYTES) {
        throw new BackupError("limit-exceeded", `Attachment is too large: ${baseName(uri)}`);
      }
      return data;
    }
    throw new BackupError("unreadable-asset", `Attachment is not available as a local file: ${baseName(uri)}`);
  } catch (error) {
    if (error instanceof BackupError) throw error;
    throw new BackupError("unreadable-asset", `Could not read attachment: ${baseName(uri)}`);
  }
}

/** Build the portable payload: clone store state and swap local attachment paths for asset keys. */
async function collectPayload(): Promise<{ payload: BackupPayload; files: BackupFileEntry[] }> {
  let notes: Note[];
  let voiceMemos: BackupPayload["voiceMemos"];
  let folders: BackupPayload["folders"];
  let revisions: BackupPayload["revisions"];
  try {
    notes = JSON.parse(JSON.stringify(store.notes)) as Note[];
    voiceMemos = JSON.parse(JSON.stringify(store.voiceMemos)) as BackupPayload["voiceMemos"];
    folders = JSON.parse(JSON.stringify(store.folders));
    revisions = JSON.parse(JSON.stringify(store.revisionsMap));
  } catch {
    throw new BackupError("invalid-file", "Local notes could not be prepared for backup");
  }

  const srcToKey = new Map<string, string>();
  const files: BackupFileEntry[] = [];

  const assetFor = (uri: string, dir: "images" | "files", nameHint: string, mime?: string): string => {
    if (uri.startsWith(ASSET_PREFIX)) {
      throw new BackupError("unreadable-asset", `Attachment is not available locally: ${baseName(uri)}`);
    }
    const cached = srcToKey.get(uri);
    if (cached) return cached;
    if (files.length >= BACKUP_LIMITS.MAX_ATTACHMENTS) {
      throw new BackupError("limit-exceeded", "Backup has too many attachments");
    }
    const dataMime = uri.startsWith("data:") ? uri.slice(5, uri.indexOf(";")) : undefined;
    const safeHint = nameHint.startsWith("data:") ? "file" : nameHint;
    const name = baseName(safeHint).slice(0, 80) || "file";
    const key = `${ASSET_PREFIX}${files.length}`;
    const fname = `${files.length}_${name.replace(/\.[^.]+$/, "") || "file"}.${extOf(name, mime ?? dataMime)}`;
    files.push({ key, entry: `attachments/${fname}`, name, dir, mime: mime ?? dataMime, read: () => readAssetBytes(uri) });
    srcToKey.set(uri, key);
    return key;
  };

  for (const note of notes) {
    if (Array.isArray(note.images)) {
      const next: string[] = [];
      for (const uri of note.images) {
        if (typeof uri !== "string") throw new BackupError("invalid-file", "A note contains an invalid image reference");
        next.push(await assetFor(uri, "images", baseName(uri)));
      }
      note.images = next;
    }
    if (Array.isArray(note.files)) {
      for (const file of note.files) {
        if (!file || typeof file.path !== "string") {
          throw new BackupError("invalid-file", "A note contains an invalid file attachment");
        }
        file.path = await assetFor(file.path, "files", file.name || baseName(file.path), file.mime);
      }
    }
    if (note.filePath) {
      note.filePath = await assetFor(note.filePath, "files", note.fileName || baseName(note.filePath));
    }
  }
  for (const memo of voiceMemos) {
    memo.path = await assetFor(memo.path, "files", `${memo.title}.m4a`, memo.mime);
  }

  return {
    payload: {
      version: 2, exportedAt: new Date().toISOString(), notes, folders,
      prefs: sanitizePrefs(store.prefs), revisions, voiceMemos,
    },
    files,
  };
}

/** Append bytes as bounded base64 chunks using the SDK 58 legacy API. */
async function writeBytesChunked(path: string, bytes: Uint8Array): Promise<void> {
  if (!bytes.length) {
    await FileSystem.writeAsStringAsync(path, "", { encoding: FileSystem.EncodingType.Base64 });
    return;
  }
  let append = false;
  for (let offset = 0; offset < bytes.length; offset += WRITE_CHUNK_BYTES) {
    const chunk = bytes.subarray(offset, Math.min(offset + WRITE_CHUNK_BYTES, bytes.length));
    await FileSystem.writeAsStringAsync(path, bytesToB64(chunk), {
      encoding: FileSystem.EncodingType.Base64,
      append,
    });
    append = true;
  }
}

/** Package + stream the backup zip into the cache dir. Returns the local file path. */
export async function exportBackup(passphrase?: string): Promise<string> {
  const { payload, files } = await collectPayload();
  const plan = await createBackupArchivePlan({ payload, attachmentFiles: files, passphrase });
  const name = backupFileName().replace(/\.zip$/, `-${uid()}.zip`);
  const path = `${FileSystem.cacheDirectory}${name}`;
  const temporary = `${path}.tmp`;
  let append = false;
  try {
    await writeZip(backupArchiveEntries(plan), async (chunk) => {
      await FileSystem.writeAsStringAsync(temporary, bytesToB64(chunk), {
        encoding: FileSystem.EncodingType.Base64,
        append,
      });
      append = true;
    });
    await FileSystem.moveAsync({ from: temporary, to: path });
    return path;
  } catch (error) {
    await FileSystem.deleteAsync(temporary, { idempotent: true }).catch(() => {});
    throw error;
  }
}

/** Preflight metadata before any base64 string or decoded archive buffer is allocated. */
async function backupFileSize(uri: string): Promise<number> {
  const info = await FileSystem.getInfoAsync(uri);
  if (!info.exists || info.isDirectory) throw new BackupError("invalid-file", "The selected backup file is unavailable");
  if (!Number.isSafeInteger(info.size) || info.size < 0) {
    throw new BackupError("invalid-file", "The selected backup file is unreadable");
  }
  if (info.size > BACKUP_LIMITS.MAX_ARCHIVE_BYTES) {
    throw new BackupError("limit-exceeded", "Backup archive is too large");
  }
  return info.size;
}

async function readBackupFileKnownSize(uri: string, expectedSize: number): Promise<Uint8Array> {
  try {
    const b64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
    const bytes = b64ToBytes(b64, BACKUP_LIMITS.MAX_ARCHIVE_BYTES);
    if (bytes.length !== expectedSize) throw new Error("Backup file changed while it was being read");
    return bytes;
  } catch (error) {
    if (error instanceof BackupError) throw error;
    if (error instanceof ZipLimitError) throw new BackupError("limit-exceeded", "Backup archive is too large");
    throw new BackupError("invalid-file", "The selected backup file is unreadable");
  }
}

/** Read a picked backup file into bytes, enforcing the archive limit before reading. */
export async function readBackupFile(uri: string): Promise<Uint8Array> {
  return readBackupFileKnownSize(uri, await backupFileSize(uri));
}

function checkedRange(size: number, offset: number, length: number): void {
  if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length < 0 ||
      offset + length > size) {
    throw new Error("Invalid ZIP read range");
  }
}

/**
 * SDK 58 FileHandle is preferred. The legacy positional base64 API is a bounded
 * compatibility path; whole-file base64 is used only as a small last resort.
 */
function backupFileSource(uri: string, size: number): ZipRandomAccessSource {
  return {
    size,
    async open(): Promise<ZipReadSession> {
      if (typeof File === "function") {
        try {
          const file = new File(uri);
          if (!file.exists || file.size !== size) throw new Error("Backup file changed");
          const handle = file.open(FileMode.ReadOnly);
          if (handle.size !== size) {
            handle.close();
            throw new Error("Backup file changed");
          }
          return {
            size,
            async read(offset, length) {
              checkedRange(size, offset, length);
              handle.offset = offset;
              const bytes = await handle.readBytes(length);
              if (bytes.length !== length) throw new Error("Truncated backup file");
              return bytes;
            },
            close() { handle.close(); },
          };
        } catch {
          // Try the legacy range reader for SAF/content URIs or older runtimes.
        }
      }

      try {
        if (typeof FileSystem.readAsStringAsync !== "function") throw new Error("Range reads are unavailable");
        const info = await FileSystem.getInfoAsync(uri);
        if (!info.exists || info.isDirectory || info.size !== size) throw new Error("Backup file changed");
        return {
          size,
          async read(offset, length) {
            checkedRange(size, offset, length);
            // Base64 groups must start on a three-byte boundary; retain at most two extra bytes.
            const alignedOffset = Math.floor(offset / 3) * 3;
            const end = Math.min(size, alignedOffset + Math.ceil((offset - alignedOffset + length) / 3) * 3);
            const encoded = await FileSystem.readAsStringAsync(uri, {
              encoding: FileSystem.EncodingType.Base64,
              position: alignedOffset,
              length: end - alignedOffset,
            });
            const decoded = b64ToBytes(encoded, end - alignedOffset);
            const start = offset - alignedOffset;
            if (decoded.length < start + length) throw new Error("Truncated backup file");
            return decoded.subarray(start, start + length);
          },
          close() {},
        };
      } catch {
        throw new ZipRandomAccessUnavailableError("This platform cannot read backup files by range");
      }
    },
  };
}

export async function inspectBackupFile(uri: string): Promise<InspectedBackup> {
  const size = await backupFileSize(uri);
  try {
    return await inspectBackupSource(backupFileSource(uri, size));
  } catch (error) {
    if (!(error instanceof ZipRandomAccessUnavailableError)) throw error;
    if (size > BUFFERED_ARCHIVE_FALLBACK_BYTES) {
      throw new BackupError("limit-exceeded", "Backup archive exceeds the 16 MiB buffered fallback on this platform");
    }
    return inspectBackup(await readBackupFileKnownSize(uri, size));
  }
}

/** Delete every path even if one fails; retry once for interrupted native operations. */
async function deleteFiles(paths: Iterable<string>): Promise<string[]> {
  const failed: string[] = [];
  for (const path of new Set(paths)) {
    let lastError: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        await FileSystem.deleteAsync(path, { idempotent: true });
        lastError = null;
        break;
      } catch (error) { lastError = error; }
    }
    if (lastError) failed.push(path);
  }
  return failed;
}

/** Write only required attachments and return asset-key → local URI. */
async function materializeAttachments(
  opened: OpenedBackup,
  requiredKeys: Set<string>,
  created: string[],
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const meta of opened.manifest.attachments) {
    if (!requiredKeys.has(meta.key)) continue;
    const data = await opened.decryptFile(meta);
    const dir = `${FileSystem.documentDirectory}${meta.dir === "images" ? "images" : "files"}/`;
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
    const dest = `${dir}${uid()}_${baseName(meta.name)}`;
    // Track before writing so a partially-created native file is also rolled back.
    created.push(dest);
    await writeBytesChunked(dest, data);
    out.set(meta.key, dest);
  }
  return out;
}

/** Validate + apply an already-inspected backup with store/disk rollback. */
export async function applyInspectedBackup(
  inspected: InspectedBackup,
  opts: { passphrase?: string; mode: "merge" | "replace" },
): Promise<{ added: number; skipped: number; mode: "merge" | "replace" }> {
  const opened = await openBackup(inspected, opts.passphrase);
  const { payload } = opened;

  // Hold a revision token so edits during attachment preparation cannot be lost.
  const expectedRevision = store.rev;
  const snapshot = store.snapshotState();
  const plan = planRestore(
    { notes: store.notes, folders: store.folders, revisions: store.revisionsMap, voiceMemos: store.voiceMemos },
    payload,
    opts.mode,
  );
  plan.notes = plan.notes.map((note) => ({
    ...note,
    images: [...note.images],
    files: note.files.map((file) => ({ ...file })),
  }));
  const requiredKeys = referencedAssetKeys({ ...payload, notes: plan.notes });
  const created: string[] = [];
  let attemptedCommit = false;
  let committed = false;
  try {
    const keyToUri = await materializeAttachments(opened, requiredKeys, created);
    rewriteAssetPaths({ ...payload, notes: plan.notes }, keyToUri);
    attemptedCommit = true;
    const added = await store.applyBackup(
      plan, opts.mode, opts.mode === "replace" ? sanitizePrefs(payload.prefs) : undefined,
      expectedRevision,
    );
    committed = true;

    if (opts.mode === "replace") {
      const obsolete = planArtifactCleanup(snapshot.notes, plan.notes, FileSystem.documentDirectory ?? "", snapshot.voiceMemos, plan.voiceMemos);
      const failed = await deleteFiles(obsolete);
      if (failed.length) {
        throw new BackupError("cleanup-failed", `Restore committed, but ${failed.length} old attachment file(s) could not be removed`);
      }
    }
    return { added, skipped: plan.skipped, mode: opts.mode };
  } catch (error) {
    if (!committed) {
      const rollbackErrors: string[] = [];
      const revisionConflict = error instanceof BackupError && error.code === "restore-conflict";
      if (attemptedCommit && !revisionConflict) {
        try { await store.restoreState(snapshot); }
        catch (rollbackError) {
          rollbackErrors.push(`store rollback failed: ${rollbackError instanceof Error ? rollbackError.message : "unknown error"}`);
        }
      }
      rollbackErrors.push(...await deleteFiles(created));
      if (rollbackErrors.length) {
        throw new BackupError("rollback-failed", `Restore failed and rollback was incomplete: ${rollbackErrors.join("; ")}`);
      }
    }
    throw error;
  }
}

export function backupErrorMessage(error: unknown): string {
  if (error instanceof BackupError) {
    switch (error.code) {
      case "invalid-file": return error.message;
      case "unsupported-version": return error.message;
      case "checksum-mismatch": return "That file looks corrupted — try exporting the backup again.";
      case "needs-passphrase": return "This backup is encrypted — enter its passphrase.";
      case "wrong-passphrase": return "Wrong backup passphrase.";
      case "unreadable-asset": return error.message;
      case "limit-exceeded": return error.message;
      case "cleanup-failed": return error.message;
      case "rollback-failed": return error.message;
    }
    return error.message;
  }
  return "Backup failed — please try again.";
}
