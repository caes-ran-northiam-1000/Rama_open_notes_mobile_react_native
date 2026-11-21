import * as FileSystem from "expo-file-system/legacy";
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

export async function saveImageToDisk(base64: string, ext = "jpg"): Promise<string> {
  const dir = `${FileSystem.documentDirectory}images/`;
  await FileSystem.makeDirectoryAsync(dir, { intermediates: true }).catch(() => {});
  const dest = `${dir}${uid()}_${Date.now()}.${ext}`;
  await FileSystem.writeAsStringAsync(dest, base64, { encoding: FileSystem.EncodingType.Base64 });
  return dest;
}

/** Delete a file from disk only if it lives inside the app's documentDirectory. */
export async function deleteFileIfLocal(path?: string | null): Promise<void> {
  if (!path || !path.startsWith(FileSystem.documentDirectory ?? "")) return;
  await FileSystem.deleteAsync(path, { idempotent: true }).catch(() => {});
}

/** Remove every disk artifact referenced by a note (attachments + images). */
export async function deleteNoteArtifacts(note: { images?: string[]; files?: { path: string }[]; filePath?: string }): Promise<void> {
  for (const p of note.images ?? []) await deleteFileIfLocal(p);
  for (const f of note.files ?? []) await deleteFileIfLocal(f.path);
  await deleteFileIfLocal(note.filePath);
}
