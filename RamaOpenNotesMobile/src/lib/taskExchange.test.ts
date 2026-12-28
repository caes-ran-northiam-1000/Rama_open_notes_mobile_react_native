import { test } from "node:test";
import assert from "node:assert/strict";
import { buildTaskBackup, parseTaskBackup, taskBackupFilename } from "./taskExchange.ts";
import type { NoteWidgetTask } from "./types.ts";

test("North Pole task backup exports folder groups and Swift reference-date values", () => {
  const taskId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const subtaskId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const createdAt = 1_798_426_492_000;
  const tasks: NoteWidgetTask[] = [{
    id: taskId,
    text: "Plan tomorrow",
    done: false,
    createdAt,
    completedAt: null,
    notes: "Focus on one thing",
    sharedFolderName: "Work",
    subtasks: [{ id: subtaskId, text: "Review priorities", done: true }],
  }];
  const { backup, skippedEmptyTasks } = buildTaskBackup(tasks, "Personal", createdAt);

  assert.equal(skippedEmptyTasks, 0);
  assert.deepEqual(backup.folders.map(({ name }) => name), ["Personal", "Work"]);
  assert.equal(backup.tasks[0].id, taskId);
  assert.equal(backup.tasks[0].folderID, backup.folders[1].id);
  assert.equal(backup.tasks[0].createdAt, createdAt / 1000 - 978_307_200);
  assert.equal(backup.tasks[0].completedAt, null);
  assert.equal(backup.tasks[0].subtasks[0].id, subtaskId);
  assert.equal(backup.selectedFolderID, backup.folders[0].id);
});

test("North Pole task backup imports Swift dates, notes, subtasks, and folder labels", () => {
  const backup = {
    folders: [
      { id: "11111111-1111-4111-8111-111111111111", name: "Personal" },
      { id: "22222222-2222-4222-8222-222222222222", name: "Work" },
    ],
    tasks: [
      {
        id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        title: "Plan tomorrow",
        folderID: "11111111-1111-4111-8111-111111111111",
        isDone: false,
        createdAt: 820119292,
        completedAt: null,
        notes: "Focus on one thing",
        subtasks: [{ id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", title: "Review priorities", isDone: true }],
      },
      {
        id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
        title: "Send update",
        folderID: "22222222-2222-4222-8222-222222222222",
        isDone: true,
        createdAt: "2026-12-28T02:54:52Z",
        completedAt: 820119292,
        notes: "",
        subtasks: [],
      },
    ],
    selectedFolderID: "11111111-1111-4111-8111-111111111111",
  };
  const tasks = parseTaskBackup(JSON.stringify(backup));

  assert.equal(tasks[0].createdAt, 820119292_000 + 978_307_200_000);
  assert.equal(tasks[0].sharedFolderName, "Personal");
  assert.equal(tasks[0].subtasks?.[0].text, "Review priorities");
  assert.equal(tasks[1].sharedFolderName, "Work");
  assert.equal(tasks[1].completedAt, 820119292_000 + 978_307_200_000);
});

test("task backup rejects broken folder references and duplicate task IDs", () => {
  const task = {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    title: "Task",
    folderID: "11111111-1111-4111-8111-111111111111",
    isDone: false,
    createdAt: 1,
    completedAt: null,
    notes: "",
    subtasks: [],
  };
  const folder = { id: "11111111-1111-4111-8111-111111111111", name: "Default" };
  assert.throws(() => parseTaskBackup(JSON.stringify({ folders: [folder], tasks: [{ ...task, folderID: "22222222-2222-4222-8222-222222222222" }] })), /folderID/);
  assert.throws(() => parseTaskBackup(JSON.stringify({ folders: [folder], tasks: [task, task] })), /duplicated/);
});

test("task backup filename uses the North Pole import extension", () => {
  assert.equal(taskBackupFilename(new Date(2026, 11, 28, 2, 5, 9)), "RamaNorthPoleTasks_2026-12-28_02-05-09.ramanpolembartasksbackup");
});
