export function canonicalizeTag(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, "-");
}

export function normalizeTags(values: readonly string[]): string[] {
  return [...new Set(values.map(canonicalizeTag).filter(Boolean))].slice(0, 10);
}
