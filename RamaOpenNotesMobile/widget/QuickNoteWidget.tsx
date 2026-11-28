import React from "react";
import { registerWidgetTaskHandler, FlexWidget, TextWidget } from "react-native-android-widget";

const ACTIONS = [
  { label: "New Note", uri: "rama-notes://new", backgroundColor: "#3B5BDB" },
  { label: "Journal", uri: "rama-notes://new?folder=Journal", backgroundColor: "#7048E8" },
  { label: "Sketch", uri: "rama-notes://sketch", backgroundColor: "#C2410C" },
  { label: "Settings", uri: "rama-notes://settings", backgroundColor: "#475569" },
] as const;

function QuickAction({ label, uri, backgroundColor }: (typeof ACTIONS)[number]) {
  return (
    <FlexWidget
      style={{
        flex: 1,
        height: "match_parent",
        justifyContent: "center",
        alignItems: "center",
        backgroundColor,
        borderRadius: 14,
        paddingHorizontal: 6,
      }}
      clickAction="OPEN_URI"
      clickActionData={{ uri }}
      accessibilityLabel={label}
    >
      <TextWidget
        text={label}
        maxLines={1}
        style={{ fontSize: 13, fontWeight: "600", color: "#FFFFFF", textAlign: "center", adjustsFontSizeToFit: true }}
      />
    </FlexWidget>
  );
}

registerWidgetTaskHandler(async ({ renderWidget }) => {
  renderWidget(
    <FlexWidget
      style={{
        width: "match_parent",
        height: "match_parent",
        backgroundColor: "#F1F5F9",
        borderWidth: 1,
        borderColor: "#E2E8F0",
        borderRadius: 24,
        overflow: "hidden",
        padding: 12,
      }}
    >
      <TextWidget
        text="Quick Actions"
        style={{ fontSize: 14, fontWeight: "700", color: "#0F172A", marginBottom: 8 }}
      />
      {[0, 2].map((start) => (
        <FlexWidget key={start} style={{ flex: 1, flexDirection: "row", flexGap: 8 }}>
          {ACTIONS.slice(start, start + 2).map((action) => (
            <QuickAction key={action.label} {...action} />
          ))}
        </FlexWidget>
      ))}
    </FlexWidget>
  );
});
