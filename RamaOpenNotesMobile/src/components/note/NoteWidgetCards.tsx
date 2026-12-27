import React, { useState } from "react";
import { Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { isSafeLinkUrl } from "../../lib/safeUrl";
import type { NoteWidget } from "../../lib/types";

type WidgetTheme = {
  card: string; border: string; text: string; sub: string; accent: string;
};

export function DateCard({ t, format = "long" }: { t: WidgetTheme; format?: "long" | "short" | "iso" }) {
  const d = new Date();
  const dateText = format === "iso"
    ? String(d.getFullYear()) + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0")
    : d.toLocaleDateString(undefined, format === "short"
      ? { month: "short", day: "numeric", year: "numeric" }
      : { weekday: "long", month: "long", day: "numeric", year: "numeric" });
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: t.accent + "14", borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, borderColor: t.accent + "44", padding: 12, marginVertical: 6 }}>
      <Ionicons name="today" size={20} color={t.accent} />
      <View style={{ flex: 1 }}>
        <Text style={{ color: t.sub, fontSize: 10, fontWeight: "700", letterSpacing: 0.8 }}>DATE</Text>
        <Text style={{ color: t.text, fontSize: 15, fontWeight: "600" }}>{dateText}</Text>
      </View>
    </View>
  );
}

export function TaskCard({ items, t, onToggle, onAdd }: {
  items: Extract<NoteWidget, { type: "tasks" }>["items"];
  t: WidgetTheme;
  onToggle: (taskId: string) => void;
  onAdd: () => void;
}) {
  const [open, setOpen] = useState(true);
  const done = items.filter((item) => item.done).length;
  return (
    <View style={{ backgroundColor: t.card, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, marginVertical: 6, overflow: "hidden" }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={"Task list, " + done + " of " + items.length + " done"}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((value) => !value)}
        style={{ flexDirection: "row", alignItems: "center", gap: 10, padding: 12 }}
      >
        <Ionicons name="checkbox" size={18} color={t.accent} />
        <Text style={{ color: t.text, fontSize: 14, fontWeight: "700", flex: 1 }}>Tasks</Text>
        <Text style={{ color: t.sub, fontSize: 12 }}>{done}/{items.length}</Text>
        <Ionicons name={open ? "chevron-up" : "chevron-down"} size={16} color={t.sub} />
      </Pressable>
      {open && (
        <View style={{ paddingHorizontal: 12, paddingBottom: 10 }}>
          {items.length === 0 && <Text style={{ color: t.sub, fontSize: 13, paddingVertical: 6 }}>No tasks yet. Add one to get started.</Text>}
          {items.map((item) => {
            const checked = item.done;
            return (
              <Pressable
                key={item.id}
                accessibilityRole="checkbox"
                accessibilityState={{ checked }}
                accessibilityLabel={(checked ? "Complete" : "Mark") + " " + (item.text || "task")}
                onPress={() => onToggle(item.id)}
                style={{ flexDirection: "row", alignItems: "flex-start", gap: 8, paddingVertical: 5 }}
              >
                <Ionicons name={checked ? "checkbox" : "square-outline"} size={17} color={checked ? t.accent : t.sub} style={{ marginTop: 2 }} />
                <Text style={{ color: checked ? t.sub : t.text, fontSize: 15, lineHeight: 22, textDecorationLine: checked ? "line-through" : "none", flex: 1 }}>{item.text || " "}</Text>
              </Pressable>
            );
          })}
          <Pressable accessibilityRole="button" accessibilityLabel="Add task" onPress={onAdd} style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 6 }}>
            <Ionicons name="add" size={15} color={t.sub} />
            <Text style={{ color: t.sub, fontSize: 13 }}>Add task</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

export function LinkCard({ url, t }: { url: string; t: WidgetTheme }) {
  const valid = isSafeLinkUrl(url);
  const label = valid ? url.replace(/^https?:\/\//, "").split("/")[0] : url || "link";
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={"Open link " + label}
      disabled={!valid}
      onPress={() => { if (valid) Linking.openURL(url).catch(() => {}); }}
      style={{ flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: t.accent + "14", borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, borderColor: t.accent + "44", padding: 12, marginVertical: 6 }}
    >
      <Ionicons name="link" size={18} color={t.accent} />
      <View style={{ flex: 1 }}>
        <Text style={{ color: t.sub, fontSize: 10, fontWeight: "700", letterSpacing: 0.8 }}>LINK</Text>
        <Text style={{ color: valid ? t.accent : t.sub, fontSize: 14, fontWeight: "600" }} numberOfLines={1}>{label}</Text>
      </View>
      {valid && <Ionicons name="open-outline" size={15} color={t.sub} />}
    </Pressable>
  );
}

export function CodeCard({ code, lang, t }: { code: string; lang: string; t: WidgetTheme }) {
  return (
    <View style={{ backgroundColor: "#2A2A3A", borderRadius: 12, marginVertical: 6, overflow: "hidden" }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: "#3A3A4A" }}>
        <Text style={{ color: "#9CA3AF", fontSize: 10, fontWeight: "700", letterSpacing: 0.8, flex: 1 }}>{(lang || "code").toUpperCase()}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Copy code" onPress={() => Clipboard.setStringAsync(code).catch(() => {})} hitSlop={8} style={{ padding: 4 }}>
          <Ionicons name="copy-outline" size={15} color="#9CA3AF" />
        </Pressable>
      </View>
      <Text style={{ color: "#FFFFFF", fontFamily: "Menlo", fontSize: 13, lineHeight: 19, padding: 12 }} selectable>{code || " "}</Text>
    </View>
  );
}
