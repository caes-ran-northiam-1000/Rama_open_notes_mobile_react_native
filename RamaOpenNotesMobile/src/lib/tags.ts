export function canonicalizeTag(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, "-");
}

export function normalizeTags(values: readonly string[]): string[] {
  return [...new Set(values.map(canonicalizeTag).filter(Boolean))].slice(0, 10);
}


export function renameTagTree(values: readonly string[], oldTag: string, newTag: string): string[] {
  const source = canonicalizeTag(oldTag);
  const target = canonicalizeTag(newTag);
  if (!source || !target || source === target) return normalizeTags(values);
  return normalizeTags(values.map((tag) =>
    tag === source ? target : tag.startsWith(source + "/") ? target + tag.slice(source.length) : tag
  ));
}

export function removeTagTree(values: readonly string[], tag: string): string[] {
  const target = canonicalizeTag(tag);
  if (!target) return normalizeTags(values);
  return normalizeTags(values.filter((value) => {
    const clean = canonicalizeTag(value);
    return clean !== target && !clean.startsWith(target + "/");
  }));
}
