import Constants from "expo-constants";
import { Platform } from "react-native";

export const DIAGNOSTICS_CAPACITY = 100;
export const DIAGNOSTICS_RETENTION_MS = 24 * 60 * 60 * 1000;
export const DIAGNOSTICS_MAX_COMPONENT_STACK = 8;
export const DIAGNOSTICS_EXPORT_SCHEMA_VERSION = 1;

export const DIAGNOSTIC_SEVERITIES = ["debug", "info", "warning", "error", "fatal"] as const;
export type DiagnosticSeverity = (typeof DIAGNOSTIC_SEVERITIES)[number];

export const DIAGNOSTIC_OPERATION_CODES = [
  "app.general", "app.startup", "app.resume",
  "store.load", "store.save",
  "note.open", "note.save", "note.delete", "note.restore", "note.purge",
  "editor.render", "editor.autosave",
  "backup.create", "backup.restore",
  "share.prepare", "clipboard.copy",
  "auth.lock", "auth.unlock",
  "reminder.schedule", "reminder.cancel",
  "settings.load", "settings.save",
  "component.render",
] as const;
export type DiagnosticOperationCode = (typeof DIAGNOSTIC_OPERATION_CODES)[number];

export const DIAGNOSTIC_COMPONENT_CODES = [
  "component.unknown", "component.boundary", "component.root", "component.shell",
  "component.note", "component.noteList", "component.editor", "component.markdown",
  "component.settings", "component.lock", "component.snackbar", "component.sketch",
  "component.graph", "component.tasks", "component.trash", "component.dupes",
  "component.focus", "component.new", "component.insights", "component.collections", "component.tagManager",
] as const;
export type DiagnosticComponentCode = (typeof DIAGNOSTIC_COMPONENT_CODES)[number];

export const DIAGNOSTIC_CATEGORY_CODES = [
  "general", "lifecycle", "storage", "notes", "editor", "backup", "sharing",
  "clipboard", "security", "reminders", "settings", "render", "diagnostics",
] as const;
export type DiagnosticCategory = (typeof DIAGNOSTIC_CATEGORY_CODES)[number];

export const DIAGNOSTIC_MESSAGE_CODES = [
  "event.recorded", "details.redacted", "operation.started", "operation.completed",
  "operation.failed", "storage.read_failed", "storage.write_failed",
  "component.render_failed", "component.recovered", "backup.failed", "restore.failed",
  "share.failed", "reminder.failed", "authentication.failed",
] as const;
export type DiagnosticMessageCode = (typeof DIAGNOSTIC_MESSAGE_CODES)[number];

export type DiagnosticOsPlatform = "android" | "ios" | "web" | "windows" | "macos" | "unknown";

export interface DiagnosticMetadata {
  readonly app: {
    readonly id: "rama-open-notes";
    readonly version: string;
    readonly sdkVersion: string;
  };
  readonly os: {
    readonly platform: DiagnosticOsPlatform;
    readonly version: string;
  };
}

export interface DiagnosticEntry extends DiagnosticMetadata {
  readonly id: number;
  readonly timestamp: number;
  readonly severity: DiagnosticSeverity;
  readonly operation: DiagnosticOperationCode;
  readonly componentCode: DiagnosticComponentCode;
  readonly category: DiagnosticCategory;
  readonly message: DiagnosticMessageCode;
  readonly componentStack: readonly DiagnosticComponentCode[];
}

export interface DiagnosticInput {
  readonly severity: DiagnosticSeverity;
  readonly operation: DiagnosticOperationCode;
  readonly componentCode?: DiagnosticComponentCode;
  readonly category?: DiagnosticCategory;
  readonly message?: DiagnosticMessageCode;
  readonly componentStack?: readonly DiagnosticComponentCode[];
}

const severities = new Set<string>(DIAGNOSTIC_SEVERITIES);
const operations = new Set<string>(DIAGNOSTIC_OPERATION_CODES);
const components = new Set<string>(DIAGNOSTIC_COMPONENT_CODES);
const categories = new Set<string>(DIAGNOSTIC_CATEGORY_CODES);
const messages = new Set<string>(DIAGNOSTIC_MESSAGE_CODES);

