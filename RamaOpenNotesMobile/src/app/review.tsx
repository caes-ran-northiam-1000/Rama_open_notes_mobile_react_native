import React, { useEffect, useMemo, useState } from "react";
import { View, Text, Pressable, StyleSheet } from "react-native";
import { PillFlatList as FlatList } from "../components/PillScroll";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useStore } from "../lib/useStore";
import { useTheme, useHeaderInset } from "../lib/hooks";
import {
  reviewCandidates, availableReviewCandidates, decideReviewNote,
  normalizeReviewQueue, pruneReviewQueue,
  type ReviewQueueState, type ReviewDecisionKind,
} from "../lib/review";

const REVIEW_QUEUE_KEY = "@rama/review-queue/v1";

function currentTimeMs(): number { return Date.now(); }

export default function ReviewScreen() {
  const store = useStore();
  const t = useTheme();
  const headerInset = useHeaderInset();
  const [queue, setQueue] = useState<ReviewQueueState>({});
  const [loaded, setLoaded] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(REVIEW_QUEUE_KEY).then((raw) => {
      if (!active || !raw) return;
      try { setQueue(normalizeReviewQueue(JSON.parse(raw))); } catch { setQueue({}); }
    }).catch(() => {}).finally(() => { if (active) setLoaded(true); });
    return () => { active = false; };
  }, []);

  const candidates = useMemo(() => {
    const due = reviewCandidates(store.notes, {
      intervalDays: store.prefs.reviewIntervalDays,
      minWords: store.prefs.reviewMinWords,
    }, now);
    return availableReviewCandidates(due, queue, now);
  }, [store.notes, store.prefs.reviewIntervalDays, store.prefs.reviewMinWords, queue, now]);

  const decide = (noteId: string, kind: ReviewDecisionKind) => {
    const next = decideReviewNote(queue, noteId, kind, currentTimeMs(), kind === "snooze" ? 1 : 90);
    setQueue(next);
    void AsyncStorage.setItem(REVIEW_QUEUE_KEY, JSON.stringify(next)).catch(() => {});
  };

  const refresh = () => {
    const current = Date.now();
    setNow(current);
    const next = pruneReviewQueue(queue, new Set(store.notes.map((note) => note.id)), current);
    setQueue(next);
    void AsyncStorage.setItem(REVIEW_QUEUE_KEY, JSON.stringify(next)).catch(() => {});
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: headerInset }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingBottom: 10 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={() => router.back()} hitSlop={10} style={{ minWidth: 34, minHeight: 34, alignItems: "center", justifyContent: "center" }}>
          <Ionicons name="chevron-back" size={22} color={t.text} />
        </Pressable>
        <View style={{ flex: 1, marginLeft: 8 }}>
          <Text accessibilityRole="header" style={{ color: t.text, fontSize: 18, fontWeight: "700" }}>Review queue</Text>
          <Text style={{ color: t.sub, fontSize: 12 }}>{candidates.length} notes ready to revisit</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Refresh review queue" onPress={refresh} hitSlop={10} style={{ minWidth: 34, minHeight: 34, alignItems: "center", justifyContent: "center" }}>
          <Ionicons name="refresh" size={18} color={t.accent} />
        </Pressable>
      </View>
      {!loaded ? (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ color: t.sub }}>Restoring review decisions…</Text>
        </View>
      ) : (
        <FlatList
          data={candidates}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ padding: 16, gap: 10, flexGrow: 1 }}
          ListEmptyComponent={
            <View style={{ alignItems: "center", justifyContent: "center", paddingTop: 72, gap: 10 }}>
              <Ionicons name="sparkles-outline" size={42} color={t.sub} />
              <Text style={{ color: t.text, fontSize: 16, fontWeight: "600" }}>You’re all caught up</Text>
              <Text style={{ color: t.sub, textAlign: "center", maxWidth: 280 }}>Older notes that meet your review settings will appear here. Adjust the interval and minimum length in Settings.</Text>
            </View>
          }
          renderItem={({ item }) => (
            <View style={{ backgroundColor: t.card, borderColor: t.border, borderWidth: StyleSheet.hairlineWidth, borderRadius: 14, padding: 14, gap: 10 }}>
              <Pressable accessibilityRole="button" accessibilityLabel={"Open note " + (item.title || "Untitled")} onPress={() => router.push("/note/" + item.id)}>
                <Text style={{ color: t.text, fontWeight: "700", fontSize: 15 }} numberOfLines={1}>{item.title.trim() || "Untitled"}</Text>
                <Text style={{ color: t.sub, fontSize: 12, marginTop: 6 }} numberOfLines={3}>{item.body}</Text>
                <Text style={{ color: t.sub, fontSize: 11, marginTop: 8 }}>Last updated {new Date(item.updatedAt).toLocaleDateString()}</Text>
              </Pressable>
              <View style={{ flexDirection: "row", gap: 10 }}>
                <Pressable accessibilityRole="button" accessibilityLabel="Snooze this note for one day" onPress={() => decide(item.id, "snooze")} style={{ flex: 1, minHeight: 38, borderRadius: 9, borderWidth: 1, borderColor: t.border, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 6 }}>
                  <Ionicons name="time-outline" size={16} color={t.sub} />
                  <Text style={{ color: t.text, fontWeight: "600", fontSize: 12 }}>Tomorrow</Text>
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel="Dismiss this note for 90 days" onPress={() => decide(item.id, "dismiss")} style={{ flex: 1, minHeight: 38, borderRadius: 9, borderWidth: 1, borderColor: t.border, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 6 }}>
                  <Ionicons name="checkmark" size={16} color={t.accent} />
                  <Text style={{ color: t.text, fontWeight: "600", fontSize: 12 }}>Done for now</Text>
                </Pressable>
              </View>
            </View>
          )}
        />
      )}
    </View>
  );
}
