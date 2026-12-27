const { withAndroidManifest } = require("@expo/config-plugins");

const withKeyboardOverlay = (config) => withAndroidManifest(config, (cfg) => {
  const activities = cfg.modResults.manifest.application?.[0]?.activity ?? [];
  const activity = activities.find((entry) => entry.$?.["android:name"]?.endsWith("MainActivity")) ?? activities[0];
  if (!activity) throw new Error("Unable to locate the Android main activity for keyboard layout configuration.");

  const current = activity.$["android:windowSoftInputMode"] ?? "";
  const flags = current.split("|").filter((flag) => flag && !/^adjust(?:resize|pan|nothing)$/i.test(flag));
  activity.$["android:windowSoftInputMode"] = [...flags, "adjustNothing"].join("|");
  return cfg;
});

module.exports = withKeyboardOverlay;
