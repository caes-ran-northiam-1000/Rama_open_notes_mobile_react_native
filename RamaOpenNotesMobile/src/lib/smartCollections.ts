import type { Note } from "./types.ts";
import { uid } from "./id.ts";

export type CollectionRuleType = "tag" | "folder" | "date" | "wordCount" | "hasImages" | "hasFiles" | "pinned" | "locked" | "color";
export type CollectionRuleOperator = "equals" | "notEquals" | "contains" | "notContains" | "greaterThan" | "lessThan" | "before" | "after";
export interface CollectionRule { type: CollectionRuleType; operator: CollectionRuleOperator; value: string | number | boolean }
export interface SmartCollection { id: string; name: string; icon: string; rules: CollectionRule[]; color?: string }

const TYPES = new Set<CollectionRuleType>(["tag","folder","date","wordCount","hasImages","hasFiles","pinned","locked","color"]);
const OPS = new Set<CollectionRuleOperator>(["equals","notEquals","contains","notContains","greaterThan","lessThan","before","after"]);
const LIMIT = 50;
const RULE_LIMIT = 8;

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function allowedOperator(type: CollectionRuleType, op: CollectionRuleOperator): boolean {
  if (type === "date") return op === "before" || op === "after";
  if (type === "wordCount") return ["equals","notEquals","greaterThan","lessThan"].includes(op);
  if (type === "tag" || type === "folder") return ["equals","notEquals","contains","notContains"].includes(op);
  return op === "equals" || op === "notEquals";
}
function normalizeRule(raw: unknown): CollectionRule | null {
  if (!record(raw) || !TYPES.has(raw.type as CollectionRuleType) || !OPS.has(raw.operator as CollectionRuleOperator)) return null;
  const type = raw.type as CollectionRuleType, operator = raw.operator as CollectionRuleOperator, value = raw.value;
  if (!allowedOperator(type, operator)) return null;
  if (type === "wordCount") {
    const n = typeof value === "number" ? value : Number(value);
    return Number.isFinite(n) && n >= 0 && n <= 1_000_000 ? { type, operator, value: Math.floor(n) } : null;
  }
  if (type === "hasImages" || type === "hasFiles" || type === "pinned" || type === "locked") {
    return typeof value === "boolean" ? { type, operator, value } : null;
  }
  if (type === "date") {
    if (value === "__last_7_days__" && operator === "after") return { type, operator, value };
    const timestamp = typeof value === "number" ? value : typeof value === "string" ? Date.parse(value) : NaN;
    return Number.isFinite(timestamp) ? { type, operator, value: timestamp } : null;
  }
  return typeof value === "string" && value.trim().length > 0 && value.length <= 160
    ? { type, operator, value: value.trim() } : null;
}

export function normalizeSmartCollection(raw: unknown): SmartCollection | null {
  if (!record(raw) || typeof raw.id !== "string" || !raw.id.trim() || raw.id.length > 128 ||
      typeof raw.name !== "string" || !raw.name.trim() || raw.name.trim().length > 60 ||
      !Array.isArray(raw.rules)) return null;
  const rules = raw.rules.slice(0, RULE_LIMIT).map(normalizeRule);
  if (!rules.length || rules.some((rule) => rule === null)) return null;
  return {
    id: raw.id, name: raw.name.trim(),
    icon: typeof raw.icon === "string" && raw.icon.length <= 40 ? raw.icon : "albums-outline",
    rules: rules as CollectionRule[],
    ...(typeof raw.color === "string" && raw.color.length <= 32 ? { color: raw.color } : {}),
  };
}

export function normalizeSmartCollections(raw: unknown): SmartCollection[] {
  if (!Array.isArray(raw)) return [];
  const result: SmartCollection[] = [], ids = new Set<string>();
  for (const item of raw.slice(0, LIMIT * 2)) {
    const normalized = normalizeSmartCollection(item);
    if (!normalized || ids.has(normalized.id)) continue;
    ids.add(normalized.id); result.push(normalized);
    if (result.length === LIMIT) break;
  }
  return result;
}

