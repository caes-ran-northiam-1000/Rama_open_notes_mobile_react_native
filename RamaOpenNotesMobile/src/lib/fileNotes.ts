import * as FileSystem from "expo-file-system/legacy";
import AsyncStorage from "@react-native-async-storage/async-storage";
import CryptoJS from "crypto-js";
import * as ImageManipulator from "expo-image-manipulator";
import { uid } from "./id";

export const TEXT_KINDS = new Set(["txt","md","markdown","json","csv","html","htm","xml","swift","c","h","cpp","hpp","ts","tsx","js","jsx","py","rb","go","rs","java","kt","css","scss","less","sql","sh","log","tex","rtf","yaml","yml","ini","cfg","env","lua","php","toml"]);
export const KIND_ICONS: Record<string, string> = {
  pdf: "document-text", md: "logo-markdown", markdown: "logo-markdown", txt: "document-text-outline",
  json: "code-slash", csv: "grid-outline", html: "code", xml: "code", swift: "logo-apple",
  c: "code", cpp: "code", h: "code", ts: "code", tsx: "code", js: "logo-javascript", jsx: "logo-javascript",
  py: "code", rb: "code", go: "code", rs: "code", java: "code", kt: "code", css: "color-palette", scss: "color-palette",
  sql: "server", sh: "terminal", log: "document", tex: "document", rtf: "document", yaml: "code", yml: "code",
  doc: "document", docx: "document", pages: "document", default: "attach",
};
export function kindOf(name: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(name || "");
  return (m?.[1] ?? "").toLowerCase();
}
export function isTextKind(kind: string) { return TEXT_KINDS.has(kind); }
export const IMAGE_KINDS = new Set(["png","jpg","jpeg","gif","webp","bmp","heic"]);
export function isImageKind(kind: string) { return IMAGE_KINDS.has(kind); }
export const AUDIO_KINDS = new Set(["mp3","m4a","aac","wav","ogg","flac","opus","wma","aiff","midi"]);
export function isAudioKind(kind: string) { return AUDIO_KINDS.has(kind); }

export async function importFiles(uris: { uri: string; name?: string | null }[]): Promise<{ name: string; path: string; kind: string; body: string }[]> {
  const dir = `${FileSystem.documentDirectory}files/`;
  await FileSystem.makeDirectoryAsync(dir, { intermediates: true }).catch(() => {});
  const out = [];
  for (const a of uris) {
    const orig = a.name || "file";
    const kind = kindOf(orig);
    const dest = `${dir}${uid()}_${orig.replace(/[^\w.-]+/g, "_")}`;
    await FileSystem.copyAsync({ from: a.uri, to: dest });
    let body = "";
    if (isTextKind(kind)) body = await FileSystem.readAsStringAsync(dest).catch(() => "");
    out.push({ name: orig, path: dest, kind, body });
  }
  return out;
}

export async function writeFileNote(path: string, content: string) {
  await FileSystem.writeAsStringAsync(path, content);
}

const IMG_INDEX_KEY = "@rama/image-index/v1";
async function imgIndex(): Promise<Record<string, string>> {
  try { return JSON.parse(await AsyncStorage.getItem(IMG_INDEX_KEY) ?? "{}"); } catch { return {}; }
}
/** Downscale an image file URI to max 2048px longest edge, JPEG q0.85. */
export async function downscaleImageUri(uri: string): Promise<string> {
  try {
    const res = await ImageManipulator.manipulateAsync(uri, [{ resize: { width: 2048 } }], { compress: 0.85, format: ImageManipulator.SaveFormat.JPEG });
    return res.uri;
  } catch { return uri; }
}

/** Copy an image URI into the app's images dir and return the file path. */
export async function saveImageUriToDisk(uri: string): Promise<string> {
  const dir = `${FileSystem.documentDirectory}images/`;
  await FileSystem.makeDirectoryAsync(dir, { intermediates: true }).catch(() => {});
  const dest = `${dir}${Date.now()}_${Math.random().toString(36).slice(2, 8)}.jpg`;
  await FileSystem.copyAsync({ from: uri, to: dest });
  return dest;
}

export async function saveImageToDisk(base64: string, ext = "jpg"): Promise<string> {
  const hash = CryptoJS.SHA256(base64).toString();
  const idx = await imgIndex();
  if (idx[hash]) {
    const info = await FileSystem.getInfoAsync(idx[hash]).catch(() => null);
    if (info?.exists) return idx[hash];
  }
  const dir = `${FileSystem.documentDirectory}images/`;
  await FileSystem.makeDirectoryAsync(dir, { intermediates: true }).catch(() => {});
  const dest = `${dir}${uid()}_${Date.now()}.${ext}`;
  try {
    await FileSystem.writeAsStringAsync(dest, base64, { encoding: FileSystem.EncodingType.Base64 });
  } catch (error) {
    await FileSystem.deleteAsync(dest, { idempotent: true }).catch(() => {});
    throw error;
  }
  idx[hash] = dest;
  const keys = Object.keys(idx);
  if (keys.length > 500) for (const k of keys.slice(0, keys.length - 500)) delete idx[k];
  AsyncStorage.setItem(IMG_INDEX_KEY, JSON.stringify(idx)).catch(() => {});
  return dest;
}

export function noteArtifactPaths(note: { images?: string[]; files?: { path: string }[]; filePath?: string }): string[] {
  return [...(note.images ?? []), ...(note.files ?? []).map((f) => f.path), ...(note.filePath ? [note.filePath] : [])];
}

/** Delete a file from disk only if it lives inside the app's documentDirectory. */
export async function deleteFileIfLocal(path?: string | null): Promise<void> {
  const root = FileSystem.documentDirectory ?? "";
  if (!path || !root || !path.startsWith(root) || path === root || path.slice(root.length).split("/").includes("..")) return;
  await FileSystem.deleteAsync(path, { idempotent: true }).catch(() => {});
}

/** Remove a note's artifacts unless another retained note still references them. */
export async function deleteNoteArtifacts(note: { images?: string[]; files?: { path: string }[]; filePath?: string }, retainedPaths: Iterable<string> = []): Promise<void> {
  const retained = new Set(retainedPaths);
  for (const p of new Set(noteArtifactPaths(note))) {
    if (!retained.has(p)) await deleteFileIfLocal(p);
  }
}

export const VIDEO_KINDS = ["mp4","mov","m4v","webm","mkv","avi","3gp"];
export const isVideoKind = (k: string) => VIDEO_KINDS.includes(k.toLowerCase());
