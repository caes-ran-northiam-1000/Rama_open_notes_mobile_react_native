import * as BackgroundTask from "expo-background-task";
import * as TaskManager from "expo-task-manager";
import { store } from "./store";
import {
  createBackgroundBackupState,
  finishBackgroundBackup,
  requestBackgroundBackup,
  type BackgroundBackupState,
  type BackgroundBackupTriggerSource,
} from "./backgroundBackup";

export const BACKGROUND_BACKUP_TASK = "rama-weekly-backup";
const BACKGROUND_BACKUP_INTERVAL_MINUTES = 7 * 24 * 60;

let backupState: BackgroundBackupState = createBackgroundBackupState();
let activeBackup: Promise<"ran" | "skipped" | "failed"> | null = null;
let registration: Promise<void> | null = null;

async function runBackup(source: BackgroundBackupTriggerSource): Promise<"ran" | "skipped" | "failed"> {
  if (activeBackup) return activeBackup;
  activeBackup = (async () => {
    try {
      await store.load();
      await store.flushPersist();
      const transition = requestBackgroundBackup(
        backupState,
        { loaded: store.loaded, preferences: store.prefs },
        { source, observedAt: Date.now() },
      );
      backupState = transition.state;
      if (transition.decision.kind !== "run") return "skipped";
      const run = transition.decision.run;
      const uri = await store.backupNow(undefined, false, false);
      backupState = finishBackgroundBackup(backupState, run.id, !!uri, Date.now());
      return uri ? "ran" : "failed";
    } catch {
      return "failed";
    } finally {
      activeBackup = null;
    }
  })();
  return activeBackup;
}

TaskManager.defineTask(BACKGROUND_BACKUP_TASK, async () => {
  const result = await runBackup("background");
  return result === "failed" ? BackgroundTask.BackgroundTaskResult.Failed : BackgroundTask.BackgroundTaskResult.Success;
});

export function requestAutoBackup(source: Exclude<BackgroundBackupTriggerSource, "manual"> = "foreground"): Promise<"ran" | "skipped" | "failed"> {
  return runBackup(source);
}

export async function syncBackgroundBackupRegistration(): Promise<void> {
  if (registration) return registration;
  registration = (async () => {
    try {
      const status = await BackgroundTask.getStatusAsync();
      if (status !== BackgroundTask.BackgroundTaskStatus.Available) return;
      const enabled = store.prefs.autoBackup && !!store.prefs.backupDirUri.trim();
      const registered = await TaskManager.isTaskRegisteredAsync(BACKGROUND_BACKUP_TASK);
      if (enabled && !registered) {
        await BackgroundTask.registerTaskAsync(BACKGROUND_BACKUP_TASK, {
          minimumInterval: BACKGROUND_BACKUP_INTERVAL_MINUTES,
        });
      } else if (!enabled && registered) {
        await BackgroundTask.unregisterTaskAsync(BACKGROUND_BACKUP_TASK);
      }
    } catch {
      return;
    } finally {
      registration = null;
    }
  })();
  return registration;
}