const stackNames = new Map<string, DiagnosticComponentCode>([
  ["DiagnosticsBoundary", "component.boundary"],
  ["RootLayout", "component.root"],
  ["Shell", "component.shell"],
  ["NoteScreen", "component.note"],
  ["NoteList", "component.noteList"],
  ["Editor", "component.editor"],
  ["MarkdownText", "component.markdown"],
  ["SettingsScreen", "component.settings"],
  ["LockScreen", "component.lock"],
  ["SnackbarProvider", "component.snackbar"],
  ["SketchScreen", "component.sketch"],
  ["GraphScreen", "component.graph"],
  ["TasksScreen", "component.tasks"],
  ["TrashScreen", "component.trash"],
  ["DupesScreen", "component.dupes"],
  ["FocusScreen", "component.focus"],
  ["InsightsScreen", "component.insights"],
  ["CollectionsScreen", "component.collections"],
  ["TagManagerScreen", "component.tagManager"],
  ["NewNoteScreen", "component.new"],
]);

let buffer: (DiagnosticEntry | undefined)[] = new Array(DIAGNOSTICS_CAPACITY);
let start = 0;
let count = 0;
let nextId = 1;
let lastTimestamp = 0;

function allowed(value: unknown, allowlist: ReadonlySet<string>): value is string {
  return typeof value === "string" && allowlist.has(value);
}

export function sanitizeDiagnosticSeverity(value: unknown): DiagnosticSeverity | null {
  if (!allowed(value, severities)) return null;
  return value as DiagnosticSeverity;
}

export function sanitizeDiagnosticOperation(value: unknown): DiagnosticOperationCode | null {
  if (!allowed(value, operations)) return null;
  return value as DiagnosticOperationCode;
}

export function sanitizeDiagnosticComponentCode(value: unknown): DiagnosticComponentCode {
  if (!allowed(value, components)) return "component.unknown";
  return value as DiagnosticComponentCode;
}

export function sanitizeDiagnosticCategory(value: unknown): DiagnosticCategory {
  if (!allowed(value, categories)) return "general";
  return value as DiagnosticCategory;
}

export function sanitizeDiagnosticMessage(value: unknown): DiagnosticMessageCode {
  if (!allowed(value, messages)) return "details.redacted";
  return value as DiagnosticMessageCode;
}

export function sanitizeMetadataVersion(value: unknown): string {
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value < 0) return "unknown";
    value = String(value);
  }
  if (typeof value !== "string" || value.length > 32) return "unknown";
  return /^\d{1,4}(?:\.\d{1,4}){0,3}(?:[-+][A-Za-z0-9.-]{1,16})?$/.test(value)
    ? value
    : "unknown";
}

function sanitizeOsPlatform(value: unknown): DiagnosticOsPlatform {
  return value === "android" || value === "ios" || value === "web"
    || value === "windows" || value === "macos" ? value : "unknown";
}

export function getDiagnosticMetadata(): DiagnosticMetadata {
  let appVersion: unknown;
  let sdkVersion: unknown;
  try {
    appVersion = Constants.expoConfig?.version;
    sdkVersion = Constants.expoConfig?.sdkVersion;
  } catch {
    appVersion = undefined;
    sdkVersion = undefined;
  }

  let osPlatform: unknown;
  let osVersion: unknown;
  try { osPlatform = Platform.OS; } catch { osPlatform = undefined; }
  try { osVersion = Platform.Version; } catch { osVersion = undefined; }

  return {
    app: {
      id: "rama-open-notes",
      version: sanitizeMetadataVersion(appVersion),
      sdkVersion: sanitizeMetadataVersion(sdkVersion),
    },
    os: {
      platform: sanitizeOsPlatform(osPlatform),
      version: sanitizeMetadataVersion(osVersion),
    },
  };
}

export function sanitizeComponentStack(
  value: unknown,
  fallback: DiagnosticComponentCode = "component.unknown",
): DiagnosticComponentCode[] {
  const result: DiagnosticComponentCode[] = [];
  const safeFallback = sanitizeDiagnosticComponentCode(fallback);
  try {
    const lines = typeof value === "string"
      ? value.split("\n").slice(0, 64)
      : Array.isArray(value) ? value.slice(0, 64) : [];
    for (const line of lines) {
      if (typeof line !== "string" || line.length > 512) continue;
      const name = /^\s*at\s+([A-Za-z_$][\w$]*)/.exec(line)?.[1];
      const code = name ? stackNames.get(name) : undefined;
      if (!code || result.includes(code)) continue;
      result.push(code);
      if (result.length === DIAGNOSTICS_MAX_COMPONENT_STACK) break;
    }
  } catch {
    return [safeFallback];
  }
  if (result.length === 0) return [safeFallback];
  if (safeFallback !== "component.unknown" && !result.includes(safeFallback)) result.unshift(safeFallback);
  return result.slice(0, DIAGNOSTICS_MAX_COMPONENT_STACK);
}

