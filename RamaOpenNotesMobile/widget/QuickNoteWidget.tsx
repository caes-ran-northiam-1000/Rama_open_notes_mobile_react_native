import React from "react";
import { registerWidgetTaskHandler, FlexWidget, TextWidget } from "react-native-android-widget";

registerWidgetTaskHandler(async ({ renderWidget }) => {
  renderWidget(
    <FlexWidget
      style={{
        width: "match_parent",
        height: "match_parent",
        backgroundColor: "#3B5BDB",
        borderRadius: 24,
        justifyContent: "center",
        alignItems: "center",
        padding: 16,
      }}
      clickAction="OPEN_URI"
      clickActionData={{ uri: "rama-notes://new" }}
    >
      <TextWidget text="+" style={{ fontSize: 32, color: "#FFFFFF", textAlign: "center" }} />
      <TextWidget text="Quick Note" style={{ fontSize: 13, color: "#FFFFFF", textAlign: "center", marginTop: 4 }} />
    </FlexWidget>
  );
});
