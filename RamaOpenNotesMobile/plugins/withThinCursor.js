const { withAndroidStyles, withDangerousMod } = require("@expo/config-plugins");
const fs = require("node:fs/promises");
const path = require("node:path");

const CURSOR_DRAWABLE = `<?xml version="1.0" encoding="utf-8"?>
<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">
  <size android:width="1dp" />
  <solid android:color="#FFB0B0B0" />
</shape>
`;

const withThinCursor = (config) => {
  config = withAndroidStyles(config, (cfg) => {
    const styles = cfg.modResults.resources.style ?? [];
    const appTheme = styles.find((style) => style.$?.name === "AppTheme");
    if (!appTheme) throw new Error("Unable to locate AppTheme for thin cursor configuration.");

    const items = appTheme.item ?? (appTheme.item = []);
    const cursorItem = items.find((item) => item.$?.name === "android:textCursorDrawable");
    if (cursorItem) {
      cursorItem._ = "@drawable/thin_text_cursor";
    } else {
      items.push({
        $: { name: "android:textCursorDrawable" },
        _: "@drawable/thin_text_cursor",
      });
    }
    return cfg;
  });

  return withDangerousMod(config, [
    "android",
    async (cfg) => {
      const drawableDirectory = path.join(
        cfg.modRequest.platformProjectRoot,
        "app",
        "src",
        "main",
        "res",
        "drawable",
      );
      await fs.mkdir(drawableDirectory, { recursive: true });
      await fs.writeFile(path.join(drawableDirectory, "thin_text_cursor.xml"), CURSOR_DRAWABLE);
      return cfg;
    },
  ]);
};

module.exports = withThinCursor;
