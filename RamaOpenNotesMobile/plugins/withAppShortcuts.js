const { withAndroidManifest, withStringsXml, withDangerousMod } = require("@expo/config-plugins");

/** Adds Android app shortcuts (long-press launcher icon) pointing at rama-notes:// deep links. */
const SHORTCUTS = [
  ["new-note", "shortcut_new_note", "New note", "rama-notes://new"],
  ["tasks", "shortcut_tasks", "Tasks", "rama-notes://tasks"],
  ["sketch", "shortcut_sketch", "Sketch", "rama-notes://sketch"],
  ["settings", "shortcut_settings", "Settings", "rama-notes://settings"],
];

function shortcutsXml(pkg) {
  return `<?xml version="1.0" encoding="utf-8"?>
<shortcuts xmlns:android="http://schemas.android.com/apk/res/android">
${SHORTCUTS.map(([id, strKey, , uri]) => `  <shortcut
    android:shortcutId="${id}"
    android:enabled="true"
    android:icon="@mipmap/ic_launcher"
    android:shortcutShortLabel="@string/app_name"
    android:shortcutLongLabel="@string/${strKey}">
    <intent
      android:action="android.intent.action.VIEW"
      android:targetPackage="${pkg}"
      android:targetClass="${pkg}.MainActivity"
      android:data="${uri}" />
  </shortcut>`).join("\n")}
</shortcuts>
`;
}

const withAppShortcuts = (config) => {
  const pkg = config.android?.package || "com.anonymous.ramaopennotes";
  config = withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults.manifest.application?.[0];
    const activity = app?.activity?.[0];
    if (activity) {
      activity["meta-data"] = activity["meta-data"] ?? [];
      const has = activity["meta-data"].some((m) => m.$?.["android:name"] === "android.app.shortcuts");
      if (!has) activity["meta-data"].push({ $: { "android:name": "android.app.shortcuts", "android:resource": "@xml/shortcuts" } });
    }
    return cfg;
  });
  config = withStringsXml(config, (cfg) => {
    const res = cfg.modResults.resources;
    res.string = res.string ?? [];
    for (const [, strKey, label] of SHORTCUTS) {
      if (!res.string.some((x) => x.$?.name === strKey)) {
        res.string.push({ $: { name: strKey, translatable: "false" }, _: label });
      }
    }
    return cfg;
  });
  config = withDangerousMod(config, ["android", async (cfg) => {
    const fs = require("fs"); const path = require("path");
    const dir = path.join(cfg.modRequest.platformProjectRoot, "app/src/main/res/xml");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "shortcuts.xml"), shortcutsXml(pkg));
    return cfg;
  }]);
  return config;
};
module.exports = withAppShortcuts;
