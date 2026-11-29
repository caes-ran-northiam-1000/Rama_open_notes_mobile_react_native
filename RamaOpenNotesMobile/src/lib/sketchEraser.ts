export interface SketchStrokeLike {
  color: string;
  width: number;
  points: string;
  type?: "pen" | "eraser";
}

const HISTORY_LIMIT = 50;
export { HISTORY_LIMIT };

/** Parse "M x y L x y ..." into coordinate pairs. */
export function pathPoints(d: string): { x: number; y: number }[] {
  const pts: { x: number; y: number }[] = [];
  const re = /(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(d)) !== null) pts.push({ x: parseFloat(m[1]), y: parseFloat(m[2]) });
  return pts;
}

/**
 * Remove every stroke touched by an eraser path. A stroke is erased when any
 * of its sample points falls within `radius` of any eraser sample point.
 */
export function eraseStrokes<S extends SketchStrokeLike>(strokes: S[], eraserPath: string, radius = 14): S[] {
  const eraserPts = pathPoints(eraserPath);
  if (!eraserPts.length) return strokes;
  const step = Math.max(1, Math.floor(eraserPts.length / 200));
  const samples = eraserPts.filter((_, i) => i % step === 0);
  const r2 = radius * radius;
  return strokes.filter((stroke) => {
    if (stroke.type === "eraser") return false;
    for (const p of pathPoints(stroke.points)) {
      for (const e of samples) {
        const dx = p.x - e.x, dy = p.y - e.y;
        if (dx * dx + dy * dy <= r2) return false;
      }
    }
    return true;
  });
}
