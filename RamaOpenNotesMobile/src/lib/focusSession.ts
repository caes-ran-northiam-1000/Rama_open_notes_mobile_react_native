export type FocusSessionStatus = "running" | "paused" | "completed";

export interface FocusSession {
  version: 1;
  durationSeconds: number;
  remainingSeconds: number;
  status: FocusSessionStatus;
  deadlineAt: number | null;
  updatedAt: number;
}

const MAX_DURATION_SECONDS = 60 * 60;
const MIN_DURATION_SECONDS = 60;

function finiteInteger(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(value)));
}

export function createFocusSession(durationSeconds: number, now: number): FocusSession {
  const duration = finiteInteger(durationSeconds, 25 * 60, MIN_DURATION_SECONDS, MAX_DURATION_SECONDS);
  return {
    version: 1, durationSeconds: duration, remainingSeconds: duration,
    status: "paused", deadlineAt: null, updatedAt: now,
  };
}

export function normalizeFocusSession(value: unknown, now: number): FocusSession | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (raw.version !== 1) return null;
  const duration = finiteInteger(raw.durationSeconds, 25 * 60, MIN_DURATION_SECONDS, MAX_DURATION_SECONDS);
  const remaining = finiteInteger(raw.remainingSeconds, duration, 0, duration);
  const status = raw.status;
  if (status !== "running" && status !== "paused" && status !== "completed") return null;
  const deadlineAt = status === "running" && typeof raw.deadlineAt === "number" && Number.isFinite(raw.deadlineAt)
    ? raw.deadlineAt : null;
  if (status === "running" && deadlineAt === null) return null;
  return {
    version: 1, durationSeconds: duration,
    remainingSeconds: status === "completed" ? 0 : remaining,
    status, deadlineAt,
    updatedAt: typeof raw.updatedAt === "number" && Number.isFinite(raw.updatedAt) ? raw.updatedAt : now,
  };
}

export function remainingFocusSeconds(session: FocusSession, now: number): number {
  if (session.status === "completed") return 0;
  if (session.status === "running" && session.deadlineAt !== null) {
    return Math.min(session.durationSeconds, Math.max(0, Math.ceil((session.deadlineAt - now) / 1000)));
  }
  return Math.min(session.durationSeconds, Math.max(0, session.remainingSeconds));
}

export function startFocusSession(session: FocusSession, now: number): FocusSession {
  const remaining = remainingFocusSeconds(session, now);
  const nextRemaining = remaining > 0 ? remaining : session.durationSeconds;
  return {
    ...session, remainingSeconds: nextRemaining, status: "running",
    deadlineAt: now + nextRemaining * 1000, updatedAt: now,
  };
}

export function pauseFocusSession(session: FocusSession, now: number): FocusSession {
  const remaining = remainingFocusSeconds(session, now);
  return {
    ...session, remainingSeconds: remaining,
    status: remaining === 0 ? "completed" : "paused",
    deadlineAt: null, updatedAt: now,
  };
}

export function completeFocusSession(session: FocusSession, now: number): FocusSession {
  return { ...session, remainingSeconds: 0, status: "completed", deadlineAt: null, updatedAt: now };
}
