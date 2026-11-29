const { withAndroidManifest, withStringsXml, withDangerousMod } = require("@expo/config-plugins");

const WIDGET_CLASS = "QuickNoteWidget";
const WIDGET_LAYOUT = "rama_quick_note_widget";
const CAPTURE_ACTION_SUFFIX = ".WIDGET_CAPTURE";
// Captured text travels inside a rama-notes:// URI, so keep it well under
// practical intent/URI length limits on all OEMs.
const CAPTURE_LIMIT = 4000;

const STRINGS = {
  widget_capture_title: "Rama Quick Note",
  widget_capture_hint: "Write a note…",
  widget_capture_save: "Save note",
  widget_action_new: "New",
  widget_action_journal: "Journal",
  widget_action_sketch: "Sketch",
  widget_action_settings: "Settings",
  widget_capture_open_failed: "Unable to open Rama Open Notes",
  widget_quicknotewidget_description: "Capture a note or open quick actions",
};

function javaSource(pkg) {
  return `package ${pkg}.widget;

import ${pkg}.R;
import android.content.ActivityNotFoundException;
import android.app.PendingIntent;
import android.app.RemoteInput;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.widget.RemoteViews;
import android.widget.Toast;

public class ${WIDGET_CLASS} extends AppWidgetProvider {
    private static final String ACTION_CAPTURE = "${pkg}${CAPTURE_ACTION_SUFFIX}";
    private static final String EXTRA_CAPTURE_TEXT = "${pkg}.WIDGET_CAPTURE_TEXT";
    private static final int MAX_CAPTURE_LENGTH = ${CAPTURE_LIMIT};

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] appWidgetIds) {
        super.onUpdate(context, manager, appWidgetIds);
        for (int appWidgetId : appWidgetIds) {
            updateWidget(context, manager, appWidgetId);
        }
    }

    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int appWidgetId, Bundle newOptions) {
        super.onAppWidgetOptionsChanged(context, manager, appWidgetId, newOptions);
        updateWidget(context, manager, appWidgetId);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (ACTION_CAPTURE.equals(intent.getAction())) {
            captureNote(context, manager(context), intent);
        }
    }

    private AppWidgetManager manager(Context context) {
        return AppWidgetManager.getInstance(context);
    }

    private void updateWidget(Context context, AppWidgetManager manager, int appWidgetId) {
        RemoteViews views = buildViews(context, appWidgetId);
        manager.updateAppWidget(appWidgetId, views);
    }

    private RemoteViews buildViews(Context context, int appWidgetId) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.${WIDGET_LAYOUT});
        views.setImageViewResource(R.id.quick_note_icon, R.mipmap.ic_launcher);
        views.setTextColor(R.id.quick_note_action_new, 0xFF0F172A);
        views.setTextColor(R.id.quick_note_action_journal, 0xFF0F172A);
        views.setTextColor(R.id.quick_note_action_sketch, 0xFF0F172A);
        views.setTextColor(R.id.quick_note_action_settings, 0xFF0F172A);

        RemoteInput input = new RemoteInput.Builder(EXTRA_CAPTURE_TEXT)
            .setLabel(context.getString(R.string.widget_capture_hint))
            .setAllowFreeFormInput(true)
            .build();
        Intent captureIntent = new Intent(context, ${WIDGET_CLASS}.class)
            .setAction(ACTION_CAPTURE)
            .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId);
        PendingIntent capture = PendingIntent.getBroadcast(
            context,
            10_000 + appWidgetId,
            captureIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_MUTABLE
        );
        Intent fillIn = new Intent();
        RemoteInput.addResultsToIntent(new RemoteInput[] { input }, fillIn, null);
        views.setOnClickFillInIntent(R.id.quick_note_text, fillIn);
        views.setOnClickPendingIntent(R.id.quick_note_save, capture);
        views.setOnClickPendingIntent(R.id.quick_note_action_new, openPendingIntent(context, appWidgetId, 20_000, "rama-notes://new"));
        views.setOnClickPendingIntent(R.id.quick_note_action_journal, openPendingIntent(context, appWidgetId, 21_000, "rama-notes://new?folder=Journal"));
        views.setOnClickPendingIntent(R.id.quick_note_action_sketch, openPendingIntent(context, appWidgetId, 22_000, "rama-notes://sketch"));
        views.setOnClickPendingIntent(R.id.quick_note_action_settings, openPendingIntent(context, appWidgetId, 23_000, "rama-notes://settings"));
        return views;
    }

    private PendingIntent openPendingIntent(Context context, int appWidgetId, int requestOffset, String uri) {
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(uri));
        intent.setPackage(context.getPackageName());
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(
            context,
            requestOffset + appWidgetId,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private void captureNote(Context context, AppWidgetManager manager, Intent intent) {
        Bundle results = RemoteInput.getResultsFromIntent(intent);
        CharSequence raw = results == null ? null : results.getCharSequence(EXTRA_CAPTURE_TEXT);
        if (raw == null) raw = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
        if (raw == null) return;

        String text = raw.toString().trim();
        if (text.isEmpty()) return;
        if (text.length() > MAX_CAPTURE_LENGTH) text = text.substring(0, MAX_CAPTURE_LENGTH);

        Intent launch = new Intent(Intent.ACTION_VIEW, Uri.parse("rama-notes://new?body=" + Uri.encode(text)));
        launch.setPackage(context.getPackageName());
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        try {
            context.startActivity(launch);
        } catch (ActivityNotFoundException error) {
            Toast.makeText(context, R.string.widget_capture_open_failed, Toast.LENGTH_SHORT).show();
            return;
        } catch (SecurityException error) {
            Toast.makeText(context, R.string.widget_capture_open_failed, Toast.LENGTH_SHORT).show();
            return;
        }

        int appWidgetId = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        if (appWidgetId != AppWidgetManager.INVALID_APPWIDGET_ID) {
            RemoteViews views = buildViews(context, appWidgetId);
            views.setTextViewText(R.id.quick_note_text, "");
            manager.updateAppWidget(appWidgetId, views);
        }
    }
}
`;
}

