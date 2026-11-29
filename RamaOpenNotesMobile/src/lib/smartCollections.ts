import type { Note } from "./types";

/**
 * Smart collection rule types.
 */
export type CollectionRuleType =
  | "tag"
  | "folder"
  | "date"
  | "wordCount"
  | "hasImages"
  | "hasFiles"
  | "pinned"
  | "locked"
  | "color";

export interface CollectionRule {
  type: CollectionRuleType;
  operator: "equals" | "notEquals" | "contains" | "notContains" | "greaterThan" | "lessThan" | "before" | "after";
  value: string | number | boolean;
}

export interface SmartCollection {
  id: string;
  name: string;
  icon: string;
  rules: CollectionRule[];
  color?: string;
}

/**
 * Check if a note matches a smart collection rule.
 */
function matchesRule(note: Note, rule: CollectionRule): boolean {
  if (!note) return false;
  switch (rule.type) {
    case "tag":
      const tagMatch = rule.operator === "contains"
        ? note.tags.some((t) => t.toLowerCase().includes(String(rule.value).toLowerCase()))
        : note.tags.some((t) => t.toLowerCase() === String(rule.value).toLowerCase());
      return rule.operator === "notContains" ? !tagMatch : tagMatch;

    case "folder":
      const folderMatch = rule.operator === "equals"
        ? note.folder === rule.value
        : note.folder.includes(String(rule.value));
      return rule.operator === "notEquals" ? !folderMatch : folderMatch;

    case "date":
      const noteDate = new Date(note.updatedAt);
      const compareDate = new Date(rule.value as string);
      if (rule.operator === "before") return noteDate < compareDate;
      if (rule.operator === "after") return noteDate > compareDate;
      return false;

    case "wordCount":
      const wordCount = note.body.split(/\s+/).length;
      const count = Number(rule.value);
      if (rule.operator === "greaterThan") return wordCount > count;
      if (rule.operator === "lessThan") return wordCount < count;
      return wordCount === count;

    case "hasImages":
      const hasImages = note.images.length > 0;
      return rule.operator === "equals" ? hasImages === rule.value : hasImages !== rule.value;

    case "hasFiles":
      const hasFiles = note.files.length > 0;
      return rule.operator === "equals" ? hasFiles === rule.value : hasFiles !== rule.value;

    case "pinned":
      return note.pinned === (rule.value as boolean);

    case "locked":
      return note.locked === (rule.value as boolean);

    case "color":
      return note.color === rule.value;

    default:
      return false;
  }
}

/**
 * Check if a note matches all rules in a smart collection.
 */
export function matchesCollection(note: Note, collection: SmartCollection): boolean {
  return collection.rules.every((rule) => matchesRule(note, rule));
}

/**
 * Get all notes that match a smart collection.
 */
export function getNotesForCollection(notes: Note[], collection: SmartCollection): Note[] {
  return notes.filter((note) => matchesCollection(note, collection));
}

/**
 * Built-in smart collections.
 */
export const BUILTIN_COLLECTIONS: SmartCollection[] = [
  {
    id: "pinned",
    name: "Pinned",
    icon: "pin",
    rules: [{ type: "pinned", operator: "equals", value: true }],
  },
  {
    id: "with-images",
    name: "With Images",
    icon: "image",
    rules: [{ type: "hasImages", operator: "equals", value: true }],
  },
  {
    id: "with-files",
    name: "With Files",
    icon: "attach",
    rules: [{ type: "hasFiles", operator: "equals", value: true }],
  },
  {
    id: "locked",
    name: "Locked",
    icon: "lock-closed",
    rules: [{ type: "locked", operator: "equals", value: true }],
  },
  {
    id: "recent-7d",
    name: "Last 7 Days",
    icon: "time",
    rules: [
      {
        type: "date",
        operator: "after",
        value: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString(),
      },
    ],
  },
  {
    id: "long-notes",
    name: "Long Notes",
    icon: "document-text",
    rules: [{ type: "wordCount", operator: "greaterThan", value: 500 }],
  },
];

/**
 * Create a custom smart collection.
 */
export function createSmartCollection(
  name: string,
  icon: string,
  rules: CollectionRule[],
  color?: string
): SmartCollection {
  return {
    id: `collection_${Date.now()}`,
    name,
    icon,
    rules,
    color,
  };
}
