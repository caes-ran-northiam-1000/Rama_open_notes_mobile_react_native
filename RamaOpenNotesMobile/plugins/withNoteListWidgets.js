const { withAndroidManifest, withStringsXml, withDangerousMod } = require("@expo/config-plugins");

const RECENT_WIDGET_CLASS = "RecentNotesWidget";
const PINNED_WIDGET_CLASS = "PinnedNotesWidget";
const RECENT_WIDGET_LAYOUT = "rama_recent_notes_widget";
const PINNED_WIDGET_LAYOUT = "rama_pinned_notes_widget";

const STRINGS = {
  widget_recent_title: "Recent Notes",
  widget_pinned_title: "Pinned Notes",
  widget_no_notes: "No notes yet",
  widget_open_note: "Open note",
  widget_quicknotewidget_description: "Capture a note or open quick actions",
  widget_recentnotewidget_description: "View your most recent notes",
  widget_pinnednotewidget_description: "View your pinned notes",
};

function javaSource(pkg, className, layoutName, widgetType) {
  const titleKey = widgetType === "recent" ? "widget_recent_title" : "widget_pinned_title";
  return `package ${pkg}.widget;

import ${pkg}.R;
import android.content.ActivityNotFoundException;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.widget.RemoteViews;
import android.widget.Toast;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.File;
import java.io.FileInputStream;
import java.nio.charset.StandardCharsets;

public class ${className} extends AppWidgetProvider {
    private static final String ACTION_OPEN_NOTE = "${pkg}.OPEN_NOTE";
    private static final String EXTRA_NOTE_ID = "${pkg}.NOTE_ID";
    private static final String WIDGET_DATA_FILE = "widget_data.json";

    private JSONArray readNotes(Context context, String key) {
        try {
            File f = new File(context.getFilesDir(), WIDGET_DATA_FILE);
            if (!f.exists()) f = new File(context.getFilesDir().getParentFile(), "files/" + WIDGET_DATA_FILE);
            if (!f.exists()) return new JSONArray();
            byte[] buf = new byte[(int) f.length()];
            try (FileInputStream in = new FileInputStream(f)) { in.read(buf); }
            JSONObject data = new JSONObject(new String(buf, StandardCharsets.UTF_8));
            return data.optJSONArray(key);
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    private void setNoteRow(RemoteViews views, int rowId, JSONArray notes, int index, Context context, int appWidgetId) {
        int textId = rowId;
        if (index < notes.length()) {
            JSONObject n = notes.optJSONObject(index);
            String title = n == null ? "" : n.optString("title", "");
            String id = n == null ? "" : n.optString("id", "");
            views.setTextViewText(textId, title.isEmpty() ? context.getString(R.string.widget_no_notes) : title);
            views.setOnClickPendingIntent(textId, openPendingIntent(context, appWidgetId, 30_000 + index, id));
        } else {
            views.setTextViewText(textId, "");
            views.setOnClickPendingIntent(textId, openPendingIntent(context, appWidgetId, 30_000 + index, ""));
        }
    }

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
        if (ACTION_OPEN_NOTE.equals(intent.getAction())) {
            openNote(context, intent);
        }
    }

    private void updateWidget(Context context, AppWidgetManager manager, int appWidgetId) {
        RemoteViews views = buildViews(context, appWidgetId);
        manager.updateAppWidget(appWidgetId, views);
    }

    private RemoteViews buildViews(Context context, int appWidgetId) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.${layoutName});
        views.setTextViewText(R.id.widget_title, context.getString(R.string.${titleKey}));

        JSONArray notes = readNotes(context, "${widgetType === "recent" ? "recentNotes" : "pinnedNotes"}");
        setNoteRow(views, R.id.note_1_title, notes, 0, context, appWidgetId);
        setNoteRow(views, R.id.note_2_title, notes, 1, context, appWidgetId);
        setNoteRow(views, R.id.note_3_title, notes, 2, context, appWidgetId);

        return views;
    }

    private PendingIntent openPendingIntent(Context context, int appWidgetId, int requestOffset, String noteId) {
        Intent intent;
        if (noteId.isEmpty()) {
            intent = new Intent(Intent.ACTION_VIEW, Uri.parse("rama-notes://"));
        } else {
            intent = new Intent(Intent.ACTION_VIEW, Uri.parse("rama-notes://note/" + noteId));
        }
        intent.setPackage(context.getPackageName());
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(
            context,
            requestOffset + appWidgetId,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private void openNote(Context context, Intent intent) {
        String noteId = intent.getStringExtra(EXTRA_NOTE_ID);
        if (noteId == null || noteId.isEmpty()) {
            Intent launch = new Intent(Intent.ACTION_VIEW, Uri.parse("rama-notes://"));
            launch.setPackage(context.getPackageName());
            launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            try {
                context.startActivity(launch);
            } catch (ActivityNotFoundException | SecurityException error) {
                Toast.makeText(context, "Unable to open Rama Open Notes", Toast.LENGTH_SHORT).show();
            }
            return;
        }

        Intent launch = new Intent(Intent.ACTION_VIEW, Uri.parse("rama-notes://note/" + noteId));
        launch.setPackage(context.getPackageName());
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        try {
            context.startActivity(launch);
        } catch (ActivityNotFoundException | SecurityException error) {
            Toast.makeText(context, "Unable to open note", Toast.LENGTH_SHORT).show();
        }
    }
}
`;
}