function sanitizeStoredStack(value: unknown): DiagnosticComponentCode[] {
  if (!Array.isArray(value)) return [];
  const result: DiagnosticComponentCode[] = [];
  for (const item of value.slice(0, DIAGNOSTICS_MAX_COMPONENT_STACK)) {
    const code = sanitizeDiagnosticComponentCode(item);
    if (code !== "component.unknown" && !result.includes(code)) result.push(code);
  }
  return result;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function readNow(): number {
  try {
    const now = Date.now();
    return Number.isFinite(now) && now >= 0 ? Math.floor(now) : 0;
  } catch {
    return 0;
  }
}

function resetBuffer(): void {
  buffer = new Array(DIAGNOSTICS_CAPACITY);
  start = 0;
  count = 0;
  nextId = 1;
  lastTimestamp = 0;
}

function prune(now: number): void {
  const cutoff = now - DIAGNOSTICS_RETENTION_MS;
  let expired = 0;
  while (expired < count) {
    const entry = buffer[(start + expired) % DIAGNOSTICS_CAPACITY];
    if (entry && entry.timestamp > cutoff) break;
    expired++;
  }
  if (expired === 0) return;
  if (expired === count) {
    resetBuffer();
    return;
  }
  start = (start + expired) % DIAGNOSTICS_CAPACITY;
  count -= expired;
}

function append(entry: DiagnosticEntry): void {
  if (count < DIAGNOSTICS_CAPACITY) {
    buffer[(start + count) % DIAGNOSTICS_CAPACITY] = entry;
    count++;
    return;
  }
  buffer[start] = entry;
  start = (start + 1) % DIAGNOSTICS_CAPACITY;
}

function cloneEntry(entry: DiagnosticEntry): DiagnosticEntry {
  return {
    ...entry,
    app: { ...entry.app },
    os: { ...entry.os },
    componentStack: [...entry.componentStack],
  };
}

export function recordDiagnostic(input: DiagnosticInput): boolean {
  try {
    if (!isPlainRecord(input)) return false;
    const severity = sanitizeDiagnosticSeverity(input.severity);
    const operation = sanitizeDiagnosticOperation(input.operation);
    if (!severity || !operation) return false;

    const now = readNow();
    prune(now);
    const timestamp = Math.max(now, lastTimestamp);
    append({
      id: nextId,
      timestamp,
      severity,
      operation,
      componentCode: sanitizeDiagnosticComponentCode(input.componentCode),
      category: sanitizeDiagnosticCategory(input.category),
      message: sanitizeDiagnosticMessage(input.message),
      componentStack: sanitizeStoredStack(input.componentStack),
      ...getDiagnosticMetadata(),
    });
    nextId++;
    lastTimestamp = timestamp;
    return true;
  } catch {
    return false;
  }
}

export function recordComponentFailure(componentCode: unknown, componentStack: unknown): boolean {
  return recordDiagnostic({
    severity: "error",
    operation: "component.render",
    componentCode: sanitizeDiagnosticComponentCode(componentCode),
    category: "render",
    message: "component.render_failed",
    componentStack: sanitizeComponentStack(componentStack, sanitizeDiagnosticComponentCode(componentCode)),
  });
}

export function snapshotDiagnostics(): DiagnosticEntry[] {
  prune(readNow());
  const snapshot: DiagnosticEntry[] = [];
  for (let index = 0; index < count; index++) {
    const entry = buffer[(start + index) % DIAGNOSTICS_CAPACITY];
    if (entry) snapshot.push(cloneEntry(entry));
  }
  return snapshot;
}

export function clearDiagnostics(): void {
  resetBuffer();
}

export function exportDiagnostics(): string {
  return JSON.stringify({
    schemaVersion: DIAGNOSTICS_EXPORT_SCHEMA_VERSION,
    entries: snapshotDiagnostics(),
  });
}
