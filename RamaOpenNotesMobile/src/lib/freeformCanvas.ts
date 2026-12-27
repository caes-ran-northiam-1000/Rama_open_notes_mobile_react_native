import type { InlineBodySegment } from "./inlineImages";

export interface CanvasPosition {
  key: string;
  x: number;
  y: number;
  width: number;
}

function estimatedHeight(item: InlineBodySegment): number {
  if (item.type === "image") return 280;
  const rows = item.text.split("\n").reduce(
    (total, line) => total + Math.max(1, Math.ceil(line.length / 42)),
    0,
  );
  return Math.max(72, rows * 26);
}

export function normalizeCanvasLayout(
  items: InlineBodySegment[],
  saved: CanvasPosition[] | undefined,
  viewportWidth: number,
): CanvasPosition[] {
  const byKey = new Map((saved ?? []).map((position) => [position.key, position]));
  const positions: CanvasPosition[] = [];
  let nextY = 24;

  for (const item of items) {
    const existing = byKey.get(item.key);
    const position = existing ?? {
      key: item.key,
      x: 24,
      y: nextY,
      width: item.type === "image" ? Math.min(320, viewportWidth - 48) : Math.min(420, viewportWidth - 48),
    };
    positions.push(position);
    nextY = Math.max(nextY, position.y + estimatedHeight(item) + 32);
  }

  return positions;
}

export function moveCanvasItem(
  layout: CanvasPosition[],
  key: string,
  x: number,
  y: number,
): CanvasPosition[] {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return layout;
  const next = layout.map((item) => item.key === key
    ? { ...item, x: Math.max(0, Math.round(x)), y: Math.max(0, Math.round(y)) }
    : item);
  return next;
}

export function canvasDimensions(
  layout: CanvasPosition[],
  viewportWidth: number,
  viewportHeight: number,
  measurements: Record<string, { width: number; height: number }> = {},
): { width: number; height: number } {
  return layout.reduce((bounds, item) => {
    const measured = measurements[item.key];
    return {
      width: Math.max(bounds.width, item.x + (measured?.width ?? item.width) + 48),
      height: Math.max(bounds.height, item.y + (measured?.height ?? 280) + 48),
    };
  }, { width: viewportWidth * 2, height: viewportHeight * 2 });
}
