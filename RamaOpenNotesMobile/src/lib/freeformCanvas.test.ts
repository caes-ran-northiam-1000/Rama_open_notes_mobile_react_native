import { test } from "node:test";
import assert from "node:assert/strict";
import { canvasDimensions, moveCanvasItem, normalizeCanvasLayout } from "./freeformCanvas.ts";
import { inlineBodySegments } from "./inlineImages.ts";

test("freeform canvas initializes content as movable blocks and preserves saved positions", () => {
  const items = inlineBodySegments("First block\n\nSecond block", [{ imageIndex: 0, offset: 12 }]);
  const initial = normalizeCanvasLayout(items, undefined, 400);
  assert.deepEqual(initial.map(({ key }) => key), ["text-0", "image-0", "text-1"]);
  assert.ok(initial[0].y < initial[1].y && initial[1].y < initial[2].y);

  const moved = moveCanvasItem(initial, "image-0", 620, 180);
  assert.deepEqual(moved.find(({ key }) => key === "image-0"), {
    key: "image-0", x: 620, y: 180, width: 320,
  });
  assert.deepEqual(normalizeCanvasLayout(items, moved, 400), moved);
});

test("freeform canvas dimensions include moved blocks and measured content", () => {
  const layout = [{ key: "text-0", x: 400, y: 900, width: 300 }];
  assert.deepEqual(canvasDimensions(layout, 300, 500, {
    "text-0": { width: 300, height: 440 },
  }), { width: 748, height: 1388 });
});
