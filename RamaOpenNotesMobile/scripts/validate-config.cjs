#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const ANDROID_PACKAGE = "com.ramaopennotesandroid.app";
const IOS_BUNDLE_IDENTIFIER = "com.ramaopennotes.app";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ANONYMOUS_PATTERN = /\banonymous\b/i;

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function parseJsonObject(raw, filename) {
  let value;
  try {
    value = JSON.parse(raw);
  } catch (error) {
    throw new Error(`Malformed ${filename}: ${error.message}`);
  }

  if (!isObject(value)) {
    throw new Error(`Malformed ${filename}: expected a JSON object`);
  }
  return value;
}

function checkIdentifier(errors, label, value, expected) {
  if (!isNonEmptyString(value)) {
    errors.push(`${label} is missing`);
  } else if (ANONYMOUS_PATTERN.test(value)) {
    errors.push(`${label} uses an anonymous identifier; expected ${expected}`);
  } else if (value !== expected) {
    errors.push(`${label} must be ${expected}`);
  }
}

function validateConfig({ packageJson, appJson, easJson }) {
  const pkg = parseJsonObject(packageJson, "package.json");
  const app = parseJsonObject(appJson, "app.json");
  const eas = parseJsonObject(easJson, "eas.json");
  const errors = [];
  const expo = isObject(app.expo) ? app.expo : null;

  if (!expo) {
    errors.push("app.json must contain an expo object");
  }

  if (!isNonEmptyString(pkg.version)) {
    errors.push("package.json version is missing");
  }
  if (!isNonEmptyString(expo?.version)) {
    errors.push("app.json expo.version is missing");
  } else if (isNonEmptyString(pkg.version) && pkg.version !== expo.version) {
    errors.push(`Marketing version mismatch: package.json is ${pkg.version}, app.json is ${expo.version}`);
  }

  if (isNonEmptyString(pkg.name) && ANONYMOUS_PATTERN.test(pkg.name)) {
    errors.push("package.json name uses an anonymous package identifier");
  }
  if (isNonEmptyString(expo?.owner) && ANONYMOUS_PATTERN.test(expo.owner)) {
    errors.push("app.json expo.owner uses an anonymous identifier");
  }

  if (expo) {
    checkIdentifier(
      errors,
      "Android package",
      isObject(expo.android) ? expo.android.package : undefined,
      ANDROID_PACKAGE
    );
    checkIdentifier(
      errors,
      "iOS bundle identifier",
      isObject(expo.ios) ? expo.ios.bundleIdentifier : undefined,
      IOS_BUNDLE_IDENTIFIER
    );

    const plugins = Array.isArray(expo.plugins) ? expo.plugins : [];
    const capturePluginIndex = plugins.findIndex((plugin) => plugin === "./plugins/withQuickNoteWidget.js");
    const widgetPluginIndex = plugins.findIndex((plugin) => Array.isArray(plugin) && plugin[0] === "react-native-android-widget");
    if (capturePluginIndex < 0) {
      errors.push("Inline widget capture plugin is missing from app.json");
    }
    if (widgetPluginIndex >= 0 && capturePluginIndex > widgetPluginIndex) {
      errors.push("Inline widget capture plugin must precede react-native-android-widget");
    }

    const extra = isObject(expo.extra) ? expo.extra : {};
    const easExtra = isObject(extra.eas) ? extra.eas : {};
    const projectId = easExtra.projectId;
    const updateUrl = isObject(expo.updates) ? expo.updates.url : undefined;

    if (!isNonEmptyString(projectId)) {
      errors.push("EAS project ID is missing from app.json expo.extra.eas.projectId");
    } else if (ANONYMOUS_PATTERN.test(projectId)) {
      errors.push("EAS project ID uses an anonymous identifier");
    } else if (!UUID_PATTERN.test(projectId)) {
      errors.push("EAS project ID must be a UUID");
    }

    if (!isNonEmptyString(updateUrl)) {
      errors.push("Expo update URL is missing from app.json expo.updates.url");
    } else if (isNonEmptyString(projectId) && updateUrl !== `https://u.expo.dev/${projectId}`) {
      errors.push(`Expo update URL must be https://u.expo.dev/${projectId}`);
    }
  }

  const build = eas.build;
  if (!isObject(build)) {
    errors.push("eas.json must contain a build object");
  } else {
    const preview = build.preview;
    if (!isObject(preview)) {
      errors.push("eas.json must contain a build.preview profile");
    } else {
      if (preview.distribution !== "internal") {
        errors.push("eas.json build.preview must use internal distribution");
      }
      if (preview.channel !== "preview") {
        errors.push("eas.json build.preview must use the preview update channel");
      }
    }

    const production = build.production;
    if (!isObject(production)) {
      errors.push("eas.json must contain a build.production profile");
    } else if (production.channel !== "production") {
      errors.push("eas.json build.production must use the production update channel");
    }
  }

  return errors;
}