function layoutXml() {
  return `<?xml version="1.0" encoding="utf-8"?>
<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:background="@drawable/rama_widget_background"
    android:orientation="vertical"
    android:padding="12dp">

    <LinearLayout
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:gravity="center_vertical"
        android:orientation="horizontal">

        <ImageView
            android:id="@+id/quick_note_icon"
            android:layout_width="24dp"
            android:layout_height="24dp"
            android:contentDescription="@string/app_name" />

        <TextView
            android:layout_width="0dp"
            android:layout_height="wrap_content"
            android:layout_marginStart="8dp"
            android:layout_weight="1"
            android:text="@string/widget_capture_title"
            android:textColor="#0F172A"
            android:textSize="14sp"
            android:textStyle="bold" />
    </LinearLayout>

    <EditText
        android:id="@+id/quick_note_text"
        android:layout_width="match_parent"
        android:layout_height="0dp"
        android:layout_marginTop="8dp"
        android:layout_weight="1"
        android:background="@drawable/rama_widget_input_background"
        android:contentDescription="@string/widget_capture_hint"
        android:gravity="top|start"
        android:hint="@string/widget_capture_hint"
        android:imeOptions="actionDone"
        android:inputType="textCapSentences|textMultiLine"
        android:maxLength="${CAPTURE_LIMIT}"
        android:maxLines="6"
        android:minHeight="48dp"
        android:minLines="2"
        android:padding="10dp"
        android:textColor="#0F172A"
        android:textColorHint="#64748B"
        android:textSize="14sp" />

    <LinearLayout
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:layout_marginTop="8dp"
        android:orientation="horizontal">

        <TextView
            android:id="@+id/quick_note_action_new"
            style="@style/RamaWidgetAction"
            android:layout_weight="1"
            android:text="@string/widget_action_new" />

        <TextView
            android:id="@+id/quick_note_action_journal"
            style="@style/RamaWidgetAction"
            android:layout_weight="1"
            android:text="@string/widget_action_journal" />

        <TextView
            android:id="@+id/quick_note_action_sketch"
            style="@style/RamaWidgetAction"
            android:layout_weight="1"
            android:text="@string/widget_action_sketch" />

        <TextView
            android:id="@+id/quick_note_action_settings"
            style="@style/RamaWidgetAction"
            android:layout_weight="1"
            android:text="@string/widget_action_settings" />
    </LinearLayout>

    <TextView
        android:id="@+id/quick_note_save"
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:layout_marginTop="8dp"
        android:background="@drawable/rama_widget_save_background"
        android:clickable="true"
        android:contentDescription="@string/widget_capture_save"
        android:focusable="true"
        android:gravity="center"
        android:padding="10dp"
        android:text="@string/widget_capture_save"
        android:textAllCaps="false"
        android:textColor="#FFFFFF"
        android:textSize="14sp"
        android:textStyle="bold" />
</LinearLayout>
`;
}

function providerXml() {
  return `<?xml version="1.0" encoding="utf-8"?>
<appwidget-provider xmlns:android="http://schemas.android.com/apk/res/android"
    android:description="@string/widget_quicknotewidget_description"
    android:initialLayout="@layout/${WIDGET_LAYOUT}"
    android:minHeight="180dp"
    android:minWidth="250dp"
    android:resizeMode="horizontal|vertical"
    android:targetCellHeight="3"
    android:targetCellWidth="3"
    android:updatePeriodMillis="0"
    android:widgetCategory="home_screen" />
`;
}

