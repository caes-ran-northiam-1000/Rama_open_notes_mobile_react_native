import { DEFAULT_COLLECTION_NAME } from "./types.ts";
import type { NoteWidgetTask } from "./types.ts";
import { uid } from "./id.ts";

const SWIFT_REFERENCE_UNIX_SECONDS = 978_307_200;
const UUID_PATTERN = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const MAX_FOLDERS = 2_000;
const MAX_TASKS = 20_000;
const MAX_SUBTASKS = 2_000;

export interface TaskBackupFolder {
  id: string;
  name: string;
}

export interface TaskBackupSubtask {
  id: string;
  title: string;
  isDone: boolean;
}

export interface TaskBackupItem {
  id: string;
  title: string;
  folderID: string;
  isDone: boolean;
  createdAt: number;
  completedAt: number | null;
  notes: string;
  subtasks: TaskBackupSubtask[];
}

export interface TaskBackup {
  folders: TaskBackupFolder[];
  tasks: TaskBackupItem[];
  selectedFolderID: string | null;
}

export interface BuiltTaskBackup {
  backup: TaskBackup;
  skippedEmptyTasks: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function invalid(message: string): never {
  throw new Error(`Invalid task backup: ${message}`);
}

function uuid(value: unknown, label: string): string {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) invalid(`${label} must be a UUID`);
  return value;
}

function nonEmptyString(value: unknown, label: string, maxLength = 100_000): string {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) {
    invalid(`${label} must be a non-empty string of at most ${maxLength} characters`);
  }
  return value;
}

function plainString(value: unknown, label: string, maxLength = 100_000): string {
  if (typeof value !== "string" || value.length > maxLength) invalid(`${label} must be a string of at most ${maxLength} characters`);
  return value;
}

function swiftSeconds(timestampMs: number): number {
  return timestampMs / 1000 - SWIFT_REFERENCE_UNIX_SECONDS;
}

function parseDate(value: unknown, label: string): number {
  let unixMs: number;
  if (typeof value === "number" && Number.isFinite(value)) {
    unixMs = (value + SWIFT_REFERENCE_UNIX_SECONDS) * 1000;
  } else if (typeof value === "string") {
    unixMs = Date.parse(value);
  } else {
    invalid(`${label} must be a Swift date number or ISO 8601 string`);
  }
  if (!Number.isFinite(unixMs) || Math.abs(unixMs) > 8.64e15) invalid(`${label} is out of range`);
  return unixMs;
}

function getUniqueId(createId: () => string, used: Set<string>): string {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const candidate = createId();
    if (UUID_PATTERN.test(candidate) && !used.has(candidate.toLowerCase())) {
      used.add(candidate.toLowerCase());
      return candidate;
    }
  }
  throw new Error("Could not generate a unique task backup identifier.");
}

export function buildTaskBackup(
  tasks: readonly NoteWidgetTask[],
  currentFolderName: string,
  fallbackTimestamp: number,
  createId: () => string = uid,
): BuiltTaskBackup {
  const fallbackMs = Number.isFinite(fallbackTimestamp) ? fallbackTimestamp : Date.now();
  const defaultFolder = currentFolderName.trim() || DEFAULT_COLLECTION_NAME;
  const folderNames: string[] = [];
  for (const name of [defaultFolder, ...tasks.map((task) => task.sharedFolderName?.trim()).filter((value): value is string => !!value)]) {
    if (!folderNames.some((existing) => existing.toLocaleLowerCase() === name.toLocaleLowerCase())) folderNames.push(name);
  }
  const usedIds = new Set<string>();
  const folders = folderNames.map((name) => ({
    id: getUniqueId(createId, usedIds),
    name,
  }));
  const folderIds = new Map(folders.map((folder) => [folder.name.toLocaleLowerCase(), folder.id]));
  let skippedEmptyTasks = 0;
  const outputTasks: TaskBackupItem[] = [];

  for (const task of tasks) {
    const title = task.text.trim();
    if (!title) {
      skippedEmptyTasks += 1;
      continue;
    }
    const folderName = task.sharedFolderName?.trim() || defaultFolder;
    const createdMs = Number.isFinite(task.createdAt) ? task.createdAt! : fallbackMs;
    const completedMs = task.done
      ? Number.isFinite(task.completedAt) ? task.completedAt! : createdMs
      : null;
    outputTasks.push({
      id: UUID_PATTERN.test(task.id) && !usedIds.has(task.id.toLowerCase())
        ? (usedIds.add(task.id.toLowerCase()), task.id)
        : getUniqueId(createId, usedIds),
      title,
      folderID: folderIds.get(folderName.toLocaleLowerCase())!,
      isDone: task.done,
      createdAt: swiftSeconds(createdMs),
      completedAt: completedMs === null ? null : swiftSeconds(completedMs),
      notes: task.notes ?? "",
      subtasks: (task.subtasks ?? [])
        .filter((subtask) => subtask.text.trim())
        .map((subtask) => ({
          id: UUID_PATTERN.test(subtask.id) && !usedIds.has(subtask.id.toLowerCase())
            ? (usedIds.add(subtask.id.toLowerCase()), subtask.id)
            : getUniqueId(createId, usedIds),
          title: subtask.text,
          isDone: subtask.done,
        })),
    });
  }

  return {
    backup: {
      folders,
      tasks: outputTasks,
      selectedFolderID: folderIds.get(defaultFolder.toLocaleLowerCase()) ?? null,
    },
    skippedEmptyTasks,
  };
}