function validateWorkflowPolicy({ workflow, dependabot }) {
  const errors = [];
  if (!/^\\s*permissions:\\s*\\r?\\n\\s+contents:\\s*read\\s*$/m.test(workflow)) {
    errors.push("GitHub Actions workflow must explicitly use contents: read permissions");
  }
  if (/^\\s*contents:\\s*write\\s*$/m.test(workflow) || /permissions:\\s*write-all/i.test(workflow)) {
    errors.push("GitHub Actions workflow must not grant repository write permissions");
  }
  if (!/persist-credentials:\\s*false/.test(workflow)) {
    errors.push("GitHub Actions checkout must not persist repository credentials");
  }
  if (!/\\bnpm ci\\b/.test(workflow) || /npm audit fix/i.test(workflow) || /\\bgit push\\b/i.test(workflow)) {
    errors.push("CI must install from the committed lockfile and must not mutate or push repository changes");
  }
  if (!/npm audit --audit-level=high/.test(workflow)) {
    errors.push("CI must run the high-severity dependency audit");
  }
  if (!/expo export --platform android/.test(workflow) || !/expo export --platform ios/.test(workflow)) {
    errors.push("CI must export both Android and iOS JavaScript bundles");
  }

  const actionRefs = [...workflow.matchAll(/^\\s*uses:\\s*([^\\s#]+)\\s*(?:#.*)?$/gm)].map((match) => match[1]);
  const requiredActions = ["actions/checkout", "actions/setup-node", "actions/upload-artifact"];
  for (const action of requiredActions) {
    const reference = actionRefs.find((value) => value.startsWith(action + "@"));
    if (!reference) {
      errors.push(`CI is missing required action ${action}`);
    } else {
      const revision = reference.slice(reference.lastIndexOf("@") + 1);
      if (!/^[0-9a-f]{40}$/i.test(revision)) {
        errors.push(`CI action ${action} must be pinned to a full commit SHA`);
      }
    }
  }
  for (const reference of actionRefs) {
    if (!reference.includes("@")) {
      errors.push(`CI action reference is not versioned: ${reference}`);
      continue;
    }
    const revision = reference.slice(reference.lastIndexOf("@") + 1);
    if (!/^[0-9a-f]{40}$/i.test(revision)) {
      errors.push(`CI action reference must use an immutable 40-character SHA: ${reference}`);
    }
  }

  if (!/package-ecosystem:\\s*npm/.test(dependabot) ||
      !/directory:\\s*\\/RamaOpenNotesMobile/.test(dependabot) ||
      !/package-ecosystem:\\s*github-actions/.test(dependabot) ||
      !/directory:\\s*\\//.test(dependabot) ||
      !/interval:\\s*weekly/.test(dependabot)) {
    errors.push("Dependabot must check npm and GitHub Actions dependencies weekly");
  }
  return errors;
}

function readFile(filename) {
  try {
    return fs.readFileSync(filename, "utf8");
  } catch (error) {
    throw new Error(`Unable to read ${filename}: ${error.message}`);
  }
}

function main() {
  const appDirectory = process.argv[2]
    ? path.resolve(process.argv[2])
    : path.resolve(__dirname, "..");

  try {
    const repositoryDirectory = path.resolve(appDirectory, "..");
    const errors = [
      ...validateConfig({
        packageJson: readFile(path.join(appDirectory, "package.json")),
        appJson: readFile(path.join(appDirectory, "app.json")),
        easJson: readFile(path.join(appDirectory, "eas.json")),
      }),
      ...validateWorkflowPolicy({
        workflow: readFile(path.join(repositoryDirectory, ".github", "workflows", "ci.yml")),
        dependabot: readFile(path.join(repositoryDirectory, ".github", "dependabot.yml")),
      }),
    ];

    if (errors.length > 0) {
      console.error(`Release configuration validation failed:\n${errors.map((error) => `- ${error}`).join("\n")}`);
      process.exitCode = 1;
      return;
    }

    console.log("Release and CI configuration validation passed.");
  } catch (error) {
    console.error(`Release configuration validation failed: ${error.message}`);
    process.exitCode = 1;
  }
}

if (require.main === module) {
  main();
}

module.exports = { validateConfig, validateWorkflowPolicy };
