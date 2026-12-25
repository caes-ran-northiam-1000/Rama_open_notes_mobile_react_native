import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import type { Note } from "./types.ts";

type Call = [string, ...unknown[]];
type ResponseListener = (response: unknown) => void;
interface ScheduledRequest {
  identifier?: string;
  content: { title?: string; body?: string; data?: Record<string, unknown> };
  trigger: unknown;
}
interface TestState {
  platform: string;
  permissionStatus: string;
  requestStatus: string;
  channelFails: boolean;
  responseFails: boolean;
  calls: Call[];
  scheduled: ScheduledRequest[];
  cancelled: string[];
  lastResponse: unknown;
  listener?: ResponseListener;
  removed: boolean;
}

const state: TestState = {
  platform: "android",
  permissionStatus: "granted",
  requestStatus: "granted",
  channelFails: false,
  responseFails: false,
  calls: [],
  scheduled: [],
  cancelled: [],
  lastResponse: null,
  removed: false,
};
Reflect.set(globalThis, "__notificationsTestState", state);

const notificationsMock = String.raw`
  const state = globalThis.__notificationsTestState;
  export const AndroidImportance = { HIGH: 4, LOW: 2 };
  export const SchedulableTriggerInputTypes = {
    CALENDAR: "calendar", DATE: "date", DAILY: "daily", WEEKLY: "weekly",
  };
  export function setNotificationHandler() {}
  export async function setNotificationChannelAsync(id, channel) {
    state.calls.push(["channel", id, channel]);
    if (state.channelFails) throw new Error("channel unavailable");
    return { id };
  }
  export async function getPermissionsAsync() {
    state.calls.push(["getPermissions"]);
    return { status: state.permissionStatus };
  }
  export async function requestPermissionsAsync() {
    state.calls.push(["requestPermissions"]);
    return { status: state.requestStatus };
  }
  export async function cancelScheduledNotificationAsync(id) {
    state.calls.push(["cancel", id]);
    state.cancelled.push(id);
  }
  export async function scheduleNotificationAsync(request) {
    state.calls.push(["schedule", request.identifier]);
    state.scheduled.push(request);
    return request.identifier;
  }
  export async function getAllScheduledNotificationsAsync() { return state.scheduled; }
  export async function setNotificationCategoryAsync() {}
  export function addNotificationResponseReceivedListener(listener) {
    state.listener = listener;
    return { remove() { state.removed = true; state.listener = undefined; } };
  }
  export function getLastNotificationResponse() {
    state.calls.push(["getLastResponse"]);
    if (state.responseFails) throw new Error("response unavailable");
    return state.lastResponse;
  }
  export function clearLastNotificationResponse() {
    state.calls.push(["clearLastResponse"]);
    state.lastResponse = null;
  }
`;
const reactNativeMock = String.raw`
  export const Platform = {
    get OS() { return globalThis.__notificationsTestState.platform; },
  };
`;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "expo-notifications") {
      return { url: `data:text/javascript,${encodeURIComponent(notificationsMock)}`, shortCircuit: true };
    }
    if (specifier === "react-native") {
      return { url: `data:text/javascript,${encodeURIComponent(reactNativeMock)}`, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const notifications = await import("./notifications.ts");

beforeEach(() => {
  state.platform = "android";
  state.permissionStatus = "granted";
  state.requestStatus = "granted";
  state.channelFails = false;
  state.responseFails = false;
  state.calls = [];
  state.scheduled = [];
  state.cancelled = [];
  state.lastResponse = null;
  state.listener = undefined;
  state.removed = false;
});

const note: Note = {
  id: "n1",
  title: "Secret title",
  body: "Secret body",
  folder: "",
  tags: [],
  color: "",
  images: [],
  files: [],
  remindAt: Date.now() + 60_000,
  locked: false,
  pinHash: "",
  pinned: false,
  createdAt: 0,
  updatedAt: 0,
  deletedAt: null,
  archivedAt: null,
};

const response = (data: unknown, actionIdentifier = "expo.modules.notifications.actions.DEFAULT") => ({
  actionIdentifier,
  notification: { request: { content: { data } } },
});

test("locked and incognito reminders never expose note content", async () => {
  await notifications.scheduleReminder({ ...note, locked: true });
  await notifications.scheduleReminder({ ...note, id: "n2", incognito: true });
  await notifications.scheduleReminder({ ...note, id: "n3", title: "Grocery list" });

  assert.equal(state.scheduled.length, 3);
  for (const scheduled of state.scheduled.slice(0, 2)) {
    assert.equal(scheduled.content.title, "Note reminder");
    assert.equal(scheduled.content.body, "Open Rama to view your note");
    assert.doesNotMatch(JSON.stringify(scheduled.content), /Secret title|Secret body/);
  }
  assert.equal(state.scheduled[2].content.title, "Grocery list");
  assert.equal(state.scheduled[2].content.body, "Reminder");
});

test("Android channels precede permission checks and denied permissions prevent scheduling", async () => {
  state.permissionStatus = "denied";
  state.requestStatus = "denied";

  await notifications.scheduleReminder(note);

  assert.deepEqual(state.calls.map(([name]) => name), [
    "cancel", "channel", "channel", "getPermissions", "requestPermissions",
  ]);
  assert.deepEqual(state.calls.slice(1, 3).map((call) => call[1]), [
    "rama-reminders", "rama-reminders-silent",
  ]);
  assert.equal(state.scheduled.length, 0);
});

test("channel setup failures fail closed without prompting or scheduling", async () => {
  state.channelFails = true;

  assert.equal(await notifications.ensurePermission(), false);
  await notifications.scheduleReminder(note);

  assert.equal(state.scheduled.length, 0);
  assert.equal(state.calls.some(([name]) => name === "getPermissions"), false);
  assert.equal(state.calls.some(([name]) => name === "requestPermissions"), false);
});

test("ambient notification sync also respects denied permissions", async () => {
  state.permissionStatus = "denied";
  state.requestStatus = "denied";

  await notifications.syncAmbientNotifications({
    notifyOnThisDay: true,
    notifyStreakRisk: true,
    notifyWeeklyReport: true,
    notifyReview: true,
  });

  assert.equal(state.scheduled.length, 0);
  assert.deepEqual(state.cancelled.sort(), [
    "daily-review", "on-this-day", "streak-risk", "weekly-report",
  ]);
});

test("cold-start response is consumed and cleared exactly once", async () => {
  state.lastResponse = response({ noteId: "n1" });

  assert.deepEqual(notifications.consumeLastNotificationResponse(), {
    noteId: "n1",
    actionIdentifier: "expo.modules.notifications.actions.DEFAULT",
  });
  assert.equal(state.lastResponse, null);
  assert.equal(notifications.consumeLastNotificationResponse(), null);
  assert.deepEqual(state.calls.map(([name]) => name), [
    "getLastResponse", "clearLastResponse", "getLastResponse",
  ]);
});

test("response subscription forwards data and unsubscribes", async () => {
  const received: Record<string, unknown>[] = [];
  const unsubscribe = notifications.onNotificationTap((data) => received.push(data));

  state.listener?.(response({ noteId: "n1" }, "snooze"));
  state.listener?.(response(["not", "an", "object"]));

  assert.deepEqual(received, [
    { noteId: "n1", actionIdentifier: "snooze" },
    { actionIdentifier: "expo.modules.notifications.actions.DEFAULT" },
  ]);
  unsubscribe();
  assert.equal(state.removed, true);
  assert.equal(state.listener, undefined);
});


test("reconciliation removes stale note reminders and keeps ambient notifications", async () => {
  state.scheduled = [
    { identifier: "note-existing", content: { title: "Old reminder" }, trigger: {} },
    { identifier: "note-trashed", content: { title: "Trashed reminder" }, trigger: {} },
    { identifier: "note-archived", content: { title: "Archived reminder" }, trigger: {} },
    { identifier: "note-expired", content: { title: "Expired reminder" }, trigger: {} },
    { identifier: "daily-review", content: { title: "Ambient review" }, trigger: {} },
  ];
  state.cancelled = [];
  state.calls = [];
  const now = Date.now();
  await notifications.reconcileNoteReminders([
    { ...note, id: "existing", remindAt: now + 60_000 },
    { ...note, id: "trashed", deletedAt: now, remindAt: now + 60_000 },
    { ...note, id: "archived", archivedAt: now, remindAt: now + 60_000 },
    { ...note, id: "expired", remindAt: now - 1 },
  ], now);
  assert.ok(state.cancelled.includes("note-trashed"));
  assert.ok(state.cancelled.includes("note-archived"));
  assert.ok(state.cancelled.includes("note-expired"));
  assert.ok(!state.cancelled.includes("daily-review"));
  assert.ok(state.scheduled.some((request) => request.identifier === "note-existing"));
  assert.ok(!state.calls.some(([name, id]) => name === "schedule" && id === "note-expired"));
  assert.ok(!state.calls.some(([name, id]) => name === "schedule" && id === "note-archived"));
});


test("focus completion notification is generic and does not request permission", async () => {
  const deadline = Date.now() + 60_000;
  const scheduled = await notifications.scheduleFocusCompletion(deadline);
  assert.equal(scheduled, true);
  const request = state.scheduled.find((item) => item.identifier === "focus-session");
  assert.equal(request?.content.title, "Focus session complete");
  assert.equal(request?.content.body, "Your focus sprint is complete.");
  assert.deepEqual(request?.content.data, { focusSession: true });
  assert.equal(state.calls.some(([name]) => name === "requestPermissions"), false);
});

test("focus completion skips expired deadlines and cancels a previous notification", async () => {
  state.scheduled = [{ identifier: "focus-session", content: { title: "Old" }, trigger: {} }];
  const scheduled = await notifications.scheduleFocusCompletion(Date.now() - 1);
  assert.equal(scheduled, false);
  assert.ok(state.cancelled.includes("focus-session"));
  assert.equal(state.calls.some(([name, id]) => name === "schedule" && id === "focus-session"), false);
});
