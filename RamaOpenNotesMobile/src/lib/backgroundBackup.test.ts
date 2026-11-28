import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BACKGROUND_BACKUP_MIN_INTERVAL_MS,
  BACKGROUND_BACKUP_RETRY_BASE_MS,
  BACKGROUND_BACKUP_RETRY_MAX_MS,
  createBackgroundBackupState,
  finishBackgroundBackup,
  requestBackgroundBackup,
  type BackgroundBackupPreferences,
  type BackgroundBackupRun,
  type BackgroundBackupSnapshot,
  type BackgroundBackupState,
  type BackgroundBackupTriggerSource,
} from "./backgroundBackup.ts";

const NOW = 2_000_000_000_000;
const DESTINATION = "content://com.ramaopennotesandroid.app/backups";

function preferences(overrides: Partial<BackgroundBackupPreferences> = {}): BackgroundBackupPreferences {
  return {
    autoBackup: true,
    backupDirUri: DESTINATION,
    lastBackupAt: 0,
    ...overrides,
  };
}

function snapshot(overrides: Partial<BackgroundBackupSnapshot> = {}): BackgroundBackupSnapshot {
  return { loaded: true, preferences: preferences(), ...overrides };
}

function trigger(source: BackgroundBackupTriggerSource, observedAt = NOW) {
  return { source, observedAt };
}

function start(
  state: BackgroundBackupState,
  context: BackgroundBackupSnapshot,
  source: BackgroundBackupTriggerSource,
  observedAt = NOW,
): { state: BackgroundBackupState; run: BackgroundBackupRun } {
  const transition = requestBackgroundBackup(state, context, trigger(source, observedAt));
  if (transition.decision.kind !== "run") {
    assert.fail(`expected a run, received ${transition.decision.kind}`);
  }
  return { state: transition.state, run: transition.decision.run };
}

test("automatic backups skip disabled, unconfigured, and not-loaded snapshots", () => {
  const cases: [string, BackgroundBackupSnapshot, string][] = [
    ["not loaded", snapshot({ loaded: false }), "not-loaded"],
    ["disabled", snapshot({ preferences: preferences({ autoBackup: false }) }), "disabled"],
    ["missing destination", snapshot({ preferences: preferences({ backupDirUri: "" }) }), "unconfigured"],
    ["blank destination", snapshot({ preferences: preferences({ backupDirUri: "  " }) }), "unconfigured"],
  ];

  for (const [name, context, reason] of cases) {
    const result = requestBackgroundBackup(createBackgroundBackupState(), context, trigger("background"));
    assert.deepEqual(result.decision, { kind: "skip", reason }, name);
    assert.equal(result.state.inFlight, null, name);
    assert.equal(result.state.nextRunId, 1, name);
  }
});

test("a first automatic backup is due and imports the last successful backup from Preferences", () => {
  const initial = createBackgroundBackupState();
  const result = requestBackgroundBackup(initial, snapshot(), trigger("foreground"));

  assert.deepEqual(result.decision, {
    kind: "run",
    run: { id: 1, source: "foreground", requestedAt: NOW },
  });
  assert.equal(result.state.inFlight?.id, 1);
  assert.equal(result.state.nextRunId, 2);
  assert.equal(initial.inFlight, null, "the input state is not mutated");
  assert.equal(initial.lastSuccessfulBackupAt, 0);

  const recent = requestBackgroundBackup(
    createBackgroundBackupState(),
    snapshot({ preferences: preferences({ lastBackupAt: NOW }) }),
    trigger("background"),
  );
  assert.deepEqual(recent.decision, { kind: "skip", reason: "not-due" });
  assert.equal(recent.state.lastSuccessfulBackupAt, NOW);
});

test("the weekly minimum is inclusive at exactly seven days", () => {
  const context = snapshot({ preferences: preferences({ lastBackupAt: NOW }) });
  const before = requestBackgroundBackup(
    createBackgroundBackupState(),
    context,
    trigger("background", NOW + BACKGROUND_BACKUP_MIN_INTERVAL_MS - 1),
  );
  assert.deepEqual(before.decision, { kind: "skip", reason: "not-due" });

  const boundary = requestBackgroundBackup(
    createBackgroundBackupState(),
    context,
    trigger("background", NOW + BACKGROUND_BACKUP_MIN_INTERVAL_MS),
  );
  assert.equal(boundary.decision.kind, "run");
  if (boundary.decision.kind === "run") {
    assert.equal(boundary.decision.run.requestedAt, NOW + BACKGROUND_BACKUP_MIN_INTERVAL_MS);
  }
});

test("clock rollback suppresses automatic runs instead of treating future timestamps as overdue", () => {
  const context = snapshot({ preferences: preferences({ lastBackupAt: NOW }) });
  const rolledBack = requestBackgroundBackup(
    createBackgroundBackupState(),
    context,
    trigger("background", NOW - BACKGROUND_BACKUP_MIN_INTERVAL_MS),
  );
  assert.deepEqual(rolledBack.decision, { kind: "skip", reason: "clock-rollback" });
  assert.equal(rolledBack.state.inFlight, null);

  const failed = finishBackgroundBackup(start(createBackgroundBackupState(), snapshot(), "foreground").state, 1, false, NOW);
  const failureRollback = requestBackgroundBackup(failed, snapshot(), trigger("background", NOW - 1));
  assert.deepEqual(failureRollback.decision, { kind: "skip", reason: "clock-rollback" });
});

