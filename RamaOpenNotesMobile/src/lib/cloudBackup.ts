import * as FileSystem from "expo-file-system/legacy";
import { store } from "./store";
import { uid } from "./id";
import { b64ToBytes, bytesToB64 } from "./zip";
import {
  ASSET_PREFIX, BackupError, backupFileName, createBackupArchive, inspectBackup,
  parseBackupPayload, planRestore, sanitizePrefs,
  type BackupFileEntry, type BackupPayload, type InspectedBackup,
} from "./backup";
import type { Note } from "./types";

const EXT_RE = /\.([a-z0-9]+)$/i;

function baseName(path: string): string {
  const clean = (path.split("/").pop() ?? "").split("?")[0];
  return clean.replace(/[^\w.-]+/g, "_") || "file";
}

function extOf(name: string, mime?: string): string {
  const m = EXT_RE.exec(name);
  if (m) return m[1].toLowerCase();
  if (mime?.includes("png")) return "png";
  if (mime?.includes("jpeg") || mime?.includes("jpg")) return "jpg";
  if (mime?.includes("pdf")) return "pdf";
  return "bin";
}

/** Read a local/data URI into bytes; returns null for unreadable or remote URIs. */
async function readAssetBytes(uri: string): Promise<Uint8Array | null> {
  try {
    if (uri.startsWith("data:")) {
      const b64 = uri.split(",")[1];
      return b64 ? b64ToBytes(b64) : null;
    }
    if (uri.startsWith("file") || uri.startsWith("content") || uri.startsWith("/")) {
      const b64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
      return b64ToBytes(b64);
    }
  } catch { /* unreadable */ }
  return null;
}

/** Build the portable payload: clone store state and swap local attachment paths for asset keys. */
async function collectPayload(): Promise<{ payload: BackupPayload; files: BackupFileEntry[] }> {
  const notes = JSON.parse(JSON.stringify(store.notes)) as Note[];
  const folders = JSON.parse(JSON.stringify(store.folders));
  const prefs = sanitizePrefs(store.prefs);
  const revisions = JSON.parse(JSON.stringify(store.revisionsMap));

  const srcToKey = new Map<string, string>();
  const files: BackupFileEntry[] = [];

  const assetFor = async (uri: string, dir: "images" | "files", nameHint: string, mime?: string): Promise<string | null> => {
    if (uri.startsWith(ASSET_PREFIX)) return uri;
    const cached = srcToKey.get(uri);
    if (cached) return cached;
    const data = await readAssetBytes(uri);
    if (!data) return null; // keep original reference if unreadable
    const dataMime = uri.startsWith("data:") ? uri.slice(5, uri.indexOf(";")) : undefined;
    const safeHint = nameHint.startsWith("data:") ? "file" : nameHint;
    const name = baseName(safeHint).slice(0, 80) || "file";
    const entry = `${ASSET_PREFIX}${files.length}`;
    const fname = `${files.length}_${name.replace(/\.[^.]+$/, "") || "file"}.${extOf(name, mime ?? dataMime)}`;
    files.push({ key: entry, entry: `attachments/${fname}`, name, dir, mime: mime ?? dataMime, data });
    srcToKey.set(uri, entry);
    return entry;
  };

  for (const n of notes) {
    if (Array.isArray(n.images)) {
      const next: string[] = [];
      for (const uri of n.images) {
        if (typeof uri !== "string") continue;
        const key = await assetFor(uri, "images", baseName(uri));
        next.push(key ?? uri);
      }
      n.images = next;
    }
    if (Array.isArray(n.files)) {
      for (const f of n.files) {
        if (!f?.path) continue;
        const key = await assetFor(f.path, "files", f.name || baseName(f.path), f.mime);
        if (key) f.path = key;
      }
    }
    if (n.filePath) {
      const key = await assetFor(n.filePath, "files", n.fileName || baseName(n.filePath));
      if (key) n.filePath = key;
    }
  }

  return {
    payload: { version: 2, exportedAt: new Date().toISOString(), notes, folders, prefs, revisions },
    files,
  };
}

/** Package + write the backup zip into the cache dir. Returns the local file path. */
export async function exportBackup(passphrase?: string): Promise<string> {
  const { payload, files } = await collectPayload();
  const { zip } = createBackupArchive({ payload, attachmentFiles: files, passphrase });
  const name = backupFileName();
  const path = `${FileSystem.cacheDirectory}${name}`;
  await FileSystem.writeAsStringAsync(path, bytesToB64(zip), { encoding: FileSystem.EncodingType.Base64 });
  return path;
}

/** Read a picked backup file into bytes. */
export async function readBackupFile(uri: string): Promise<Uint8Array> {
  const b64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
  return b64ToBytes(b64);
}

export async function inspectBackupFile(uri: string): Promise<InspectedBackup> {
  return inspectBackup(await readBackupFile(uri));
}

/** Write attachment entries from an inspected backup to disk; returns asset-key → local URI. */
async function materializeAttachments(inspected: InspectedBackup): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const meta of inspected.manifest.attachments ?? []) {
    const data = inspected.files.get(meta.entry);
    if (!data) continue;
    const dir = `${FileSystem.documentDirectory}${meta.dir === "images" ? "images" : "files"}/`;
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true }).catch(() => {});
    const dest = `${dir}${uid()}_${baseName(meta.name)}`;
    await FileSystem.writeAsStringAsync(dest, bytesToB64(data), { encoding: FileSystem.EncodingType.Base64 });
    out.set(meta.key, dest);
  }
  return out;
}

/** Replace asset keys inside payload notes with freshly written local URIs. */
function rewriteAssetPaths(payload: BackupPayload, keyToUri: Map<string, string>) {
  for (const n of payload.notes) {
    const mapUri = (u: string) => (u.startsWith(ASSET_PREFIX) ? keyToUri.get(u) ?? u : u);
    if (Array.isArray(n.images)) n.images = n.images.map(mapUri);
    if (Array.isArray(n.files)) for (const f of n.files) if (f?.path) f.path = mapUri(f.path);
    if (n.filePath) n.filePath = mapUri(n.filePath);
  }
}

/** Validate + apply an already-inspected backup. Handles rollback on failure. */
export async function applyInspectedBackup(
  inspected: InspectedBackup,
  opts: { passphrase?: string; mode: "merge" | "replace" },
): Promise<{ added: number; skipped: number; mode: "merge" | "replace" }> {
  const payload = parseBackupPayload(inspected.payloadText, opts.passphrase);
  const keyToUri = await materializeAttachments(inspected);
  rewriteAssetPaths(payload, keyToUri);

  const plan = planRestore(
    { notes: store.notes, folders: store.folders, revisions: store.revisionsMap },
    payload,
    opts.mode,
  );

  const snapshot = store.snapshotState();
  try {
    const added = await store.applyBackup(plan, opts.mode, opts.mode === "replace" ? sanitizePrefs(payload.prefs) : undefined);
    return { added, skipped: plan.skipped, mode: opts.mode };
  } catch (e) {
    await store.restoreState(snapshot).catch(() => {});
    throw e;
  }
}

export function backupErrorMessage(e: unknown): string {
  if (e instanceof BackupError) {
    switch (e.code) {
      case "invalid-file": return e.message;
      case "unsupported-version": return e.message;
      case "checksum-mismatch": return "That file looks corrupted — try exporting the backup again.";
      case "needs-passphrase": return "This backup is encrypted — enter its passphrase.";
      case "wrong-passphrase": return "Wrong backup passphrase.";
    }
    return e.message;
  }
  return "Backup failed — please try again.";
}
