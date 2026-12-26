import { test } from "node:test";
import assert from "node:assert/strict";
import { pillScrollbarGeometry } from "./scrollbarGeometry.ts";

test("pill scrollbar scales with the visible fraction of scrollable content", () => {
  assert.deepEqual(pillScrollbarGeometry(100, 200), {
    thumbLength: 50,
    travel: 50,
    maxOffset: 100,
  });
});

test("pill scrollbar enforces a minimum thumb size and caps it to the viewport", () => {
  assert.deepEqual(pillScrollbarGeometry(100, 1000), {
    thumbLength: 24,
    travel: 76,
    maxOffset: 900,
  });
  assert.deepEqual(pillScrollbarGeometry(12, 100), {
    thumbLength: 12,
    travel: 0,
    maxOffset: 88,
  });
});

test("no pill scrollbar is drawn for invalid or non-overflowing dimensions", () => {
  assert.equal(pillScrollbarGeometry(100, 100), null);
  assert.equal(pillScrollbarGeometry(0, 100), null);
  assert.equal(pillScrollbarGeometry(100, Number.NaN), null);
  assert.equal(pillScrollbarGeometry(100, 200, -1), null);
});
