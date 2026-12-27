import React from "react";
import { View, Text, Pressable, StyleSheet } from "react-native";
import { router } from "expo-router";
import { SubNote } from "../../lib/types";

interface SubNotesCardProps {
  subNotes: SubNote[];
  parentId: string;
  theme: { bg: string; card: string; border: string; text: string; sub: string; accent: string; sidebar: string };
}

export function SubNotesCard({ subNotes, parentId, theme }: SubNotesCardProps) {
  if (subNotes.length === 0) {
    return null;
  }

  return (
    <View style={{ marginBottom: 14 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 7 }}>
        <Text accessibilityRole="header" style={{ color: theme.text, fontSize: 14, fontWeight: "700" }}>Notes</Text>
        <Text style={{ color: theme.sub, fontSize: 11 }}>{subNotes.length} note{subNotes.length === 1 ? "" : "s"}</Text>
      </View>
      <View style={{ borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, borderColor: theme.border, backgroundColor: theme.card, padding: 9 }}>
        <View style={{ flexDirection: "row", gap: 7 }}>
          {subNotes.slice(0, 4).map((subNote, index) => {
            const isViewMore = index === 3 && subNotes.length > 4;
            return (
              <Pressable
                key={subNote.id}
                accessibilityRole="button"
                accessibilityLabel={isViewMore ? `View all ${subNotes.length} notes` : `View note: ${subNote.title}`}
                onPress={() => router.push(`/subnote/${parentId}/${subNote.id}`)}
                style={{ flex: 1, aspectRatio: 1, borderRadius: 9, overflow: "hidden", backgroundColor: theme.sidebar, padding: 8, justifyContent: "center" }}
              >
                {isViewMore ? (
                  <View style={{ alignItems: "center", gap: 3 }}>
                    <Text style={{ color: theme.text, fontSize: 18, fontWeight: "700" }}>+{subNotes.length - 3}</Text>
                    <Text style={{ color: theme.sub, fontSize: 10 }}>more</Text>
                  </View>
                ) : (
                  <View style={{ flex: 1, justifyContent: "center", alignItems: "center" }}>
                    <Text style={{ color: theme.text, fontSize: 13, fontWeight: "700", textAlign: "center" }} numberOfLines={2}>
                      {subNote.title}
                    </Text>
                  </View>
                )}
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}