test("an explicit manual trigger bypasses automatic policy and retry backoff", () => {
  const first = start(createBackgroundBackupState(), snapshot(), "foreground");
  const failed = finishBackgroundBackup(first.state, first.run.id, false, NOW);
  assert.equal(failed.retryAt, NOW + BACKGROUND_BACKUP_RETRY_BASE_MS);

  const automatic = requestBackgroundBackup(failed, snapshot(), trigger("background"));
  assert.deepEqual(automatic.decision, { kind: "skip", reason: "backoff" });

  const manualContext = snapshot({
    preferences: preferences({ autoBackup: false, lastBackupAt: NOW }),
  });
  const manual = requestBackgroundBackup(failed, manualContext, trigger("manual"));
  assert.deepEqual(manual.decision, {
    kind: "run",
    run: { id: 2, source: "manual", requestedAt: NOW },
  });

  const notLoaded = requestBackgroundBackup(
    createBackgroundBackupState(),
    snapshot({ loaded: false }),
    trigger("manual"),
  );
  assert.deepEqual(notLoaded.decision, { kind: "skip", reason: "not-loaded" });
  const unconfigured = requestBackgroundBackup(
    createBackgroundBackupState(),
    snapshot({ preferences: preferences({ backupDirUri: "" }) }),
    trigger("manual"),
  );
  assert.deepEqual(unconfigured.decision, { kind: "skip", reason: "unconfigured" });
});

test("concurrent foreground, background, and manual triggers coalesce onto one run", () => {
  const first = start(createBackgroundBackupState(), snapshot(), "foreground");
  const background = requestBackgroundBackup(first.state, snapshot(), trigger("background", NOW + 100));
  const manual = requestBackgroundBackup(first.state, snapshot(), trigger("manual", NOW + 200));

  assert.deepEqual(background.decision, { kind: "coalesced", run: first.run });
  assert.deepEqual(manual.decision, { kind: "coalesced", run: first.run });
  assert.strictEqual(background.state, first.state);
  assert.strictEqual(manual.state, first.state);
  assert.deepEqual(first.run, { id: 1, source: "foreground", requestedAt: NOW });
  assert.equal(first.state.nextRunId, 2);
});

test("failure applies bounded exponential backoff and repeated triggers never spin", () => {
  const first = start(createBackgroundBackupState(), snapshot(), "background");
  const failed = finishBackgroundBackup(first.state, first.run.id, false, NOW + 50);
  const retryAt = NOW + 50 + BACKGROUND_BACKUP_RETRY_BASE_MS;

  assert.equal(failed.consecutiveFailures, 1);
  assert.equal(failed.lastFailureAt, NOW + 50);
  assert.equal(failed.retryAt, retryAt);
  assert.equal(failed.inFlight, null);

  for (let i = 0; i < 5; i++) {
    const throttled = requestBackgroundBackup(failed, snapshot(), trigger("background", retryAt - 1));
    assert.deepEqual(throttled.decision, { kind: "skip", reason: "backoff" });
    assert.strictEqual(throttled.state, failed);
  }

  const second = start(failed, snapshot(), "foreground", retryAt);
  assert.equal(second.run.id, 2);
  const failedAgain = finishBackgroundBackup(second.state, second.run.id, false, retryAt);
  assert.equal(failedAgain.consecutiveFailures, 2);
  assert.equal(failedAgain.retryAt, retryAt + 2 * BACKGROUND_BACKUP_RETRY_BASE_MS);

  let state = failedAgain;
  let now = failedAgain.retryAt;
  let lastDelay = 0;
  for (let failure = 3; failure <= 20; failure++) {
    const next = start(state, snapshot(), "background", now);
    state = finishBackgroundBackup(next.state, next.run.id, false, now);
    assert.equal(state.consecutiveFailures, failure);
    assert.ok(state.retryAt > now);
    lastDelay = state.retryAt - now;
    assert.ok(lastDelay <= BACKGROUND_BACKUP_RETRY_MAX_MS);
    const immediate = requestBackgroundBackup(state, snapshot(), trigger("background", now));
    assert.deepEqual(immediate.decision, { kind: "skip", reason: "backoff" });
    now = state.retryAt;
  }
  assert.equal(lastDelay, BACKGROUND_BACKUP_RETRY_MAX_MS);
});

test("success resets failures and starts a fresh seven-day minimum interval", () => {
  const first = start(createBackgroundBackupState(), snapshot(), "background");
  const failed = finishBackgroundBackup(first.state, first.run.id, false, NOW);
  const retryAt = failed.retryAt;
  const second = start(failed, snapshot(), "foreground", retryAt);
  const succeededAt = retryAt + 500;
  const succeeded = finishBackgroundBackup(second.state, second.run.id, true, succeededAt);

  assert.equal(succeeded.inFlight, null);
  assert.equal(succeeded.consecutiveFailures, 0);
  assert.equal(succeeded.lastFailureAt, 0);
  assert.equal(succeeded.retryAt, 0);
  assert.equal(succeeded.lastSuccessfulBackupAt, succeededAt);

  const tooSoon = requestBackgroundBackup(succeeded, snapshot(), trigger("background", succeededAt));
  assert.deepEqual(tooSoon.decision, { kind: "skip", reason: "not-due" });
  const nextWeek = requestBackgroundBackup(
    succeeded,
    snapshot(),
    trigger("background", succeededAt + BACKGROUND_BACKUP_MIN_INTERVAL_MS),
  );
  assert.equal(nextWeek.decision.kind, "run");
});

test("stale completions do not change state and completion times cannot move success backward", () => {
  const first = start(createBackgroundBackupState(), snapshot(), "background");
  assert.strictEqual(finishBackgroundBackup(first.state, 99, true, NOW), first.state);

  const succeeded = finishBackgroundBackup(first.state, first.run.id, true, NOW - 1);
  assert.equal(succeeded.lastSuccessfulBackupAt, first.run.requestedAt);
  assert.strictEqual(finishBackgroundBackup(succeeded, first.run.id, false, NOW), succeeded);
});