export function parseTaskBackup(content: string): NoteWidgetTask[] {
  let raw: unknown;
  try {
    raw = JSON.parse(content);
  } catch {
    invalid("file is not valid JSON");
  }
  if (!isRecord(raw)) invalid("root must be an object");
  if (Object.keys(raw).some((key) => !["folders", "tasks", "selectedFolderID"].includes(key))) {
    invalid("root contains unsupported fields");
  }
  if (!Array.isArray(raw.folders) || raw.folders.length > MAX_FOLDERS) invalid("folders must be an array within the size limit");
  if (!Array.isArray(raw.tasks) || raw.tasks.length > MAX_TASKS) invalid("tasks must be an array within the size limit");

  const usedIds = new Set<string>();
  const folderById = new Map<string, TaskBackupFolder>();
  raw.folders.forEach((value, index) => {
    if (!isRecord(value)) invalid(`folders[${index}] must be an object`);
    const id = uuid(value.id, `folders[${index}].id`);
    const name = nonEmptyString(value.name, `folders[${index}].name`, 500).trim();
    if (usedIds.has(id.toLowerCase())) invalid(`folders[${index}].id is duplicated`);
    if (foldersNameAlreadyExists(folderById, name)) invalid(`folder name "${name}" is duplicated`);
    usedIds.add(id.toLowerCase());
    const folder = { id, name };
    folderById.set(id.toLocaleLowerCase(), folder);
  });

  if (raw.selectedFolderID !== undefined && raw.selectedFolderID !== null) {
    const selectedId = uuid(raw.selectedFolderID, "selectedFolderID");
    if (!folderById.has(selectedId.toLocaleLowerCase())) invalid("selectedFolderID does not reference a folder");
  }

  const tasks: NoteWidgetTask[] = raw.tasks.map((value, index) => {
    if (!isRecord(value)) invalid(`tasks[${index}] must be an object`);
    const label = `tasks[${index}]`;
    const id = uuid(value.id, `${label}.id`);
    const title = nonEmptyString(value.title, `${label}.title`, 20_000).trim();
    const folderId = uuid(value.folderID, `${label}.folderID`);
    const folder = folderById.get(folderId.toLocaleLowerCase());
    if (!folder) invalid(`${label}.folderID does not reference a folder`);
    if (usedIds.has(id.toLowerCase())) invalid(`${label}.id is duplicated`);
    usedIds.add(id.toLowerCase());
    if (typeof value.isDone !== "boolean") invalid(`${label}.isDone must be a boolean`);
    const createdAt = parseDate(value.createdAt, `${label}.createdAt`);
    const completedAt = value.completedAt === null
      ? null
      : parseDate(value.completedAt, `${label}.completedAt`);
    if (value.isDone && completedAt === null) invalid(`${label}.completedAt is required for completed tasks`);
    if (!value.isDone && completedAt !== null) invalid(`${label}.completedAt must be null for open tasks`);
    const notes = plainString(value.notes, `${label}.notes`, 100_000);
    if (!Array.isArray(value.subtasks) || value.subtasks.length > MAX_SUBTASKS) invalid(`${label}.subtasks must be an array within the size limit`);
    const subtasks = value.subtasks.map((subtaskValue, subtaskIndex) => {
      const subtaskLabel = `${label}.subtasks[${subtaskIndex}]`;
      if (!isRecord(subtaskValue)) invalid(`${subtaskLabel} must be an object`);
      const subtaskId = uuid(subtaskValue.id, `${subtaskLabel}.id`);
      if (usedIds.has(subtaskId.toLowerCase())) invalid(`${subtaskLabel}.id is duplicated`);
      usedIds.add(subtaskId.toLowerCase());
      const text = nonEmptyString(subtaskValue.title, `${subtaskLabel}.title`, 20_000).trim();
      if (typeof subtaskValue.isDone !== "boolean") invalid(`${subtaskLabel}.isDone must be a boolean`);
      return { id: subtaskId, text, done: subtaskValue.isDone };
    });
    return {
      id,
      text: title,
      done: value.isDone,
      createdAt,
      completedAt,
      notes,
      subtasks,
      sharedFolderName: folder.name,
    };
  });

  return tasks;
}

export function taskBackupFilename(date = new Date()): string {
  const pad = (value: number) => value.toString().padStart(2, "0");
  const datePart = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const timePart = `${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}`;
  return `RamaNorthPoleTasks_${datePart}_${timePart}.ramanpolembartasksbackup`;
}

function foldersNameAlreadyExists(folders: Map<string, TaskBackupFolder>, name: string): boolean {
  for (const folder of folders.values()) {
    if (folder.name.toLocaleLowerCase() === name.toLocaleLowerCase()) return true;
  }
  return false;
}
