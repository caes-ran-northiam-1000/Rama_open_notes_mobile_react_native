import { test } from "node:test";
import assert from "node:assert/strict";
import {
  inlineBodySegments,
  insertInlineImages,
  moveInlineImage,
  normalizeInlineImagePositions,
  projectMarkdownText,
  projectionOffsetFromSource,
  replaceInlineText,
  sourceOffsetFromProjection,
} from "./inlineImages.ts";

test("legacy images remain after note text and explicit positions are validated", () => {
  assert.deepEqual(normalizeInlineImagePositions("hello", 2), [
    { imageIndex: 0, offset: 5 },
    { imageIndex: 1, offset: 5 },
  ]);
  assert.deepEqual(normalizeInlineImagePositions("hello", 2, [
    { imageIndex: 1, offset: 2 },
    { imageIndex: 1, offset: 3 },
    { imageIndex: 0, offset: 1 },
    { imageIndex: 0, offset: 2 },
    { imageIndex: 2, offset: 1 },
    { imageIndex: 0, offset: 6 },
  ]), [
    { imageIndex: 0, offset: 1 },
    { imageIndex: 1, offset: 2 },
  ]);
});

test("segments place images between editable text ranges", () => {
  assert.deepEqual(inlineBodySegments("before after", [{ imageIndex: 0, offset: 6 }]), [
    { type: "text", key: "text-0", start: 0, end: 6, text: "before" },
    { type: "image", key: "image-0", imageIndex: 0, offset: 6 },
    { type: "text", key: "text-1", start: 6, end: 12, text: " after" },
  ]);
});

test("markdown editing projection hides formatting markers and maps cursor offsets", () => {
  const projection = projectMarkdownText("## Hello **bold** *em* ++under++ [site](url)\n> quote");
  assert.equal(projection.text, "Hello bold em under site\nquote");
  assert.equal(projection.sourceOffsets.length, projection.text.length + 1);
  assert.equal(sourceOffsetFromProjection(projection, 6), 11);
  assert.equal(projectionOffsetFromSource(projection, 11), 6);
});

test("text replacement shifts images and moves images covered by deleted text", () => {
  assert.deepEqual(replaceInlineText("abcdef", [
    { imageIndex: 0, offset: 1 },
    { imageIndex: 1, offset: 3 },
    { imageIndex: 2, offset: 5 },
  ], 2, 4, "XYZ"), {
    body: "abXYZef",
    positions: [
      { imageIndex: 0, offset: 1 },
      { imageIndex: 1, offset: 5 },
      { imageIndex: 2, offset: 6 },
    ],
  });
});

test("typing after an image keeps the image before the newly inserted text", () => {
  assert.deepEqual(replaceInlineText("after", [{ imageIndex: 0, offset: 0 }], 0, 0, "A", true), {
    body: "Aafter",
    positions: [{ imageIndex: 0, offset: 0 }],
  });
  assert.deepEqual(replaceInlineText("before", [{ imageIndex: 0, offset: 6 }], 6, 6, "A"), {
    body: "beforeA",
    positions: [{ imageIndex: 0, offset: 7 }],
  });
});

test("insertion and movement place photos at the requested text offset", () => {
  const inserted = insertInlineImages("text", [{ imageIndex: 0, offset: 4 }], [1, 2], 2);
  assert.deepEqual(inserted, [
    { imageIndex: 1, offset: 2 },
    { imageIndex: 2, offset: 2 },
    { imageIndex: 0, offset: 4 },
  ]);
  assert.deepEqual(moveInlineImage(inserted, 0, 1), [
    { imageIndex: 0, offset: 1 },
    { imageIndex: 1, offset: 2 },
    { imageIndex: 2, offset: 2 },
  ]);
});
