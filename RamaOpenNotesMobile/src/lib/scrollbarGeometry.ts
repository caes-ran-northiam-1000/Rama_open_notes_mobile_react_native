export interface PillScrollbarGeometry {
  thumbLength: number;
  travel: number;
  maxOffset: number;
}

export function pillScrollbarGeometry(
  viewportLength: number,
  contentLength: number,
  minimumThumbLength = 24,
): PillScrollbarGeometry | null {
  if (
    !Number.isFinite(viewportLength) ||
    !Number.isFinite(contentLength) ||
    !Number.isFinite(minimumThumbLength) ||
    viewportLength <= 0 ||
    contentLength <= viewportLength ||
    minimumThumbLength < 0
  ) return null;

  const thumbLength = Math.min(
    viewportLength,
    Math.max(minimumThumbLength, (viewportLength * viewportLength) / contentLength),
  );
  return {
    thumbLength,
    travel: viewportLength - thumbLength,
    maxOffset: contentLength - viewportLength,
  };
}