const words = (body: string) => body.trim() ? body.trim().split(/\s+/u).length : 0;
function textMatch(actual: string, op: CollectionRuleOperator, expected: string): boolean {
  const a = actual.toLocaleLowerCase(), b = expected.toLocaleLowerCase();
  if (op === "equals") return a === b;
  if (op === "notEquals") return a !== b;
  if (op === "contains") return a.includes(b);
  if (op === "notContains") return !a.includes(b);
  return false;
}

export function matchesCollectionRule(note: Note, rule: CollectionRule, now = Date.now()): boolean {
  switch (rule.type) {
    case "tag": {
      const tags = note.tags.map((tag) => tag.toLocaleLowerCase()), expected = String(rule.value).toLocaleLowerCase();
      if (rule.operator === "contains") return tags.some((tag) => tag.includes(expected));
      if (rule.operator === "notContains") return tags.every((tag) => !tag.includes(expected));
      if (rule.operator === "notEquals") return tags.every((tag) => tag !== expected);
      return rule.operator === "equals" && tags.some((tag) => tag === expected);
    }
    case "folder": return textMatch(note.folder, rule.operator, String(rule.value));
    case "date": {
      const threshold = rule.value === "__last_7_days__" ? now - 7 * 86_400_000 : Number(rule.value);
      return Number.isFinite(threshold) && (rule.operator === "before" ? note.updatedAt < threshold : note.updatedAt > threshold);
    }
    case "wordCount": {
      const actual = words(note.body), expected = Number(rule.value);
      if (rule.operator === "greaterThan") return actual > expected;
      if (rule.operator === "lessThan") return actual < expected;
      if (rule.operator === "notEquals") return actual !== expected;
      return actual === expected;
    }
    case "hasImages": {
      const actual = note.images.length > 0;
      return rule.operator === "notEquals" ? actual !== rule.value : actual === rule.value;
    }
    case "hasFiles": {
      const actual = note.files.length > 0 || !!note.fileName;
      return rule.operator === "notEquals" ? actual !== rule.value : actual === rule.value;
    }
    case "pinned": return rule.operator === "notEquals" ? note.pinned !== rule.value : note.pinned === rule.value;
    case "locked": return rule.operator === "notEquals" ? note.locked !== rule.value : note.locked === rule.value;
    case "color": return textMatch(note.color, rule.operator, String(rule.value));
    default: return false;
  }
}
export function matchesCollection(note: Note, collection: SmartCollection, now = Date.now()): boolean {
  return collection.rules.length > 0 && collection.rules.every((rule) => matchesCollectionRule(note, rule, now));
}
export function getNotesForCollection(notes: readonly Note[], collection: SmartCollection, now = Date.now()): Note[] {
  return notes.filter((note) => note.deletedAt == null && note.archivedAt == null &&
    note.incognito !== true && matchesCollection(note, collection, now));
}
export const BUILTIN_COLLECTIONS: SmartCollection[] = [
  { id: "pinned", name: "Pinned", icon: "pin", rules: [{ type: "pinned", operator: "equals", value: true }] },
  { id: "with-images", name: "With Images", icon: "image", rules: [{ type: "hasImages", operator: "equals", value: true }] },
  { id: "with-files", name: "With Files", icon: "attach", rules: [{ type: "hasFiles", operator: "equals", value: true }] },
  { id: "locked", name: "Locked", icon: "lock-closed", rules: [{ type: "locked", operator: "equals", value: true }] },
  { id: "recent-7d", name: "Last 7 Days", icon: "time", rules: [{ type: "date", operator: "after", value: "__last_7_days__" }] },
  { id: "long-notes", name: "Long Notes", icon: "document-text", rules: [{ type: "wordCount", operator: "greaterThan", value: 500 }] },
];
export function createSmartCollection(name: string, icon: string, rules: CollectionRule[], color?: string): SmartCollection {
  const collection = normalizeSmartCollection({ id: "collection_" + uid(), name, icon, rules, color });
  if (!collection) throw new TypeError("A smart collection needs a valid name and at least one valid rule");
  return collection;
}
