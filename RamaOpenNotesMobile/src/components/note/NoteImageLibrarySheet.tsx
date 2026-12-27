import React from "react";
import { Dimensions, Image, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { PressableScale } from "../Animated";
import { PillScrollView } from "../PillScroll";

type ThemeColors = {
  bg: string; card: string; sidebar: string; border: string;
  text: string; sub: string; accent: string; danger: string;
};

type Props = {
  visible: boolean;
  images: string[];
  theme: ThemeColors;
  onClose: () => void;
  onAddPhotos: () => void;
  onPreview: (uri: string, index: number) => void;
  onRemove: (index: number) => void;
};

export function NoteImageLibrarySheet({
  visible, images, theme: t, onClose, onAddPhotos, onPreview, onRemove,
}: Props) {
  return (
    <Modal accessibilityViewIsModal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.root}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close images panel" style={[StyleSheet.absoluteFill, styles.backdrop]} onPress={onClose} />
        <View style={[styles.sheet, { backgroundColor: t.bg, borderColor: t.border, height: Dimensions.get("window").height * 0.86, maxHeight: Dimensions.get("window").height * 0.9 }]}>
          <View style={[styles.handle, { backgroundColor: t.sub + "66" }]} />
          <View style={styles.header}>
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={[styles.eyebrow, { color: t.accent }]}>NOTE LIBRARY</Text>
              <Text accessibilityRole="header" style={{ color: t.text, fontSize: 21, fontWeight: "800", letterSpacing: -0.35 }}>Images</Text>
              <Text style={{ color: t.sub, fontSize: 12 }}>{images.length} photo{images.length === 1 ? "" : "s"} saved with this note</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Close images panel" onPress={onClose} style={[styles.close, { backgroundColor: t.sidebar }]}>
              <Ionicons name="close" size={20} color={t.text} />
            </Pressable>
          </View>
          <PillScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 28 }} keyboardShouldPersistTaps="handled">
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel="Add photos"
              onPress={onAddPhotos}
              style={[styles.addCard, { backgroundColor: t.accent + "12", borderColor: t.accent + "55" }]}
            >
              <View style={[styles.addIcon, { backgroundColor: t.accent + "20" }]}>
                <Ionicons name="add" size={22} color={t.accent} />
              </View>
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={{ color: t.text, fontSize: 14, fontWeight: "700" }}>Add to this collection</Text>
                <Text style={{ color: t.sub, fontSize: 11 }}>Choose photos from your library</Text>
              </View>
              <Ionicons name="arrow-forward" size={17} color={t.accent} />
            </PressableScale>
            {images.length === 0 ? (
              <View style={[styles.empty, { backgroundColor: t.card, borderColor: t.border }]}>
                <View style={[styles.emptyIcon, { backgroundColor: t.sidebar }]}>
                  <Ionicons name="images-outline" size={25} color={t.sub} />
                </View>
                <Text style={{ color: t.text, fontSize: 15, fontWeight: "700" }}>A little more visual</Text>
                <Text style={{ color: t.sub, fontSize: 12, lineHeight: 18, textAlign: "center", maxWidth: 260 }}>
                  Add reference photos, snapshots or inspiration. They will stay attached to this note.
                </Text>
              </View>
            ) : (
              <>
                <View style={styles.libraryHeading}>
                  <Text style={[styles.groupLabel, { color: t.sub }]}>YOUR PHOTOS</Text>
                  <Text style={{ color: t.sub, fontSize: 10, fontVariant: ["tabular-nums"] }}>{images.length} ITEMS</Text>
                </View>
                <View style={styles.grid}>
                  {images.map((uri, index) => (
                    <View key={uri + "-" + index} style={[styles.imageCard, { backgroundColor: t.card, borderColor: t.border }]}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={"Preview photo " + (index + 1) + " of " + images.length}
                        onPress={() => onPreview(uri, index)}
                        style={styles.preview}
                      >
                        <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
                        <View style={styles.number}>
                          <Text style={styles.numberText}>{String(index + 1).padStart(2, "0")}</Text>
                        </View>
                        <View style={styles.previewHint}>
                          <Ionicons name="expand-outline" size={13} color="#FFFFFF" />
                        </View>
                      </Pressable>
                      <View style={styles.footer}>
                        <View style={{ flex: 1, gap: 2 }}>
                          <Text numberOfLines={1} style={{ color: t.text, fontSize: 12, fontWeight: "700" }}>Photo {index + 1}</Text>
                          <Text style={{ color: t.sub, fontSize: 10 }}>Tap to preview</Text>
                        </View>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={"Remove photo " + (index + 1)}
                          hitSlop={7}
                          onPress={() => onRemove(index)}
                          style={[styles.delete, { backgroundColor: t.sidebar }]}
                        >
                          <Ionicons name="trash-outline" size={14} color={t.danger} />
                        </Pressable>
                      </View>
                    </View>
                  ))}
                </View>
              </>
            )}
          </PillScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: "flex-end" },
  backdrop: { backgroundColor: "rgba(0,0,0,0.5)" },
  sheet: { width: "100%", flexShrink: 1, borderTopLeftRadius: 26, borderTopRightRadius: 26, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 10, paddingBottom: 24, overflow: "hidden" },
  handle: { width: 38, height: 4, borderRadius: 2, alignSelf: "center", marginBottom: 12 },
  header: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 18, paddingBottom: 12 },
  eyebrow: { fontSize: 9, fontWeight: "800", letterSpacing: 1.15 },
  close: { width: 42, height: 42, alignItems: "center", justifyContent: "center", borderRadius: 14 },
  addCard: { minHeight: 76, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, marginBottom: 18 },
  addIcon: { width: 40, height: 40, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  empty: { minHeight: 240, alignItems: "center", justifyContent: "center", gap: 10, padding: 24, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth },
  emptyIcon: { width: 58, height: 58, borderRadius: 19, alignItems: "center", justifyContent: "center", marginBottom: 3 },
  libraryHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10, marginHorizontal: 2 },
  groupLabel: { fontSize: 10, fontWeight: "700", letterSpacing: 0.9, marginBottom: 6, marginLeft: 4 },
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 12 },
  imageCard: { width: "48.5%", borderRadius: 17, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
  preview: { width: "100%", height: 132, overflow: "hidden", backgroundColor: "#CBD5E1" },
  number: { position: "absolute", top: 8, left: 8, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, backgroundColor: "rgba(15,23,42,0.72)" },
  numberText: { color: "#FFFFFF", fontSize: 9, fontWeight: "800", fontVariant: ["tabular-nums"] },
  previewHint: { position: "absolute", right: 8, bottom: 8, width: 27, height: 27, borderRadius: 10, backgroundColor: "rgba(15,23,42,0.64)", alignItems: "center", justifyContent: "center" },
  footer: { minHeight: 58, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 10, paddingVertical: 8 },
  delete: { width: 32, height: 32, borderRadius: 11, alignItems: "center", justifyContent: "center" },
});
