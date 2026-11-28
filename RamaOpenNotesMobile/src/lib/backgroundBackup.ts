import type { Preferences } from "./types.ts";

export const BACKGROUND_BACKUP_MIN_INTERVAL_MS = 7 * 86_400_000;
export const BACKGROUND_BACKUP_RETRY_BASE_MS = 60_000;
export const BACKGROUND_BACKUP_RETRY_MAX_MS = 6 * 3_600_000;

const MAX_FAILURE_HISTORY = 32;

export type BackgroundBackupTriggerSource = "foreground" | "background" | "manual";

export interface BackgroundBackupTrigger {
  source: BackgroundBackupTriggerSource;
  observedAt: number;
}

export interface BackgroundBackupRun {
  id: number;
  source: BackgroundBackupTriggerSource;
  requestedAt: number;
}

export type BackgroundBackupPreferences = Pick<
  Preferences,
  "autoBackup" | "backupDirUri" | "lastBackupAt"
>;

export interface BackgroundBackupSnapshot {
  loaded: boolean;
  preferences: BackgroundBackupPreferences;
}

export interface BackgroundBackupState {
  lastSuccessfulBackupAt: number;
  inFlight: BackgroundBackupRun | null;
  nextRunId: number;
  consecutiveFailures: number;
  lastFailureAt: number;
  retryAt: number;
}

export type BackgroundBackupSkipReason =
  | "not-loaded"
  | "disabled"
  | "unconfigured"
  | "clock-rollback"
  | "backoff"
  | "not-due";

export type BackgroundBackupDecision =
  | { kind: "run"; run: BackgroundBackupRun }
  | { kind: "coalesced"; run: BackgroundBackupRun }
  | { kind: "skip"; reason: BackgroundBackupSkipReason };

export interface BackgroundBackupTransition {
  state: BackgroundBackupState;
  decision: BackgroundBackupDecision;
}

function timestamp(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function retryDelayMs(failures: number): number {
  const exponent = Math.min(Math.max(failures - 1, 0), 16);
  return Math.min(BACKGROUND_BACKUP_RETRY_MAX_MS, BACKGROUND_BACKUP_RETRY_BASE_MS * 2 ** exponent);
}

export function createBackgroundBackupState(): BackgroundBackupState {
  return {
    lastSuccessfulBackupAt: 0,
    inFlight: null,
    nextRunId: 1,
    consecutiveFailures: 0,
    lastFailureAt: 0,
    retryAt: 0,
  };
}

/**
 * Decide whether a trigger may start one backup, without performing I/O.
 * Foreground and background triggers share the automatic policy. An explicit
 * manual trigger bypasses the enabled toggle, weekly cadence, clock-rollback
 * guard, and retry backoff, but still requires loaded data, a destination, and
 * no other in-flight run.
 *
 * These times are eligibility thresholds, not scheduled execution times.
 * Expo background work is best-effort: the OS may delay, throttle, or omit a
 * callback, so this policy cannot guarantee a wall-clock run or an exact
 * seven-day cadence. Callers should check again on foreground/background events.
 */
export function requestBackgroundBackup(
  state: BackgroundBackupState,
  snapshot: BackgroundBackupSnapshot,
  trigger: BackgroundBackupTrigger,
): BackgroundBackupTransition {
  if (state.inFlight) {
    return { state, decision: { kind: "coalesced", run: state.inFlight } };
  }

  const now = timestamp(trigger.observedAt);
  const lastSuccessfulBackupAt = Math.max(
    state.lastSuccessfulBackupAt,
    timestamp(snapshot.preferences.lastBackupAt),
  );
  const current = lastSuccessfulBackupAt === state.lastSuccessfulBackupAt
    ? state
    : { ...state, lastSuccessfulBackupAt };
  const skip = (reason: BackgroundBackupSkipReason): BackgroundBackupTransition => ({
    state: current,
    decision: { kind: "skip", reason },
  });

  if (!snapshot.loaded) return skip("not-loaded");
  if (!snapshot.preferences.backupDirUri.trim()) return skip("unconfigured");
  if (trigger.source !== "manual" && !snapshot.preferences.autoBackup) return skip("disabled");

  if (trigger.source !== "manual") {
    if (now < lastSuccessfulBackupAt || now < state.lastFailureAt) return skip("clock-rollback");
    if (state.retryAt > now) return skip("backoff");
    if (lastSuccessfulBackupAt > 0 && now - lastSuccessfulBackupAt < BACKGROUND_BACKUP_MIN_INTERVAL_MS) {
      return skip("not-due");
    }
  }

  const run: BackgroundBackupRun = {
    id: state.nextRunId,
    source: trigger.source,
    requestedAt: now,
  };
  return {
    state: { ...current, inFlight: run, nextRunId: state.nextRunId + 1 },
    decision: { kind: "run", run },
  };
}

/** Complete only the matching run; stale completions cannot alter a newer run. */
export function finishBackgroundBackup(
  state: BackgroundBackupState,
  runId: number,
  succeeded: boolean,
  completedAt: number,
): BackgroundBackupState {
  const run = state.inFlight;
  if (!run || run.id !== runId) return state;

  if (succeeded) {
    const finishedAt = Math.max(timestamp(completedAt), run.requestedAt);
    return {
      ...state,
      lastSuccessfulBackupAt: Math.max(state.lastSuccessfulBackupAt, finishedAt),
      inFlight: null,
      consecutiveFailures: 0,
      lastFailureAt: 0,
      retryAt: 0,
    };
  }

  const failures = Math.min(state.consecutiveFailures + 1, MAX_FAILURE_HISTORY);
  // Keep retry timing monotonic if the device clock rolls back during a run.
  const failedAt = Math.max(timestamp(completedAt), run.requestedAt, state.lastFailureAt);
  return {
    ...state,
    inFlight: null,
    consecutiveFailures: failures,
    lastFailureAt: failedAt,
    retryAt: failedAt + retryDelayMs(failures),
  };
}
