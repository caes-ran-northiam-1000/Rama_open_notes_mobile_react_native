import type { Note, NoteFile } from "./types.ts";

export type NoteMediaKind = "image" | "audio" | "video" | "file" | "attachment";

const AUDIO_EXTENSIONS = new Set(["aac", "aif", "aiff", "amr", "flac", "m4a", "mp3", "ogg", "opus", "wav", "wma"]);
const VIDEO_EXTENSIONS = new Set(["3gp", "avi", "m4v", "mkv", "mov", "mp4", "mpeg", "mpg", "webm", "wmv"]);
const IMAGE_EXTENSIONS = new Set(["avif", "bmp", "gif", "heic", "heif", "jpeg", "jpg", "png", "webp"]);

function extensionOf(value: string | undefined): string {
  if (!value) return "";
  const clean = value.split(/[?#]/u, 1)[0].replace(/\\/g, "/");
  const name = clean.slice(clean.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLocaleLowerCase() : "";
}

function matchesFile(file: Pick<NoteFile, "mime" | "name">, kind: Exclude<NoteMediaKind, "attachment">): boolean {
  const mime = file.mime.toLocaleLowerCase().split(";", 1)[0].trim();
  const extension = extensionOf(file.name);
  if (kind === "image") return mime.startsWith("image/") || IMAGE_EXTENSIONS.has(extension);
  if (kind === "audio") return mime.startsWith("audio/") || AUDIO_EXTENSIONS.has(extension);
  if (kind === "video") return mime.startsWith("video/") || VIDEO_EXTENSIONS.has(extension);
  return true;
}

/** Classify embedded assets, document attachments, and the note's primary file. */
export function noteHasMedia(note: Note, kind: NoteMediaKind): boolean {
  if (kind === "attachment") {
    return note.images.length > 0 || note.files.length > 0 || !!note.fileName || !!note.filePath;
  }
  if (kind === "file") return note.files.length > 0 || !!note.fileName || !!note.filePath;
  if (kind === "image" && note.images.length > 0) return true;
  if (note.files.some((file) => matchesFile(file, kind))) return true;

  const extension = (note.fileKind ?? "").replace(/^\./u, "").toLocaleLowerCase();
  const primaryName = note.fileName ?? (extension ? \`primary.\${extension}\` : note.filePath ?? "");
  const primaryMime = (note.fileKind ?? "").includes("/") ? note.fileKind! : "";
  return matchesFile({ id: "primary", name: primaryName, path: note.filePath ?? "", mime: primaryMime, size: 0 }, kind);
}
