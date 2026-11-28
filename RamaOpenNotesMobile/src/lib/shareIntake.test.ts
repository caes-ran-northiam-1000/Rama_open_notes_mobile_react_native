import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_SHARE_FILES,
  MAX_SHARE_FILE_BYTES,
  MAX_SHARE_TEXT_LENGTH,
  ShareIntakeError,
  normalizeShareIntent,
} from "./shareIntake.ts";

test("shared text uses the first line as a bounded title", () => {
  const result = normalizeShareIntent({ text: "  Title\r\nBody line 1\rBody line 2  " });
  assert.deepEqual(result, { kind: "text", title: "Title", body: "Body line 1\nBody line 2" });
});

test("blank shared content is empty", () => {
  assert.deepEqual(normalizeShareIntent({ text: " \n\t " }), { kind: "empty" });
  assert.deepEqual(normalizeShareIntent({}), { kind: "empty" });
});

test("oversized shared text is rejected rather than truncated", () => {
  assert.throws(
    () => normalizeShareIntent({ text: "x".repeat(MAX_SHARE_TEXT_LENGTH + 1) }),
    (error: unknown) => error instanceof ShareIntakeError && error.code === "text_too_large",
  );
});

test("web URLs become notes and unsafe protocols are rejected", () => {
  assert.deepEqual(normalizeShareIntent({ webUrl: "https://example.com/path?q=1" }), {
    kind: "text",
    title: "example.com",
    body: "https://example.com/path?q=1",
  });
  assert.deepEqual(normalizeShareIntent({ weburls: [{ url: "http://example.com", meta: "{}" }] }), {
    kind: "text",
    title: "example.com",
    body: "http://example.com/",
  });
  for (const webUrl of ["javascript:alert(1)", "file:///etc/passwd", "not a url"]) {
    assert.throws(
      () => normalizeShareIntent({ webUrl }),
      (error: unknown) => error instanceof ShareIntakeError && error.code === "invalid_url",
    );
  }
});

test("shared files are normalized, sanitized, deduplicated, and bounded", () => {
  const result = normalizeShareIntent({
    files: [
      { contentUri: "content://provider/document/1", fileName: "../report.txt", fileSize: "12" },
      { path: "content://provider/document/1", name: "../report.txt", size: 12 },
      { filePath: "/tmp/photo.jpg", name: "photo.jpg" },
    ],
  });
  assert.deepEqual(result, {
    kind: "files",
    files: [
      { uri: "content://provider/document/1", name: "report.txt" },
      { uri: "/tmp/photo.jpg", name: "photo.jpg" },
    ],
  });
});

test("file count, size, URI, and size metadata are validated", () => {
  const file = { path: "content://provider/document/1", fileName: "a.txt", size: 1 };
  assert.throws(
    () => normalizeShareIntent({ files: Array.from({ length: MAX_SHARE_FILES + 1 }, (_, i) => ({ ...file, path: `content://p/${i}` })) }),
    (error: unknown) => error instanceof ShareIntakeError && error.code === "too_many_files",
  );
  assert.throws(
    () => normalizeShareIntent({ files: [{ ...file, size: MAX_SHARE_FILE_BYTES + 1 }] }),
    (error: unknown) => error instanceof ShareIntakeError && error.code === "file_too_large",
  );
  assert.throws(
    () => normalizeShareIntent({ files: [{ ...file, path: "https://example.com/a.txt" }] }),
    (error: unknown) => error instanceof ShareIntakeError && error.code === "invalid_file",
  );
  assert.throws(
    () => normalizeShareIntent({ files: [{ ...file, size: "NaN" }] }),
    (error: unknown) => error instanceof ShareIntakeError && error.code === "invalid_file_size",
  );
});
