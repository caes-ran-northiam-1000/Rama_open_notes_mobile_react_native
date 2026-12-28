import React, { useState } from "react";
import { FlatList, Image, Modal, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { PressableScale } from "../Animated";
import { NoteImageEditor } from "./NoteImageEditor";

type ThemeColors = {
  bg: string; card: string; sidebar: string; border: string;
  text: string; sub: string; accent: string;
  danger: string;
};

type Props = {
  visible: boolean;
  images: string[];
  theme: ThemeColors;
  onClose: () => void;
  onAddPhotos: () => void;
  onShare: (uri: string) => void;
  onCopy: (uri: string) => void;
  onRemove: (index: number) => void;
  onSaveEdited: (index: number, uri: string) => Promise<void>;
};

export function NoteImageLibrarySheet({
  visible, images, theme: t, onClose, onAddPhotos, onShare, onCopy, onRemove, onSaveEdited,
}: Props) {
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [actionsOpen, setActionsOpen] = useState(false);
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const closePreview = () => {
    setPreviewIndex(null);
    setActionsOpen(false);
  };
  const handleRequestClose = () => {
    if (editingIndex !== null) setEditingIndex(null);
    else if (previewIndex !== null) closePreview();
    else onClose();
  };

  return (
    <Modal
      accessibilityViewIsModal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={handleRequestClose}
    >
      {editingIndex !== null && images[editingIndex] ? (
        <NoteImageEditor
          uri={images[editingIndex]}
          index={editingIndex}
          theme={t}
          onClose={() => setEditingIndex(null)}
          onSave={onSaveEdited}
        />
      ) : previewIndex === null ? (
        <SafeAreaView style={[styles.screen, { backgroundColor: t.bg }]} edges={["top", "right", "bottom", "left"]}>
          <View style={[styles.header, { borderBottomColor: t.border }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close image gallery"
              onPress={onClose}
              style={styles.headerButton}
            >
              <Ionicons name="close" size={24} color={t.text} />
            </Pressable>
            <View style={styles.headerTitle}>
              <Text style={{ color: t.text, fontSize: 18, fontWeight: "700" }}>Images</Text>
              <Text style={{ color: t.sub, fontSize: 11 }}>Photo gallery</Text>
            </View>
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel="Add photos"
              onPress={onAddPhotos}
              style={[styles.addButton, { backgroundColor: t.accent }]}
            >
              <Ionicons name="add" size={19} color={t.card} />
              <Text style={{ color: t.card, fontSize: 13, fontWeight: "700" }}>Add</Text>
            </PressableScale>
          </View>

          {images.length === 0 ? (
            <View style={styles.emptyWrap}>
              <View style={[styles.emptyIcon, { backgroundColor: t.sidebar }]}>
                <Ionicons name="images-outline" size={28} color={t.sub} />
              </View>
              <Text style={{ color: t.text, fontSize: 17, fontWeight: "700" }}>Your gallery is empty</Text>
              <Text style={{ color: t.sub, fontSize: 13, lineHeight: 19, textAlign: "center", maxWidth: 280 }}>
                Add reference photos, snapshots, or inspiration to this note.
              </Text>
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel="Add photos to this note"
                onPress={onAddPhotos}
                style={[styles.emptyButton, { backgroundColor: t.accent }]}
              >
                <Ionicons name="add" size={18} color={t.card} />
                <Text style={{ color: t.card, fontSize: 14, fontWeight: "700" }}>Add photos</Text>
              </PressableScale>
            </View>
          ) : (
            <FlatList
              data={images}
              keyExtractor={(uri, index) => `${index}:${uri}`}
              numColumns={3}
              columnWrapperStyle={styles.galleryRow}
              contentContainerStyle={styles.galleryContent}
              showsVerticalScrollIndicator={false}
              initialNumToRender={18}
              windowSize={7}
              renderItem={({ index }) => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Open photo preview"
                  onPress={() => { setPreviewIndex(index); setActionsOpen(false); }}
                  style={[styles.thumbnail, { backgroundColor: t.sidebar }]}
                >
                  <Image source={{ uri: images[index] }} style={StyleSheet.absoluteFill} resizeMode="cover" />
                </Pressable>
              )}
            />
          )}
        </SafeAreaView>
      ) : (
        <View style={styles.previewScreen}>
          <FlatList
            style={styles.previewList}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            data={images}
            keyExtractor={(uri, index) => `${index}:${uri}`}
            initialScrollIndex={previewIndex}
            getItemLayout={(_, index) => ({ length: width, offset: width * index, index })}
            onMomentumScrollEnd={(event) => {
              setPreviewIndex(Math.round(event.nativeEvent.contentOffset.x / width));
              setActionsOpen(false);
            }}
            renderItem={({ item }) => (
              <View style={{ width, height, backgroundColor: "#000" }}>
                <Image
                  accessibilityLabel="Image preview"
                  source={{ uri: item }}
                  style={{ width, height }}
                  resizeMode="contain"
                />
              </View>
            )}
          />
          {actionsOpen && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close photo actions"
              onPress={() => setActionsOpen(false)}
              style={StyleSheet.absoluteFill}
            />
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back to image gallery"
            onPress={closePreview}
            style={[styles.previewControl, { top: insets.top + 8, left: 16 }]}
          >
            <Ionicons name="close" size={22} color="#FFFFFF" />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Edit photo"
            onPress={() => { setActionsOpen(false); setEditingIndex(previewIndex); }}
            style={[styles.editPreviewControl, { top: insets.top + 8, right: 68, borderColor: "#FFFFFF35" }]}
          >
            <Ionicons name="color-wand-outline" size={17} color="#FFFFFF" />
            <Text style={styles.editPreviewText}>Edit photo</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Photo actions"
            accessibilityState={{ expanded: actionsOpen }}
            onPress={() => setActionsOpen((open) => !open)}
            style={[styles.previewControl, { top: insets.top + 8, right: 16 }]}
            hitSlop={8}
          >
            <Ionicons name="ellipsis-horizontal" size={22} color="#FFFFFF" />
          </Pressable>
          {actionsOpen && (
            <View style={[styles.actionsMenu, { top: insets.top + 58, right: 16, backgroundColor: t.card, borderColor: t.border }]}>
              <PressableScale
                onPress={() => { setActionsOpen(false); onShare(images[previewIndex]); }}
                style={styles.actionItem}
              >
                <Ionicons name="share-outline" size={16} color={t.text} />
                <Text style={{ color: t.text, fontSize: 14 }}>Share photo</Text>
              </PressableScale>
              <PressableScale
                onPress={() => { setActionsOpen(false); onCopy(images[previewIndex]); }}
                style={styles.actionItem}
              >
                <Ionicons name="copy-outline" size={16} color={t.text} />
                <Text style={{ color: t.text, fontSize: 14 }}>Copy image</Text>
              </PressableScale>
              <PressableScale
                onPress={() => { onRemove(previewIndex); closePreview(); }}
                style={styles.actionItem}
              >
                <Ionicons name="trash-outline" size={16} color={t.danger} />
                <Text style={{ color: t.danger, fontSize: 14 }}>Delete photo</Text>
              </PressableScale>
            </View>
          )}
        </View>
      )}
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  previewScreen: { flex: 1, backgroundColor: "#000" },
  previewList: { flex: 1 },
  previewControl: {
    position: "absolute",
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.55)",
    borderRadius: 22,
  },
  editPreviewControl: {
    position: "absolute",
    height: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 12,
    backgroundColor: "rgba(0,0,0,0.65)",
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 22,
  },
  editPreviewText: { color: "#FFFFFF", fontSize: 12, fontWeight: "700" },
  actionsMenu: {
    position: "absolute",
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    padding: 6,
    minWidth: 160,
  },
  actionItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 8,
  },
  header: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
    gap: 10,
  },
  headerButton: {
    width: 40,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: { flex: 1, minWidth: 0, gap: 2 },
  addButton: {
    minHeight: 38,
    borderRadius: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
    gap: 3,
  },
  galleryContent: { padding: 4, paddingBottom: 24 },
  galleryRow: { justifyContent: "flex-start", gap: 4, marginBottom: 4 },
  thumbnail: {
    width: "32%",
    aspectRatio: 1,
    borderRadius: 4,
    overflow: "hidden",
  },
  emptyWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    padding: 28,
  },
  emptyIcon: {
    width: 64,
    height: 64,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  emptyButton: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 18,
    borderRadius: 12,
    marginTop: 6,
  },
});
