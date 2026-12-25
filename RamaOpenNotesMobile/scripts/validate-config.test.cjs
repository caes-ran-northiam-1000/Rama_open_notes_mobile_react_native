const test = require("node:test");
const assert = require("node:assert/strict");
const { validateConfig, validateWorkflowPolicy } = require("./validate-config.cjs");
const PROJECT_ID = "3579f656-7d20-4911-8cb9-ed0c97bc1829";

function fixtures() {
  return {
    packageJson: JSON.stringify({ name: "ramaopennotesmobile", version: "1.1.1" }),
    appJson: JSON.stringify({ expo: {
      version: "1.1.1",
      android: { package: "com.ramaopennotesandroid.app" },
      ios: { bundleIdentifier: "com.ramaopennotes.app" },
      plugins: ["./plugins/withQuickNoteWidget.js"],
      updates: { url: "https://u.expo.dev/" + PROJECT_ID },
      extra: { eas: { projectId: PROJECT_ID } },
    } }),
    easJson: JSON.stringify({ build: {
      preview: { distribution: "internal", channel: "preview" },
      production: { channel: "production" },
    } }),
  };
}

test("valid release configuration passes", () => {
  assert.deepEqual(validateConfig(fixtures()), []);
});

test("marketing version mismatch is detected", () => {
  const input = fixtures();
  input.packageJson = JSON.stringify({ name: "ramaopennotesmobile", version: "2.0.0" });
  assert.ok(validateConfig(input).some((error) => error.includes("Marketing version mismatch")));
});

test("platform identifiers are checked against the app identity", () => {
  const input = fixtures();
  const app = JSON.parse(input.appJson);
  app.expo.android.package = "com.example.notes";
  app.expo.ios.bundleIdentifier = "com.example.notes";
  input.appJson = JSON.stringify(app);
  const errors = validateConfig(input);
  assert.ok(errors.some((error) => error.includes("Android package must be")));
  assert.ok(errors.some((error) => error.includes("iOS bundle identifier must be")));
});

test("EAS project IDs and update URLs must be valid and consistent", () => {
  const input = fixtures();
  const app = JSON.parse(input.appJson);
  app.expo.extra.eas.projectId = "not-a-uuid";
  app.expo.updates.url = "https://u.expo.dev/wrong-project";
  input.appJson = JSON.stringify(app);
  const errors = validateConfig(input);
  assert.ok(errors.some((error) => error.includes("EAS project ID must be a UUID")));
  assert.ok(errors.some((error) => error.includes("Expo update URL must be")));
});

test("preview and production channels are enforced", () => {
  const input = fixtures();
  const eas = JSON.parse(input.easJson);
  eas.build.preview.channel = "production";
  eas.build.production.channel = "preview";
  input.easJson = JSON.stringify(eas);
  const errors = validateConfig(input);
  assert.ok(errors.some((error) => error.includes("build.preview must use the preview update channel")));
  assert.ok(errors.some((error) => error.includes("build.production must use the production update channel")));
});

test("quick capture widget configuration is required", () => {
  const input = fixtures();
  const app = JSON.parse(input.appJson);
  app.expo.plugins = [];
  input.appJson = JSON.stringify(app);
  assert.ok(validateConfig(input).some((error) => error.includes("Inline widget capture plugin is missing")));
});

const WORKFLOW_FIXTURE = `name: CI
on:
  push:
permissions:
  contents: read
jobs:
  verify:
    steps:
      - name: Check out source
        uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4
        with:
          persist-credentials: false
      - name: Set up Node.js
        uses: actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020 # v4
      - name: Install dependencies
        run: npm ci
      - name: Audit dependencies
        run: npm audit --audit-level=high
      - name: Bundle Android
        run: npx expo export --platform android
      - name: Bundle iOS
        run: npx expo export --platform ios
      - name: Upload audit artifact
        uses: actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02 # v4
`;
const DEPENDABOT_FIXTURE = `version: 2
updates:
  - package-ecosystem: npm
    directory: /RamaOpenNotesMobile
    schedule:
      interval: weekly
  - package-ecosystem: github-actions
    directory: /
    schedule:
      interval: weekly
`;

test("CI policy requires read-only permissions, immutable actions, audits and both platform exports", () => {
  assert.deepEqual(validateWorkflowPolicy({ workflow: WORKFLOW_FIXTURE, dependabot: DEPENDABOT_FIXTURE }), []);
});

test("CI policy rejects write access, persisted credentials, mutable actions and lockfile mutation", () => {
  const unsafe = WORKFLOW_FIXTURE
    .replace("contents: read", "contents: write")
    .replace("persist-credentials: false", "persist-credentials: true")
    .replace("npm ci", "npm install")
    .replace("actions/checkout@11d5960a326750d5838078e36cf38b85af677262", "actions/checkout@v4")
    .replace("npx expo export --platform ios", "npm audit fix");
  const errors = validateWorkflowPolicy({ workflow: unsafe, dependabot: DEPENDABOT_FIXTURE });
  assert.ok(errors.some((error) => error.includes("contents: read")));
  assert.ok(errors.some((error) => error.includes("repository write")));
  assert.ok(errors.some((error) => error.includes("persist repository credentials")));
  assert.ok(errors.some((error) => error.includes("committed lockfile")));
  assert.ok(errors.some((error) => error.includes("full commit SHA")));
  assert.ok(errors.some((error) => error.includes("both Android and iOS")));
});

test("CI policy requires weekly npm and GitHub Actions Dependabot updates", () => {
  const errors = validateWorkflowPolicy({ workflow: WORKFLOW_FIXTURE, dependabot: "version: 2\nupdates: []\n" });
  assert.ok(errors.some((error) => error.includes("Dependabot must check npm and GitHub Actions dependencies weekly")));
});