function recentLayoutXml() {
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
            android:layout_width="20dp"
            android:layout_height="20dp"
            android:src="@mipmap/ic_launcher"
            android:contentDescription="@string/app_name" />

        <TextView
            android:layout_width="0dp"
            android:layout_height="wrap_content"
            android:layout_marginStart="8dp"
            android:layout_weight="1"
            android:id="@+id/widget_title"
            android:text="@string/widget_recent_title"
            android:textColor="#0F172A"
            android:textSize="14sp"
            android:textStyle="bold" />
    </LinearLayout>

    <LinearLayout
        android:layout_width="match_parent"
        android:layout_height="0dp"
        android:layout_marginTop="8dp"
        android:layout_weight="1"
        android:orientation="vertical">

        <TextView
            android:id="@+id/note_1_title"
            android:layout_width="match_parent"
            android:layout_height="wrap_content"
            android:background="@drawable/rama_widget_item_background"
            android:clickable="true"
            android:focusable="true"
            android:ellipsize="end"
            android:maxLines="1"
            android:padding="8dp"
            android:textColor="#0F172A"
            android:textSize="13sp" />

        <TextView
            android:id="@+id/note_2_title"
            android:layout_width="match_parent"
            android:layout_height="wrap_content"
            android:layout_marginTop="4dp"
            android:background="@drawable/rama_widget_item_background"
            android:clickable="true"
            android:focusable="true"
            android:ellipsize="end"
            android:maxLines="1"
            android:padding="8dp"
            android:textColor="#0F172A"
            android:textSize="13sp" />

        <TextView
            android:id="@+id/note_3_title"
            android:layout_width="match_parent"
            android:layout_height="wrap_content"
            android:layout_marginTop="4dp"
            android:background="@drawable/rama_widget_item_background"
            android:clickable="true"
            android:focusable="true"
            android:ellipsize="end"
            android:maxLines="1"
            android:padding="8dp"
            android:textColor="#0F172A"
            android:textSize="13sp" />
    </LinearLayout>
</LinearLayout>
`;
}

function pinnedLayoutXml() {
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
            android:layout_width="20dp"
            android:layout_height="20dp"
            android:src="@mipmap/ic_launcher"
            android:contentDescription="@string/app_name" />

        <TextView
            android:layout_width="0dp"
            android:layout_height="wrap_content"
            android:layout_marginStart="8dp"
            android:layout_weight="1"
            android:id="@+id/widget_title"
            android:text="@string/widget_pinned_title"
            android:textColor="#0F172A"
            android:textSize="14sp"
            android:textStyle="bold" />
    </LinearLayout>

    <LinearLayout
        android:layout_width="match_parent"
        android:layout_height="0dp"
        android:layout_marginTop="8dp"
        android:layout_weight="1"
        android:orientation="vertical">

        <TextView
            android:id="@+id/note_1_title"
            android:layout_width="match_parent"
            android:layout_height="wrap_content"
            android:background="@drawable/rama_widget_item_background"
            android:clickable="true"
            android:focusable="true"
            android:ellipsize="end"
            android:maxLines="1"
            android:padding="8dp"
            android:textColor="#0F172A"
            android:textSize="13sp" />

        <TextView
            android:id="@+id/note_2_title"
            android:layout_width="match_parent"
            android:layout_height="wrap_content"
            android:layout_marginTop="4dp"
            android:background="@drawable/rama_widget_item_background"
            android:clickable="true"
            android:focusable="true"
            android:ellipsize="end"
            android:maxLines="1"
            android:padding="8dp"
            android:textColor="#0F172A"
            android:textSize="13sp" />

        <TextView
            android:id="@+id/note_3_title"
            android:layout_width="match_parent"
            android:layout_height="wrap_content"
            android:layout_marginTop="4dp"
            android:background="@drawable/rama_widget_item_background"
            android:clickable="true"
            android:focusable="true"
            android:ellipsize="end"
            android:maxLines="1"
            android:padding="8dp"
            android:textColor="#0F172A"
            android:textSize="13sp" />
    </LinearLayout>
</LinearLayout>
`;
}

