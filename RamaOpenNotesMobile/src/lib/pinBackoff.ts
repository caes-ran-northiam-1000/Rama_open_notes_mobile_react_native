/** Coarse, persistent brute-force state. No PINs, hashes, or salts are stored. */
export const PIN_BACKOFF_COOLDOWN_MS = 5 * 60_000;
export const PIN_BACKOFF_MAX_WAIT_MS = 30_000;
export const PIN_BACKOFF_MAX_FAILURES = 30;
export const GLOBAL_PIN_BACKOFF_SCOPE = "global";

const STORAGE_PREFIX = "@rama/pin-backoff/v1:";
const STORAGE_VERSION = 1;

export interface PinBackoffState {
  failures: number;
  lockoutUntil: number;
  lastFailureAt: number;
}

export function emptyPinBackoff(): PinBackoffState {
  return { failures: 0, lockoutUntil: 0, lastFailureAt: 0 };
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isTimestamp(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER;
}

/** Existing 1s, 2s, 4s ... escalation, capped at 30s. */
export function pinBackoffDelayMs(failedAttempts: number): number {
  if (!Number.isFinite(failedAttempts) || failedAttempts <= 0) return 0;
  const attempt = Math.min(PIN_BACKOFF_MAX_FAILURES, Math.floor(failedAttempts));
  return Math.min(PIN_BACKOFF_MAX_WAIT_MS, 1000 * 2 ** (attempt - 1));
}

/** Validate persisted data and reset failure history only after the cooldown. */
export function normalizePinBackoff(
  state: Partial<PinBackoffState> | null | undefined,
  now: number,
): PinBackoffState {
  const at = Number.isFinite(now) ? Math.max(0, now) : 0;
  if (!state || !isCount(state.failures) || state.failures < 1 ||
      !isTimestamp(state.lastFailureAt) || state.lastFailureAt <= 0) {
    return emptyPinBackoff();
  }

  // A rolled-back device clock must not turn a stored lockout into a long wait.
  const lastFailureAt = Math.min(state.lastFailureAt, at);
  if (at - lastFailureAt >= PIN_BACKOFF_COOLDOWN_MS) return emptyPinBackoff();

  const failures = Math.min(state.failures, PIN_BACKOFF_MAX_FAILURES);
  const latestLockout = lastFailureAt + pinBackoffDelayMs(failures);
  const cappedLockout = isTimestamp(state.lockoutUntil)
    ? Math.min(state.lockoutUntil, latestLockout, at + PIN_BACKOFF_MAX_WAIT_MS)
    : 0;
  return {
    failures,
    lockoutUntil: cappedLockout > at ? cappedLockout : 0,
    lastFailureAt,
  };
}

export function remainingPinBackoffMs(
  state: Partial<PinBackoffState> | null | undefined,
  now: number,
): number {
  const current = normalizePinBackoff(state, now);
  return Math.max(0, current.lockoutUntil - now);
}

export function recordPinBackoffFailure(
  state: Partial<PinBackoffState> | null | undefined,
  now: number,
): PinBackoffState {
  const current = normalizePinBackoff(state, now);
  const failures = Math.min(current.failures + 1, PIN_BACKOFF_MAX_FAILURES);
  return {
    failures,
    lockoutUntil: now + pinBackoffDelayMs(failures),
    lastFailureAt: now,
  };
}

export function pinBackoffStorageKey(scope: string): string {
  return `${STORAGE_PREFIX}${encodeURIComponent(scope || GLOBAL_PIN_BACKOFF_SCOPE)}`;
}

export function serializePinBackoff(
  state: Partial<PinBackoffState> | null | undefined,
  now: number,
): string {
  return JSON.stringify({ version: STORAGE_VERSION, ...normalizePinBackoff(state, now) });
}

export function parsePinBackoff(raw: string | null, now: number): PinBackoffState {
  if (!raw) return emptyPinBackoff();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return emptyPinBackoff();
    const record = parsed as Record<string, unknown>;
    if (record.version !== STORAGE_VERSION) return emptyPinBackoff();
    return normalizePinBackoff({
      failures: typeof record.failures === "number" ? record.failures : NaN,
      lockoutUntil: typeof record.lockoutUntil === "number" ? record.lockoutUntil : NaN,
      lastFailureAt: typeof record.lastFailureAt === "number" ? record.lastFailureAt : NaN,
    }, now);
  } catch {
    return emptyPinBackoff();
  }
}

// Loaded lazily so pure transitions/serialization can be tested in Node without
// loading React Native. Writes are serialized per scope so a reset cannot be
// overwritten by an earlier failure write after a remount.
const pendingWrites = new Map<string, Promise<void>>();

function queueWrite(key: string, write: () => Promise<void>): Promise<void> {
  const previous = pendingWrites.get(key) ?? Promise.resolve();
  const operation = previous.catch(() => {}).then(write);
  const settled = operation.catch(() => {});
  pendingWrites.set(key, settled);
  return operation.finally(() => {
    if (pendingWrites.get(key) === settled) pendingWrites.delete(key);
  });
}

export async function loadPinBackoff(scope: string, now = Date.now()): Promise<PinBackoffState> {
  const key = pinBackoffStorageKey(scope);
  try {
    const pending = pendingWrites.get(key);
    if (pending) await pending;
    const AsyncStorage = (await import("@react-native-async-storage/async-storage")).default;
    return parsePinBackoff(await AsyncStorage.getItem(key), now);
  } catch {
    // The screen still enforces the in-memory state if storage is unavailable.
    return emptyPinBackoff();
  }
}

export async function savePinBackoff(
  scope: string,
  state: Partial<PinBackoffState> | null | undefined,
  now = Date.now(),
): Promise<PinBackoffState> {
  const key = pinBackoffStorageKey(scope);
  const current = normalizePinBackoff(state, now);
  try {
    await queueWrite(key, async () => {
      const AsyncStorage = (await import("@react-native-async-storage/async-storage")).default;
      if (current.failures === 0) await AsyncStorage.removeItem(key);
      else await AsyncStorage.setItem(key, serializePinBackoff(current, now));
    });
  } catch {
    // Best effort only; callers keep enforcing `current` in memory.
  }
  return current;
}
