import { test } from "node:test";
import assert from "node:assert/strict";
import { parseNewNotePrefill, QUICK_CAPTURE_LIMITS } from "./quickCapture.ts";

test("new-note prefill trims values and preserves internal body whitespace", () => {
  assert.deepEqual(
    parseNewNotePrefill({
      title: "  Meeting notes  ",
      body: "\n  First line\n\n  Second line\tcontinued  \n",
      folder: "  Work  ",
      ignored: "not a prefill field",
    }),
    {
      title: "Meeting notes",
      body: "First line\n\n  Second line\tcontinued",
      folder: "Work",
    },
  );
});

test("new-note prefill omits missing, blank, and whitespace-only values", () => {
  assert.deepEqual(parseNewNotePrefill({}), {});
  assert.deepEqual(
    parseNewNotePrefill({ title: " \n\t ", body: "", folder: "   " }),
    {},
  );
});

test("new-note prefill preserves widget text after URI decoding", () => {
  const body = "Widget capture & notes #1 + 100%\nSecond line – done";
  const encoded = encodeURIComponent(body);
  assert.equal(encoded.includes("&"), false);
  assert.deepEqual(parseNewNotePrefill({ body: decodeURIComponent(encoded) }), { body });
});

test("new-note prefill rejects repeated and non-string query values", () => {
  assert.deepEqual(
    parseNewNotePrefill({
      title: ["First", "Second"],
      body: 42,
      folder: null,
    }),
    {},
  );
});

test("new-note prefill accepts values at each strict length limit", () => {
  assert.deepEqual(
    parseNewNotePrefill({
      title: "t".repeat(QUICK_CAPTURE_LIMITS.title),
      body: "b".repeat(QUICK_CAPTURE_LIMITS.body),
      folder: "f".repeat(QUICK_CAPTURE_LIMITS.folder),
    }),
    {
      title: "t".repeat(QUICK_CAPTURE_LIMITS.title),
      body: "b".repeat(QUICK_CAPTURE_LIMITS.body),
      folder: "f".repeat(QUICK_CAPTURE_LIMITS.folder),
    },
  );
});

test("new-note prefill rejects oversized values without truncating them", () => {
  assert.deepEqual(
    parseNewNotePrefill({
      title: "t".repeat(QUICK_CAPTURE_LIMITS.title + 1),
      body: "b".repeat(QUICK_CAPTURE_LIMITS.body + 1),
      folder: "f".repeat(QUICK_CAPTURE_LIMITS.folder + 1),
    }),
    {},
  );

  assert.deepEqual(
    parseNewNotePrefill({ title: ` ${"t".repeat(QUICK_CAPTURE_LIMITS.title)} ` }),
    {},
  );
});
