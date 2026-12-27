import { test } from "node:test";
import assert from "node:assert/strict";
import { noteHasMedia } from "./noteMedia.ts";
import type { Note } from "./types.ts";

const note: Note = {
  id: "n", title: "Assets", body: "", folder: "", tags: [], color: "", images: [], files: [],
  remindAt: null, locked: false, pinHash: "", pinned: false, createdAt: 1, updatedAt: 1,
  deletedAt: null, archivedAt: null,
};

test("media search classifies image, audio, and video attachments by MIME and extension", () => {
  const withFiles = {
    ...note,
    files: [
      { id: "a", name: "voice.M4A", path: "file:///voice.M4A", mime: "application/octet-stream", size: 10 },
      { id: "v", name: "clip.mp4", path: "file:///clip.mp4", mime: "application/octet-stream", size: 20 },
      { id: "i", name: "scan", path: "file:///scan", mime: "image/png", size: 30 },
    ],
  };
  assert.equal(noteHasMedia(withFiles, "audio"), true);
  assert.equal(noteHasMedia(withFiles, "video"), true);
  assert.equal(noteHasMedia(withFiles, "image"), true);
  assert.equal(noteHasMedia(withFiles, "file"), true);
  assert.equal(noteHasMedia(withFiles, "attachment"), true);
});

test("media search includes embedded images and the note primary file", () => {
  assert.equal(noteHasMedia({ ...note, images: ["file:///image.jpg"] }, "image"), true);
  assert.equal(noteHasMedia({ ...note, fileName: "lecture.webm", fileKind: "webm" }, "video"), true);
  assert.equal(noteHasMedia({ ...note, fileName: "lecture.webm" }, "attachment"), true);
  assert.equal(noteHasMedia(note, "audio"), false);
});

test("primary file-kind metadata is considered when the name has no extension", () => {
  assert.equal(noteHasMedia({ ...note, fileName: "Voice memo", fileKind: "m4a" }, "audio"), true);
  assert.equal(noteHasMedia({ ...note, fileName: "Screen capture", fileKind: "video/mp4" }, "video"), true);
});
