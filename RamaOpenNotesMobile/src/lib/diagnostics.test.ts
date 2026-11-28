import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import type { DiagnosticEntry, DiagnosticInput } from "./diagnostics.ts";

interface TestState {
  platform: unknown;
  osVersion: unknown;
  expoConfig: unknown;
  configFails: boolean;
  platformFails: boolean;
  versionFails: boolean;
}

const state: TestState = {
  platform: "android",
  osVersion: 35,
  expoConfig: { version: "1.2.3", sdkVersion: "58.0.0" },
  configFails: false,
  platformFails: false,
  versionFails: false,
};
Reflect.set(globalThis, "__diagnosticsTestState", state);

const constantsMock = String.raw`
  const state = globalThis.__diagnosticsTestState;
  export default {
    get expoConfig() {
      if (state.configFails) throw new Error("raw config failure /Users/private/config.json");
      return state.expoConfig;
    },
  };
`;
const reactNativeMock = String.raw`
  const state = globalThis.__diagnosticsTestState;
  export const Platform = {
    get OS() {
      if (state.platformFails) throw new Error("raw platform failure");
      return state.platform;
    },
    get Version() {
      if (state.versionFails) throw new Error("raw version failure");
      return state.osVersion;
    },
  };
`;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "expo-constants") {
      return { url: `data:text/javascript,${encodeURIComponent(constantsMock)}`, shortCircuit: true };
    }
    if (specifier === "react-native") {
      return { url: `data:text/javascript,${encodeURIComponent(reactNativeMock)}`, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const {
  DIAGNOSTICS_CAPACITY,
  DIAGNOSTICS_EXPORT_SCHEMA_VERSION,
  DIAGNOSTICS_MAX_COMPONENT_STACK,
  DIAGNOSTICS_RETENTION_MS,
  clearDiagnostics,
  exportDiagnostics,
  getDiagnosticMetadata,
  recordComponentFailure,
  recordDiagnostic,
  sanitizeComponentStack,
  sanitizeDiagnosticCategory,
  sanitizeDiagnosticComponentCode,
  sanitizeDiagnosticMessage,
  sanitizeDiagnosticOperation,
  sanitizeDiagnosticSeverity,
  sanitizeMetadataVersion,
  snapshotDiagnostics,
} = await import("./diagnostics.ts");

const NOW = 1_800_000_000_000;

beforeEach(() => {
  state.platform = "android";
  state.osVersion = 35;
  state.expoConfig = { version: "1.2.3", sdkVersion: "58.0.0" };
  state.configFails = false;
  state.platformFails = false;
  state.versionFails = false;
  clearDiagnostics();
});

function record(overrides: Partial<DiagnosticInput> = {}): boolean {
  return recordDiagnostic({ severity: "info", operation: "app.general", ...overrides });
}

function onlyEntry(): DiagnosticEntry {
  const entries = snapshotDiagnostics();
  assert.equal(entries.length, 1);
  return entries[0];
}

test("allowlisted codes are preserved exactly", () => {
  assert.equal(sanitizeDiagnosticSeverity("warning"), "warning");
  assert.equal(sanitizeDiagnosticOperation("note.save"), "note.save");
  assert.equal(sanitizeDiagnosticComponentCode("component.editor"), "component.editor");
  assert.equal(sanitizeDiagnosticCategory("storage"), "storage");
  assert.equal(sanitizeDiagnosticMessage("storage.write_failed"), "storage.write_failed");
  assert.deepEqual(getDiagnosticMetadata(), {
    app: { id: "rama-open-notes", version: "1.2.3", sdkVersion: "58.0.0" },
    os: { platform: "android", version: "35" },
  });
});

test("free text and sensitive payloads are redacted rather than partially retained", () => {
  const forbidden = [
    "Private note title",
    "Private note body with personal details",
    "#private-tag",
    "private-note.md",
    "/Users/alice/Library/private-note.md",
    String.raw`C:\Users\alice\private-note.md`,
    "file:///var/mobile/private-note.md",
    "content://media/external/private-note",
    "rama://note/private-id",
    "https://example.com/private?token=secret",
    "clipboard payload: copied secret",
    "share payload: shared secret",
    "pinHash=deadbeef0123456789",
    "salt=0123456789abcdef",
    "passphrase: correct horse battery staple",
    "-----BEGIN PRIVATE KEY----- abc123 -----END PRIVATE KEY-----",
    "key=abc123 def456",
    "token=ghp_privateTokenValue",
    "Bearer privateAccessToken",
    "operation.failed /Users/alice/private-note.md",
    "component.editor at file:///private.js",
  ];

  for (const value of forbidden) {
    assert.equal(sanitizeDiagnosticSeverity(value), null);
    assert.equal(sanitizeDiagnosticOperation(value), null);
    assert.equal(sanitizeDiagnosticComponentCode(value), "component.unknown");
    assert.equal(sanitizeDiagnosticCategory(value), "general");
    assert.equal(sanitizeDiagnosticMessage(value), "details.redacted");
    assert.equal(record({
      category: value,
      message: value,
      componentCode: value,
    } as unknown as Partial<DiagnosticInput>), true);
  }

  const exported = exportDiagnostics();
  for (const value of forbidden) assert.equal(exported.includes(value), false, value);
  assert.doesNotMatch(exported, /(?:file|content|rama|https?):\/\/|[A-Za-z]:\\|\/Users\/|pinHash|passphrase|Bearer /i);
  for (const entry of snapshotDiagnostics()) {
    assert.equal(entry.category, "general");
    assert.equal(entry.message, "details.redacted");
    assert.equal(entry.componentCode, "component.unknown");
  }
});

test("entries contain only the bounded diagnostic schema and coarse metadata", () => {
  state.expoConfig = {
    name: "Private config name",
    slug: "private-slug",
    version: "2.4.0-beta.1",
    sdkVersion: "58.0.0",
    extra: { token: "private-config-token" },
  };
  state.platform = "ios";
  state.osVersion = "18.6.2";
  assert.equal(record({
    severity: "error",
    operation: "note.save",
    componentCode: "component.editor",
    category: "notes",
    message: "operation.failed",
    componentStack: ["component.editor", "component.root"],
  }), true);

  const entry = onlyEntry();
  assert.deepEqual(Object.keys(entry).sort(), [
    "app", "category", "componentCode", "componentStack", "id", "message",
    "operation", "os", "severity", "timestamp",
  ]);
  assert.deepEqual(entry.app, { id: "rama-open-notes", version: "2.4.0-beta.1", sdkVersion: "58.0.0" });
  assert.deepEqual(entry.os, { platform: "ios", version: "18.6.2" });
  assert.deepEqual(entry.componentStack, ["component.editor", "component.root"]);
  assert.doesNotMatch(exportDiagnostics(), /Private config name|private-slug|private-config-token/);
});

test("extra note, file, secret, error, and serialization fields are never read or stored", () => {
  let reads = 0;
  const input: Record<string, unknown> = {
    severity: "error",
    operation: "note.save",
  };
  for (const key of [
    "title", "body", "tags", "filename", "uri", "path", "clipboard", "sharePayload",
    "pinHash", "salt", "passphrase", "key", "token", "error", "toJSON",
  ]) {
    Object.defineProperty(input, key, {
      get() { reads++; return `private-${key}`; },
    });
  }

  assert.equal(recordDiagnostic(input as unknown as DiagnosticInput), true);
  assert.equal(reads, 0);
  assert.deepEqual(Object.keys(onlyEntry()).sort(), [
    "app", "category", "componentCode", "componentStack", "id", "message",
    "operation", "os", "severity", "timestamp",
  ]);
  assert.doesNotMatch(exportDiagnostics(), /private-/);
});

test("metadata versions reject paths, URIs, secrets, objects, and oversized values", () => {
  let objectReads = 0;
  const hostile = { toString() { objectReads++; return "1.2.3"; } };
  for (const value of [
    undefined, null, "", -1, NaN, Infinity, {}, hostile,
    "1.2.3/Users/private/file", "file:///private/version", "https://private.example",
    "1.2.3 token=secret", "1".repeat(33), "1.2.3.4.5", "1e21",
  ]) {
    assert.equal(sanitizeMetadataVersion(value), "unknown");
  }
  assert.equal(objectReads, 0);
  assert.equal(sanitizeMetadataVersion(0), "0");
  assert.equal(sanitizeMetadataVersion("18.6.2"), "18.6.2");
  assert.equal(sanitizeMetadataVersion("2.0.0+build.7"), "2.0.0+build.7");
});

test("unavailable or hostile native metadata fails closed without raw errors", () => {
  state.expoConfig = { version: "1.2.3/private", sdkVersion: "token=private" };
  state.platform = "ios; token=private";
  state.osVersion = { secret: "private-os-version" };
  assert.equal(record(), true);
  assert.deepEqual(onlyEntry().app, { id: "rama-open-notes", version: "unknown", sdkVersion: "unknown" });
  assert.deepEqual(onlyEntry().os, { platform: "unknown", version: "unknown" });

  clearDiagnostics();
  state.configFails = true;
  state.platformFails = true;
  state.versionFails = true;
  assert.equal(record(), true);
  assert.deepEqual(getDiagnosticMetadata(), {
    app: { id: "rama-open-notes", version: "unknown", sdkVersion: "unknown" },
    os: { platform: "unknown", version: "unknown" },
  });
  assert.doesNotMatch(exportDiagnostics(), /raw config failure|raw platform failure|raw version failure|\/Users\//);
});

test("raw errors and hostile objects are never inspected or serialized", () => {
  let reads = 0;
  const rawError = new Error("private note body pinHash=secret");
  Object.defineProperties(rawError, {
    message: { get() { reads++; return "private message"; } },
    stack: { get() { reads++; return "file:///private/stack"; } },
    title: { get() { reads++; return "private title"; } },
  });
  assert.equal(recordDiagnostic(rawError as unknown as DiagnosticInput), false);
  assert.equal(reads, 0);

  let hostileReads = 0;
  const hostile = new Proxy({}, {
    get() { hostileReads++; throw new Error("private getter"); },
    getPrototypeOf() { hostileReads++; throw new Error("private prototype"); },
  });
  assert.equal(recordDiagnostic(hostile as unknown as DiagnosticInput), false);
  assert.equal(hostileReads, 1);

  assert.equal(record({
    category: rawError,
    message: rawError,
    componentCode: rawError,
  } as unknown as Partial<DiagnosticInput>), true);
  assert.equal(onlyEntry().message, "details.redacted");
  assert.equal(onlyEntry().category, "general");
  assert.equal(reads, 0);
  assert.doesNotMatch(exportDiagnostics(), /private note body|private message|private title|pinHash|file:\/\//);
});

test("malformed records and invalid required codes fail safely", () => {
  assert.equal(record(), true);
  for (const value of [
    undefined, null, "", 7, true, [], new Date(), new Error("raw"),
    {}, { severity: "info" }, { operation: "note.save" },
    { severity: "INFO", operation: "note.save" },
    { severity: "info", operation: "note.save token=private" },
    { severity: {}, operation: "note.save" },
  ]) {
    assert.equal(recordDiagnostic(value as unknown as DiagnosticInput), false);
    assert.equal(snapshotDiagnostics().length, 1);
  }
});

test("malformed optional fields and component stacks fall back to safe codes", () => {
  assert.equal(record({
    componentStack: ["component.editor", "file:///private/stack", null, "component.unknown"],
  } as unknown as Partial<DiagnosticInput>), true);
  assert.deepEqual(onlyEntry().componentStack, ["component.editor"]);

  clearDiagnostics();
  assert.equal(record({ componentStack: "at Editor (/private/stack)" } as unknown as Partial<DiagnosticInput>), true);
  assert.deepEqual(onlyEntry().componentStack, []);
});

test("component stacks retain only known component codes and never source locations", () => {
  const rawStack = [
    "Error: private note body at /Users/alice/private.md",
    "    at NoteScreen (/Users/alice/src/app/note/[id].tsx:10:2)",
    "    at Editor (file:///private/editor.js:20:4)",
    "    at SecretPassphrase (/private/passphrase.js:1:1)",
    "    at NoteScreen (content://private/note)",
    "    at RootLayout (https://private.example/root.js)",
    "    at render (C:\\private\\render.js:3:1)",
  ].join("\n");
  assert.deepEqual(sanitizeComponentStack(rawStack), [
    "component.note", "component.editor", "component.root",
  ]);
  assert.deepEqual(sanitizeComponentStack(rawStack, "component.shell"), [
    "component.shell", "component.note", "component.editor", "component.root",
  ]);
  assert.deepEqual(sanitizeComponentStack(new Error("raw stack")), ["component.unknown"]);
  assert.doesNotMatch(JSON.stringify(sanitizeComponentStack(rawStack)), /private|Users|file:|content:|https?:|\\/i);
});

test("component stacks are deduplicated and bounded", () => {
  const names = [
    "NoteScreen", "Editor", "RootLayout", "Shell", "MarkdownText", "SettingsScreen",
    "LockScreen", "SnackbarProvider", "SketchScreen", "GraphScreen", "TasksScreen",
  ];
  const lines = Array.from({ length: 100 }, (_, index) =>
    `at ${names[index % names.length]} (/private/${index}.tsx:1:1)`);
  const stack = sanitizeComponentStack(lines, "component.note");
  assert.equal(stack.length, DIAGNOSTICS_MAX_COMPONENT_STACK);
  assert.equal(stack[0], "component.note");
  assert.equal(new Set(stack).size, stack.length);
  assert.equal(sanitizeComponentStack(["at Unknown (/private.tsx)"], "component.editor")[0], "component.editor");
});

test("component failure recording sanitizes category, message, code, and stack", () => {
  assert.equal(recordComponentFailure("component.note token=private", [
    "at NoteScreen (/Users/alice/private.md:1:1)",
    "at Editor (file:///private/editor.js:2:1)",
  ]), true);
  const entry = onlyEntry();
  assert.equal(entry.severity, "error");
  assert.equal(entry.operation, "component.render");
  assert.equal(entry.category, "render");
  assert.equal(entry.message, "component.render_failed");
  assert.equal(entry.componentCode, "component.unknown");
  assert.deepEqual(entry.componentStack, ["component.note", "component.editor"]);
  assert.doesNotMatch(exportDiagnostics(), /private|Users|file:|token=/i);
});

test("the ring buffer wraps, retains the newest records, and orders oldest to newest", (t) => {
  let now = NOW;
  t.mock.method(Date, "now", () => now);
  const total = DIAGNOSTICS_CAPACITY * 2 + 7;
  for (let index = 0; index < total; index++) {
    assert.equal(record({ operation: index % 2 === 0 ? "app.general" : "note.save" }), true);
    now++;
  }

  const entries = snapshotDiagnostics();
  assert.equal(entries.length, DIAGNOSTICS_CAPACITY);
  assert.equal(entries[0].id, total - DIAGNOSTICS_CAPACITY + 1);
  assert.equal(entries[0].operation, "note.save");
  assert.equal(entries[entries.length - 1].id, total);
  assert.equal(entries[entries.length - 1].operation, "app.general");
  for (let index = 1; index < entries.length; index++) {
    assert.ok(entries[index - 1].id < entries[index].id);
    assert.ok(entries[index - 1].timestamp <= entries[index].timestamp);
  }
});

test("equal and backward clock timestamps preserve insertion order", (t) => {
  let now = NOW;
  t.mock.method(Date, "now", () => now);
  record();
  record();
  now -= 1000;
  record();
  const entries = snapshotDiagnostics();
  assert.deepEqual(entries.map((entry) => entry.id), [1, 2, 3]);
  assert.deepEqual(entries.map((entry) => entry.timestamp), [NOW, NOW, NOW]);
});

test("retention expires records at the boundary", (t) => {
  let now = NOW;
  t.mock.method(Date, "now", () => now);
  record();
  now = NOW + DIAGNOSTICS_RETENTION_MS - 1;
  assert.equal(snapshotDiagnostics().length, 1);
  now = NOW + DIAGNOSTICS_RETENTION_MS;
  assert.deepEqual(snapshotDiagnostics(), []);
  assert.deepEqual(JSON.parse(exportDiagnostics()), {
    schemaVersion: DIAGNOSTICS_EXPORT_SCHEMA_VERSION,
    entries: [],
  });
});

test("snapshots are defensive copies and cannot mutate the buffer", () => {
  record({
    message: "operation.completed",
    componentStack: ["component.editor", "component.root"],
  });
  const snapshot = snapshotDiagnostics();
  Reflect.set(snapshot[0], "message", "raw private message");
  Reflect.set(snapshot[0].app, "version", "/Users/private/version");
  (snapshot[0].componentStack as string[]).push("file:///private/stack");
  snapshot.push({} as DiagnosticEntry);

  const fresh = snapshotDiagnostics();
  assert.equal(fresh.length, 1);
  assert.equal(fresh[0].message, "operation.completed");
  assert.equal(fresh[0].app.version, "1.2.3");
  assert.deepEqual(fresh[0].componentStack, ["component.editor", "component.root"]);
});

test("clear empties the buffer and export without mutating earlier snapshots", () => {
  record();
  const previous = snapshotDiagnostics();
  const exported = exportDiagnostics();
  assert.deepEqual(JSON.parse(exported), {
    schemaVersion: DIAGNOSTICS_EXPORT_SCHEMA_VERSION,
    entries: previous,
  });
  assert.equal(exportDiagnostics(), exported);

  clearDiagnostics();
  assert.deepEqual(snapshotDiagnostics(), []);
  assert.deepEqual(JSON.parse(exportDiagnostics()), {
    schemaVersion: DIAGNOSTICS_EXPORT_SCHEMA_VERSION,
    entries: [],
  });
  assert.equal(previous.length, 1);
  record();
  assert.equal(onlyEntry().id, 1);
});

test("JSON export is deterministic, bounded, and free of raw payloads", (t) => {
  let now = NOW;
  t.mock.method(Date, "now", () => now);
  for (let index = 0; index < DIAGNOSTICS_CAPACITY; index++) {
    record({
      severity: "error",
      operation: "component.render",
      componentCode: "component.editor",
      category: "render",
      message: "component.render_failed",
      componentStack: [
        "component.editor", "component.root", "component.shell", "component.note",
        "component.markdown", "component.noteList", "component.settings", "component.lock",
      ],
    });
    now++;
  }
  const exported = exportDiagnostics();
  assert.equal(exportDiagnostics(), exported);
  assert.equal(JSON.parse(exported).entries.length, DIAGNOSTICS_CAPACITY);
  assert.ok(Buffer.byteLength(exported) < 128 * 1024);
  assert.doesNotMatch(exported, /private|secret|token|pinHash|passphrase|file:|content:|https?:\/\/|\/Users\//i);
});
