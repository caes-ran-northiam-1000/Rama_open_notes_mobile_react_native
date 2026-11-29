import React, { useMemo, useState } from "react";
import { View, Text, Pressable, StyleSheet, FlatList } from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useStore } from "../lib/useStore";
import { useTheme, useHeaderInset } from "../lib/hooks";
import { getMonthCalendar, getNotesForDate } from "../lib/calendar";
import { STRINGS } from "../lib/strings";

const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"];

/** Month-grid calendar of note activity; tap a day to list that day's notes. */
export default function CalendarScreen() {
  const store = useStore();
  const t = useTheme();
  const headerInset = useHeaderInset();
  const [cursor, setCursor] = useState(() => { const d = new Date(); return { y: d.getFullYear(), m: d.getMonth() }; });
  const [selected, setSelected] = useState<Date | null>(null);

  const days = useMemo(() => getMonthCalendar(store.notes.filter((n) => !n.deletedAt && !n.incognito), cursor.y, cursor.m), [store.rev, cursor]); // eslint-disable-line react-hooks/exhaustive-deps
  const monthNotes = useMemo(() => getNotesForDate(store.notes.filter((n) => !n.deletedAt && !n.incognito && !n.locked), selected ?? new Date(NaN)), [store.rev, selected]); // eslint-disable-line react-hooks/exhaustive-deps

  const shift = (delta: number) => setCursor((c) => { const d = new Date(c.y, c.m + delta, 1); return { y: d.getFullYear(), m: d.getMonth() }; });
  const today = new Date();
  const isToday = (d: Date) => d.toDateString() === today.toDateString();

  return (
    <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: headerInset }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingBottom: 5 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={() => router.back()} hitSlop={10} style={{ minWidth: 34, minHeight: 32, alignItems: "center", justifyContent: "center" }}><Ionicons name="chevron-back" size={22} color={t.text} /></Pressable>
        <Text accessibilityRole="header" style={{ color: t.text, fontSize: 18, fontWeight: "700", marginLeft: 8, flex: 1 }}>
          {new Date(cursor.y, cursor.m).toLocaleString(undefined, { month: "long", year: "numeric" })}
        </Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Previous month" onPress={() => shift(-1)} hitSlop={10}><Ionicons name="chevron-back" size={20} color={t.text} /></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Next month" onPress={() => shift(1)} hitSlop={10} style={{ marginLeft: 16 }}><Ionicons name="chevron-forward" size={20} color={t.text} /></Pressable>
      </View>

      <View style={{ flexDirection: "row", paddingHorizontal: 16 }}>
        {WEEKDAYS.map((w, i) => <Text key={i} style={{ flex: 1, textAlign: "center", color: t.sub, fontSize: 12, fontWeight: "700" }}>{w}</Text>)}
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 16 }}>
        {Array.from({ length: new Date(cursor.y, cursor.m, 1).getDay() }).map((_, i) => <View key={`b${i}`} style={{ width: "14.28%", aspectRatio: 1 }} />)}
        {days.map((d) => (
          <Pressable
            key={d.date.toISOString()}
            accessibilityRole="button"
            accessibilityLabel={`${d.date.toDateString()}${d.hasNotes ? `, ${d.notes.length} notes` : ""}`}
            onPress={() => setSelected((s) => (s?.toDateString() === d.date.toDateString() ? null : d.date))}
            style={{
              width: "14.28%", aspectRatio: 1, alignItems: "center", justifyContent: "center", borderRadius: 20,
              backgroundColor: selected?.toDateString() === d.date.toDateString() ? t.accent + "33" : "transparent",
            }}
          >
            <Text style={{ color: isToday(d.date) ? t.accent : t.text, fontWeight: isToday(d.date) ? "800" : "500", fontSize: 14 }}>{d.date.getDate()}</Text>
            {d.hasNotes && <View style={{ width: 4, height: 4, borderRadius: 2, backgroundColor: t.accent, marginTop: 2 }} />}
          </Pressable>
        ))}
      </View>

      {selected && (
        <FlatList
          data={monthNotes}
          keyExtractor={(n) => n.id}
          style={{ marginTop: 8 }}
          contentContainerStyle={{ padding: 16, gap: 8 }}
          ListHeaderComponent={<Text style={{ color: t.sub, fontSize: 13, marginBottom: 4 }}>{monthNotes.length} note{monthNotes.length === 1 ? "" : "s"} on {selected.toDateString()}</Text>}
          renderItem={({ item }) => (
            <Pressable accessibilityRole="button" onPress={() => router.push(`/note/${item.id}`)} style={[styles.row, { backgroundColor: t.card, borderColor: t.border }]}>
              <Ionicons name="document-text-outline" size={16} color={t.sub} />
              <Text style={{ color: t.text, fontSize: 14, flex: 1 }} numberOfLines={1}>{item.title || "Untitled"}</Text>
            </Pressable>
          )}
          ListEmptyComponent={<Text style={{ color: t.sub, textAlign: "center", marginTop: 24 }}>{STRINGS.tasksEmpty}</Text>}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, padding: 12 },
});
