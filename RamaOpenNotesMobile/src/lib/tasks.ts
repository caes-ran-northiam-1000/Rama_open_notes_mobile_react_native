import type { Note } from "./types.ts";

export interface Task {
  id: string;
  noteId: string;
  text: string;
  completed: boolean;
  createdAt: number;
  completedAt?: number;
  dueDate?: number;
  priority?: "low" | "medium" | "high";
}

const TASK_LINE = /^(\s*)([-*+])\s+\[([ xX])\]\s+(.+?)\s*$/u;

function isTaskSourceVisible(note: Note): boolean {
  return note.deletedAt == null && note.archivedAt == null &&
    note.locked !== true && note.incognito !== true && !note.fileName;
}

/** Extract GFM-style checklist items, including nested lists and uppercase X. */
export function extractTasks(note: Note): Task[] {
  if (!note || typeof note.body !== "string") return [];
  const tasks: Task[] = [];
  for (const line of note.body.split("\n")) {
    const match = TASK_LINE.exec(line);
    if (!match || !match[4].trim()) continue;
    tasks.push({
      id: \`\${note.id}_\${tasks.length}\`,
      noteId: note.id,
      text: match[4].trim(),
      completed: match[3].toLocaleLowerCase() === "x",
      createdAt: note.createdAt,
    });
  }
  return tasks;
}

/** Toggle one checklist item without changing its indentation or list marker. */
export function toggleTaskCompletion(note: Note, taskIndex: number): Note {
  if (!Number.isSafeInteger(taskIndex) || taskIndex < 0 || typeof note.body !== "string") return note;
  let taskCount = 0;
  let changed = false;
  const newBody = note.body.split("\n").map((line) => {
    const match = TASK_LINE.exec(line);
    if (!match || !match[4].trim()) return line;
    const currentIndex = taskCount;
    taskCount += 1;
    if (currentIndex !== taskIndex) return line;
    changed = true;
    const newStatus = match[3].toLocaleLowerCase() === "x" ? " " : "x";
    return \`\${match[1]}\${match[2]} [\${newStatus}] \${match[4]}\`;
  }).join("\n");
  return changed ? { ...note, body: newBody, updatedAt: Date.now() } : note;
}

/** Get task items from active, public Markdown notes only. */
export function getAllTasks(notes: readonly Note[]): Task[] {
  return notes.filter(isTaskSourceVisible).flatMap((note) => extractTasks(note));
}

export function getCompletedTasks(notes: readonly Note[]): Task[] {
  return getAllTasks(notes).filter((task) => task.completed);
}

export function getPendingTasks(notes: readonly Note[]): Task[] {
  return getAllTasks(notes).filter((task) => !task.completed);
}

export function countTasks(note: Note): { total: number; completed: number } {
  const tasks = extractTasks(note);
  return { total: tasks.length, completed: tasks.filter((task) => task.completed).length };
}
