export const QUICK_CAPTURE_LIMITS = {
  title: 200,
  body: 50_000,
  folder: 100,
} as const;

export interface NewNotePrefill {
  title?: string;
  body?: string;
  folder?: string;
}

function optionalText(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== "string" || value.length > maxLength) return undefined;
  const text = value.trim();
  return text || undefined;
}

/** Validates decoded router params before they are persisted as a new note. */
export function parseNewNotePrefill(params: Record<string, unknown>): NewNotePrefill {
  const prefill: NewNotePrefill = {};
  const title = optionalText(params.title, QUICK_CAPTURE_LIMITS.title);
  const body = optionalText(params.body, QUICK_CAPTURE_LIMITS.body);
  const folder = optionalText(params.folder, QUICK_CAPTURE_LIMITS.folder);
  if (title !== undefined) prefill.title = title;
  if (body !== undefined) prefill.body = body;
  if (folder !== undefined) prefill.folder = folder;
  return prefill;
}
