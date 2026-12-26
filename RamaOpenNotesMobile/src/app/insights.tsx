import React, { useMemo, useState } from "react";
import { View, Text, Pressable } from "react-native";
import { PillScrollView as ScrollView } from "../components/PillScroll";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useStore } from "../lib/useStore";
import { useTheme, useHeaderInset } from "../lib/hooks";
import { calculateWritingStats } from "../lib/analytics";

function MetricCard({ label, value, detail, t }: { label: string; value: string; detail?: string; t: any }) {
  return (
    <View style={{ width: "48%", minHeight: 104, borderWidth: 1, borderColor: t.border, backgroundColor: t.card, borderRadius: 14, padding: 14, gap: 6 }}>
      <Text style={{ color: t.sub, fontSize: 12, fontWeight: "600" }}>{label}</Text>
      <Text style={{ color: t.text, fontSize: 25, fontWeight: "800", fontVariant: ["tabular-nums"] }}>{value}</Text>
      {!!detail && <Text style={{ color: t.sub, fontSize: 11 }}>{detail}</Text>}
    </View>
  );
}

export default function InsightsScreen() {
  const store = useStore();
  const t = useTheme();
  const headerInset = useHeaderInset();
  const [refreshTime, setRefreshTime] = useState(() => Date.now());
  const stats = useMemo(() => calculateWritingStats(store.notes, refreshTime), [store.notes, refreshTime]);
  const maxWords = Math.max(1, ...stats.weeklyActivity.map((day) => day.words));

  return (
    <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: headerInset }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingBottom: 12 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={() => router.back()} hitSlop={10} style={{ width: 38, height: 38, alignItems: "center", justifyContent: "center" }}>
          <Ionicons name="chevron-back" size={22} color={t.text} />
        </Pressable>
        <View style={{ flex: 1, marginLeft: 8 }}>
          <Text accessibilityRole="header" style={{ color: t.text, fontSize: 19, fontWeight: "700" }}>Writing insights</Text>
          <Text style={{ color: t.sub, fontSize: 12 }}>Private notes are excluded from every metric.</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Refresh writing insights" onPress={() => setRefreshTime(Date.now())} hitSlop={8} style={{ width: 38, height: 38, alignItems: "center", justifyContent: "center" }}>
          <Ionicons name="refresh" size={18} color={t.accent} />
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 36 }}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 10 }}>
          <MetricCard t={t} label="Active notes" value={stats.totalNotes.toLocaleString()} detail="Not archived or trashed" />
          <MetricCard t={t} label="Words written" value={stats.totalWords.toLocaleString()} detail="Across active notes" />
          <MetricCard t={t} label="Today" value={stats.wordsToday.toLocaleString()} detail={stats.notesToday + " notes edited"} />
          <MetricCard t={t} label="Last 7 days" value={stats.wordsThisWeek.toLocaleString()} detail={stats.notesThisWeek + " notes edited"} />
          <MetricCard t={t} label="Current streak" value={stats.currentStreakDays + " days"} detail="Includes today or yesterday" />
          <MetricCard t={t} label="Longest streak" value={stats.longestStreakDays + " days"} detail="Best run in this library" />
          <MetricCard t={t} label="Average note" value={stats.averageWordsPerNote.toLocaleString()} detail="Words per active note" />
          <MetricCard t={t} label="Most productive day" value={stats.mostProductiveDay} detail="Day with the most note updates" />
        </View>
        <View style={{ borderWidth: 1, borderColor: t.border, backgroundColor: t.card, borderRadius: 14, padding: 16, gap: 14 }}>
          <View>
            <Text style={{ color: t.text, fontSize: 15, fontWeight: "700" }}>Seven-day activity</Text>
            <Text style={{ color: t.sub, fontSize: 12, marginTop: 3 }}>Words in active notes by local calendar day</Text>
          </View>
          <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: 8, height: 126 }}>
            {stats.weeklyActivity.map((day) => {
              const height = day.words === 0 ? 3 : Math.max(8, Math.round((day.words / maxWords) * 100));
              return (
                <View key={day.dateKey} style={{ flex: 1, alignItems: "center", justifyContent: "flex-end", height: "100%", gap: 6 }}>
                  <Text style={{ color: t.sub, fontSize: 10 }}>{day.words > 9999 ? Math.round(day.words / 1000) + "k" : String(day.words)}</Text>
                  <View accessibilityRole="progressbar" accessibilityLabel={day.label + " writing activity"} accessibilityValue={{ min: 0, max: maxWords, now: day.words }} style={{ width: "100%", height, minHeight: 3, backgroundColor: t.accent, borderRadius: 5, opacity: day.words ? 1 : 0.2 }} />
                  <Text style={{ color: t.sub, fontSize: 10 }}>{day.label}</Text>
                </View>
              );
            })}
          </View>
        </View>
      </ScrollView>
    </View>
  );
}
