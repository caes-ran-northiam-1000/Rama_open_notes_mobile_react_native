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

/**
 * Extract tasks from a note's markdown content.
 */
export function extractTasks(note: Note): Task[] {
  const tasks: Task[] = [];
  const lines = note.body.split("\n");

  for (const line of lines) {
    const match = line.match(/^[-*+]\s+\[([ x])\]\s+(.+)$/);
    if (match) {
      tasks.push({
        id: `${note.id}_${tasks.length}`,
        noteId: note.id,
        text: match[2],
        completed: match[1] === "x",
        createdAt: note.createdAt,
      });
    }
  }

  return tasks;
}

/**
 * Toggle a task's completion status.
 */
export function toggleTaskCompletion(note: Note, taskIndex: number): Note {
  if (!Number.isSafeInteger(taskIndex) || taskIndex < 0) return note;

  const lines = note.body.split("\n");
  let taskCount = 0;
  let changed = false;

  const newBody = lines
    .map((line) => {
      const match = line.match(/^([-*+])\s+\[([ x])\]\s+(.+)$/);
      if (!match) return line;

      const currentIndex = taskCount;
      taskCount += 1;
      if (currentIndex !== taskIndex) return line;

      changed = true;
      const newStatus = match[2] === "x" ? " " : "x";
      return `${match[1]} [${newStatus}] ${match[3]}`;
    })
    .join("\n");

  return changed ? { ...note, body: newBody, updatedAt: Date.now() } : note;
}

/**
 * Get all tasks across all notes.
 */
export function getAllTasks(notes: Note[]): Task[] {
  return notes.flatMap((note) => extractTasks(note));
}

/**
 * Get completed tasks.
 */
export function getCompletedTasks(notes: Note[]): Task[] {
  return getAllTasks(notes).filter((t) => t.completed);
}

/**
 * Get pending tasks.
 */
export function getPendingTasks(notes: Note[]): Task[] {
  return getAllTasks(notes).filter((t) => !t.completed);
}

/**
 * Count tasks in a note.
 */
export function countTasks(note: Note): { total: number; completed: number } {
  const tasks = extractTasks(note);
  return {
    total: tasks.length,
    completed: tasks.filter((t) => t.completed).length,
  };
}
