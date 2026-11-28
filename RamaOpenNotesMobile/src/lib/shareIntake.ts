export const MAX_SHARE_TEXT_LENGTH = 1_000_000;
export const MAX_SHARE_FILES = 20;
export const MAX_SHARE_FILE_BYTES = 64 * 1024 * 1024;
export const MAX_SHARE_FILE_NAME_LENGTH = 160;
export const MAX_SHARE_URI_LENGTH = 4096;

export interface ShareFileInput {
  path?: unknown;
  uri?: unknown;
  filePath?: unknown;
  contentUri?: unknown;
  fileName?: unknown;
  name?: unknown;
  size?: unknown;
  fileSize?: unknown;
}

export interface ShareIntentInput {
  text?: unknown;
  webUrl?: unknown;
  weburls?: unknown;
  files?: unknown;
}

export interface NormalizedShareFile {
  uri: string;
  name: string;
}

export type NormalizedShare =
  | { kind: "text"; title: string; body: string }
  | { kind: "files"; files: NormalizedShareFile[] }
  | { kind: "empty" };

export type ShareIntakeErrorCode =
  | "empty"
  | "text_too_large"
  | "invalid_url"
  | "too_many_files"
  | "file_too_large"
  | "invalid_file"
  | "invalid_file_size";

export class ShareIntakeError extends Error {
  readonly code: ShareIntakeErrorCode;

  constructor(code: ShareIntakeErrorCode, message: string) {
    super(message);
    this.name = "ShareIntakeError";
    this.code = code;
  }
}

function cleanFileName(value: unknown): string {
  if (typeof value !== "string") return "Shared file";
  const base = value.replace(/\\/g, "/").split("/").pop() ?? "";
  const cleaned = base
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/[<>:"|?*]/g, "_")
    .trim();
  if (!cleaned || cleaned === "." || cleaned === "..") return "Shared file";
  return cleaned.slice(0, MAX_SHARE_FILE_NAME_LENGTH);
}

function cleanUri(value: unknown): string {
  if (typeof value !== "string") throw new ShareIntakeError("invalid_file", "This shared file could not be read.");
  const uri = value.trim();
  if (!uri || uri.length > MAX_SHARE_URI_LENGTH || /[\u0000-\u001f\u007f]/.test(uri)) {
    throw new ShareIntakeError("invalid_file", "This shared file could not be read.");
  }
  if (!/^(?:content|file|blob):/i.test(uri) && !uri.startsWith("/")) {
    throw new ShareIntakeError("invalid_file", "This shared file could not be read.");
  }
  return uri;
}

function fileSize(value: unknown): number | null {
  if (value == null || value === "") return null;
  const size = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(size) || size < 0) {
    throw new ShareIntakeError("invalid_file_size", "This shared file has an invalid size.");
  }
  return size;
}

function sharedUrl(intent: ShareIntentInput): string | null {
  if (typeof intent.webUrl === "string" && intent.webUrl.trim()) return intent.webUrl.trim();
  if (!Array.isArray(intent.weburls)) return null;
  const first = intent.weburls[0];
  if (!first || typeof first !== "object" || !("url" in first)) return null;
  const url = (first as { url?: unknown }).url;
  return typeof url === "string" && url.trim() ? url.trim() : null;
}

function textNote(value: string): NormalizedShare {
  if (value.length > MAX_SHARE_TEXT_LENGTH) {
    throw new ShareIntakeError("text_too_large", "Shared text is too large to import.");
  }
  const normalized = value.replace(/\r\n?/g, "\n").trim();
  if (!normalized) return { kind: "empty" };
  const lines = normalized.split("\n");
  return {
    kind: "text",
    title: lines[0].slice(0, 60) || "Shared note",
    body: lines.slice(1).join("\n"),
  };
}

export function normalizeShareIntent(intent: ShareIntentInput): NormalizedShare {
  if (!intent || typeof intent !== "object") return { kind: "empty" };
  if (Array.isArray(intent.files) && intent.files.length) {
    if (intent.files.length > MAX_SHARE_FILES) {
      throw new ShareIntakeError("too_many_files", `Share up to ${MAX_SHARE_FILES} files at a time.`);
    }
    const seen = new Set<string>();
    const files: NormalizedShareFile[] = [];
    for (const value of intent.files) {
      if (!value || typeof value !== "object") {
        throw new ShareIntakeError("invalid_file", "This shared file could not be read.");
      }
      const input = value as ShareFileInput;
      const uri = cleanUri(input.path ?? input.uri ?? input.filePath ?? input.contentUri);
      const size = fileSize(input.size ?? input.fileSize);
      if (size != null && size > MAX_SHARE_FILE_BYTES) {
        throw new ShareIntakeError("file_too_large", "A shared file is larger than 64 MB.");
      }
      const key = `${uri}\u0000${cleanFileName(input.fileName ?? input.name)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      files.push({ uri, name: cleanFileName(input.fileName ?? input.name) });
    }
    return files.length ? { kind: "files", files } : { kind: "empty" };
  }
  if (typeof intent.text === "string" && intent.text.trim()) return textNote(intent.text);
  const url = sharedUrl(intent);
  if (url) {
    if (url.length > 2048) throw new ShareIntakeError("invalid_url", "This shared link is invalid.");
    let parsed: URL;
    try { parsed = new URL(url); } catch { throw new ShareIntakeError("invalid_url", "This shared link is invalid."); }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new ShareIntakeError("invalid_url", "This shared link is invalid.");
    }
    return { kind: "text", title: parsed.hostname || "Shared link", body: parsed.toString() };
  }
  return { kind: "empty" };
}
