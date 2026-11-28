export const MIN_TEXT_SCALE = 0.75;
export const MAX_TEXT_SCALE = 1.5;

export function normalizeTextScale(value: number): number {
  return Number.isFinite(value)
    ? Math.min(MAX_TEXT_SCALE, Math.max(MIN_TEXT_SCALE, value))
    : 1;
}