function recentProviderXml() {
  return `<?xml version="1.0" encoding="utf-8"?>
<appwidget-provider xmlns:android="http://schemas.android.com/apk/res/android"
    android:description="@string/widget_recentnotewidget_description"
    android:initialLayout="@layout/${RECENT_WIDGET_LAYOUT}"
    android:minHeight="110dp"
    android:minWidth="250dp"
    android:resizeMode="horizontal|vertical"
    android:targetCellHeight="2"
    android:targetCellWidth="4"
    android:updatePeriodMillis="1800000"
    android:widgetCategory="home_screen" />
`;
}

function pinnedProviderXml() {
  return `<?xml version="1.0" encoding="utf-8"?>
<appwidget-provider xmlns:android="http://schemas.android.com/apk/res/android"
    android:description="@string/widget_pinnednotewidget_description"
    android:initialLayout="@layout/${PINNED_WIDGET_LAYOUT}"
    android:minHeight="110dp"
    android:minWidth="250dp"
    android:resizeMode="horizontal|vertical"
    android:targetCellHeight="2"
    android:targetCellWidth="4"
    android:updatePeriodMillis="1800000"
    android:widgetCategory="home_screen" />
`;
}

function itemBackgroundXml() {
  return `<?xml version="1.0" encoding="utf-8"?>
<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">
    <solid android:color="#FFFFFF" />
    <corners android:radius="8dp" />
</shape>
`;
}

function writeFile(filename, contents) {
  require("node:fs").mkdirSync(require("node:path").dirname(filename), { recursive: true });
  require("node:fs").writeFileSync(filename, contents);
}

const withNoteListWidgets = (config) => {
  const pkg = config.android?.package;
  if (!pkg) throw new Error("withNoteListWidgets requires expo.android.package");

  config = withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults.manifest.application?.[0];

    // Register Recent Notes Widget
    let recentReceiver = app?.receiver?.find((item) => item.$?.["android:name"] === `.widget.${RECENT_WIDGET_CLASS}`);
    if (!recentReceiver) {
      app.receiver = app.receiver || [];
      recentReceiver = {
        $: {
          "android:name": `.widget.${RECENT_WIDGET_CLASS}`,
          "android:enabled": "true",
          "android:exported": "true",
        },
        "intent-filter": [{ action: [{ $: { "android:name": "android.appwidget.action.APPWIDGET_UPDATE" } }] }],
        "meta-data": [{ $: { "android:name": "android.appwidget.provider", "android:resource": "@xml/widgetprovider_recentnotewidget" } }],
      };
      app.receiver.push(recentReceiver);
    }

    // Register Pinned Notes Widget
    let pinnedReceiver = app?.receiver?.find((item) => item.$?.["android:name"] === `.widget.${PINNED_WIDGET_CLASS}`);
    if (!pinnedReceiver) {
      app.receiver = app.receiver || [];
      pinnedReceiver = {
        $: {
          "android:name": `.widget.${PINNED_WIDGET_CLASS}`,
          "android:enabled": "true",
          "android:exported": "true",
        },
        "intent-filter": [{ action: [{ $: { "android:name": "android.appwidget.action.APPWIDGET_UPDATE" } }] }],
        "meta-data": [{ $: { "android:name": "android.appwidget.provider", "android:resource": "@xml/widgetprovider_pinnednotewidget" } }],
      };
      app.receiver.push(pinnedReceiver);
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

    // Recent Notes Widget
    writeFile(require("node:path").join(javaDir, `${RECENT_WIDGET_CLASS}.java`), javaSource(pkg, RECENT_WIDGET_CLASS, RECENT_WIDGET_LAYOUT, "recent"));
    writeFile(require("node:path").join(res, "layout", `${RECENT_WIDGET_LAYOUT}.xml`), recentLayoutXml());
    writeFile(require("node:path").join(res, "xml", "widgetprovider_recentnotewidget.xml"), recentProviderXml());

    // Pinned Notes Widget
    writeFile(require("node:path").join(javaDir, `${PINNED_WIDGET_CLASS}.java`), javaSource(pkg, PINNED_WIDGET_CLASS, PINNED_WIDGET_LAYOUT, "pinned"));
    writeFile(require("node:path").join(res, "layout", `${PINNED_WIDGET_LAYOUT}.xml`), pinnedLayoutXml());
    writeFile(require("node:path").join(res, "xml", "widgetprovider_pinnednotewidget.xml"), pinnedProviderXml());

    // Shared drawable
    writeFile(require("node:path").join(res, "drawable", "rama_widget_item_background.xml"), itemBackgroundXml());

    return cfg;
  }]);

  return config;
};

module.exports = withNoteListWidgets;
