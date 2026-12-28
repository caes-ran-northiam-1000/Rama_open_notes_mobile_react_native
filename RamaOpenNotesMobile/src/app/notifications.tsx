import React, { useMemo } from "react";
import { View, Text, StyleSheet, Pressable, ScrollView } from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useStore } from "../lib/useStore";
import { useTheme, useHeaderInset } from "../lib/hooks";

export default function NotificationsScreen() {
  const store = useStore();
  const t = useTheme();
  const headerInset = useHeaderInset();

  const needsBackup = useMemo(() => {
    // eslint-disable-next-line react-hooks/purity -- Time check on render is acceptable for this notification logic
    const now = Date.now();
    return store.prefs.lastExportAt > 0 &&
      now - store.prefs.lastExportAt > 7 * 86400_000;
  }, [store.prefs.lastExportAt]);

  return (
    <View style={[styles.root, { backgroundColor: t.bg }]}>
      <View style={[styles.header, { paddingTop: headerInset }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.back()} style={styles.hbtn}>
          <Ionicons name="arrow-back" size={22} color={t.text} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: t.text }]}>Notifications</Text>
        <View style={styles.hbtn} />
      </View>

      <ScrollView style={styles.content} contentContainerStyle={styles.contentContainer}>
        {needsBackup ? (
          <View style={[styles.notificationCard, { backgroundColor: t.card, borderColor: t.border }]}>
            <View style={styles.notificationHeader}>
              <Ionicons name="cloud-upload-outline" size={24} color={t.accent} />
              <Text style={[styles.notificationTitle, { color: t.text }]}>Backup Reminder</Text>
            </View>
            <Text style={[styles.notificationBody, { color: t.sub }]}>
              No backup in over a week. Export your notes to ensure you don&apos;t lose any data.
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Go to settings to export notes"
              onPress={() => router.push("/settings")}
              style={[styles.actionButton, { backgroundColor: t.accent }]}
            >
              <Text style={[styles.actionButtonText, { color: t.accentText }]}>Export Notes</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.empty}>
            <Ionicons name="notifications-off-outline" size={48} color={t.sub} />
            <Text style={[styles.emptyText, { color: t.sub }]}>No notifications</Text>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingBottom: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  hbtn: { width: 42, height: 42, alignItems: "center", justifyContent: "center" },
  headerTitle: { flex: 1, fontSize: 16, fontWeight: "600", marginLeft: 6 },
  content: { flex: 1 },
  contentContainer: { padding: 16 },
  notificationCard: { borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, padding: 16, marginBottom: 12 },
  notificationHeader: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 8 },
  notificationTitle: { fontSize: 16, fontWeight: "600" },
  notificationBody: { fontSize: 14, lineHeight: 20, marginBottom: 16 },
  actionButton: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 8, alignItems: "center" },
  actionButtonText: { color: "#fff", fontWeight: "600", fontSize: 14 },
  empty: { alignItems: "center", justifyContent: "center", paddingVertical: 64 },
  emptyText: { marginTop: 12, fontSize: 14 },
});