function stylesXml() {
  return `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="RamaWidgetAction" parent="@android:style/Widget.Material.Button.Borderless">
        <item name="android:layout_width">0dp</item>
        <item name="android:layout_height">wrap_content</item>
        <item name="android:layout_margin">3dp</item>
        <item name="android:background">@drawable/rama_widget_action_background</item>
        <item name="android:clickable">true</item>
        <item name="android:focusable">true</item>
        <item name="android:gravity">center</item>
        <item name="android:padding">8dp</item>
        <item name="android:textAllCaps">false</item>
        <item name="android:textSize">12sp</item>
    </style>
</resources>
`;
}

function shapeXml(color, stroke) {
  return `<?xml version="1.0" encoding="utf-8"?>
<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">
    <solid android:color="${color}" />
    <stroke android:width="1dp" android:color="${stroke}" />
    <corners android:radius="14dp" />
</shape>
`;
}

function writeFile(filename, contents) {
  require("node:fs").mkdirSync(require("node:path").dirname(filename), { recursive: true });
  require("node:fs").writeFileSync(filename, contents);
}

const withQuickNoteWidget = (config) => {
  const pkg = config.android?.package;
  if (!pkg) throw new Error("withQuickNoteWidget requires expo.android.package");

  config = withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults.manifest.application?.[0];
    const name = `.widget.${WIDGET_CLASS}`;
    let receiver = app?.receiver?.find((item) => item.$?.["android:name"] === name);
    if (!receiver) {
      app.receiver = app.receiver || [];
      receiver = {
        $: {
          "android:name": name,
          "android:enabled": "true",
          "android:exported": "true",
          "android:label": "@string/widget_capture_title",
        },
        "intent-filter": [
          { action: [{ $: { "android:name": "android.appwidget.action.APPWIDGET_UPDATE" } }] },
        ],
        "meta-data": [{ $: { "android:name": "android.appwidget.provider", "android:resource": "@xml/widgetprovider_quicknotewidget" } }],
      };
      app.receiver.push(receiver);
    }
    receiver["intent-filter"] = receiver["intent-filter"] ?? [];
    const action = `${pkg}${CAPTURE_ACTION_SUFFIX}`;
    const hasAction = receiver["intent-filter"].some((filter) =>
      filter.action?.some((item) => item.$?.["android:name"] === action)
    );
    if (!hasAction) {
      receiver["intent-filter"].push({ action: [{ $: { "android:name": action } }] });
    }
    return cfg;
  });

  config = withStringsXml(config, (cfg) => {
    const resources = cfg.modResults.resources;
    resources.string = resources.string ?? [];
    for (const [name, value] of Object.entries(STRINGS)) {
      if (!resources.string.some((item) => item.$?.name === name)) {
        resources.string.push({ $: { name, translatable: "false" }, _: value });
      }
    }
    return cfg;
  });

  config = withDangerousMod(config, ["android", async (cfg) => {
    const root = cfg.modRequest.platformProjectRoot;
    const main = require("node:path").join(root, "app/src/main");
    const javaDir = require("node:path").join(main, "java", ...pkg.split("."), "widget");
    const res = require("node:path").join(main, "res");
    writeFile(require("node:path").join(javaDir, `${WIDGET_CLASS}.java`), javaSource(pkg));
    writeFile(require("node:path").join(res, "layout", `${WIDGET_LAYOUT}.xml`), layoutXml());
    writeFile(require("node:path").join(res, "xml", "widgetprovider_quicknotewidget.xml"), providerXml());
    writeFile(require("node:path").join(res, "values", "rama_widget_styles.xml"), stylesXml());
    writeFile(require("node:path").join(res, "drawable", "rama_widget_background.xml"), shapeXml("#F8FAFC", "#CBD5E1"));
    writeFile(require("node:path").join(res, "drawable", "rama_widget_input_background.xml"), shapeXml("#FFFFFF", "#CBD5E1"));
    writeFile(require("node:path").join(res, "drawable", "rama_widget_action_background.xml"), shapeXml("#E2E8F0", "#CBD5E1"));
    writeFile(require("node:path").join(res, "drawable", "rama_widget_save_background.xml"), shapeXml("#3B5BDB", "#3B5BDB"));
    return cfg;
  }]);

  return config;
};

module.exports = withQuickNoteWidget;
module.exports.javaSource = javaSource;
module.exports.layoutXml = layoutXml;
module.exports.providerXml = providerXml;
