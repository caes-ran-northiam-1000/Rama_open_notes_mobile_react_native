import React, { useCallback, useEffect, useState } from "react";
import { View, Text, TextInput, Pressable, StyleSheet, Alert, Platform, KeyboardAvoidingView, Keyboard, Modal, ScrollView } from "react-native";
import { router, useLocalSearchParams, usePreventRemove } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useStore } from "../../../lib/useStore";
import { useTheme, useHeaderInset } from "../../../lib/hooks";
import { success } from "../../../lib/haptics";
import { EnrichedMarkdownText } from "react-native-enriched-markdown";

export default function SubNoteEditorScreen() {
  const { parentId, subnoteId } = useLocalSearchParams<{ parentId: string; subnoteId: string }>();
  const store = useStore();
  const t = useTheme();
  const headerInset = useHeaderInset();

  const parentNote = store.note(parentId);
  const subNote = parentNote?.subNotes?.find((sn: any) => sn.id === subnoteId);

  const [title, setTitle] = useState(subNote?.title ?? "");
  const [content, setContent] = useState(subNote?.content ?? "");
  const [isSaving, setIsSaving] = useState(false);
  const [allowExit, setAllowExit] = useState(false);
  const [formatToolbarOpen, setFormatToolbarOpen] = useState(false);
  const [titleModalVisible, setTitleModalVisible] = useState(false);
  const [tempTitle, setTempTitle] = useState("");
  const [isEditMode, setIsEditMode] = useState(false);

  const initialTitle = subNote?.title ?? "";
  const initialContent = subNote?.content ?? "";

  const hasUnsavedChanges = title !== initialTitle || content !== initialContent;

  const handleToggleMode = () => {
    if (hasUnsavedChanges) {
      Alert.alert(
        "Unsaved Changes",
        "You have unsaved changes. Please save before switching modes.",
        [
          { text: "Cancel", style: "cancel" },
          { text: "Save", onPress: async () => { await handleSave(); setIsEditMode(!isEditMode); } },
        ]
      );
    } else {
      setIsEditMode(!isEditMode);
    }
  };

  const handleSetTitle = () => {
    setTempTitle(title);
    setTitleModalVisible(true);
  };

  const handleSaveTitle = () => {
    if (tempTitle.trim()) {
      setTitle(tempTitle.trim());
    }
    setTitleModalVisible(false);
  };

  const handleFormat = (command: string) => {
    const text = content;
    let newText = text;

    switch (command) {
      case 'toggleBold':
        newText = text + '**bold**';
        break;
      case 'toggleItalic':
        newText = text + '*italic*';
        break;
      case 'toggleStrike':
        newText = text + '~~strike~~';
        break;
      case 'toggleCode':
        newText = text + '`code`';
        break;
      case 'toggleHeading':
        newText = text + '\n## ';
        break;
      case 'toggleList':
        newText = text + '\n- ';
        break;
      case 'toggleBlockquote':
        newText = text + '\n> ';
        break;
    }

    setContent(newText);
    setFormatToolbarOpen(false);
  };

  useEffect(() => {
    if (!parentNote || !subNote) {
      Alert.alert("Note not found", "The parent note or sub-note could not be found.", [
        { text: "OK", onPress: () => router.back() },
      ]);
    }
  }, [parentNote, subNote]);

  const handleSave = useCallback(async () => {
    if (!parentNote || !subNote) return;
    if (isSaving) return;
    setIsSaving(true);
    try {
      store.updateSubNote(parentId, subnoteId, { title, content });
      success();
    } catch {
      Alert.alert("Save failed", "Could not save your changes. Please try again.");
    } finally {
      setIsSaving(false);
    }
  }, [parentNote, subNote, parentId, subnoteId, title, content, isSaving, store]);

  usePreventRemove(hasUnsavedChanges && !allowExit, ({ repeat }) => {
    Alert.alert(
      "Unsaved Changes",
      "You have unsaved changes. What would you like to do?",
      [
        { text: "Discard", style: "destructive", onPress: () => { setTitle(initialTitle); setContent(initialContent); setAllowExit(true); router.back(); } },
        { text: "Save", onPress: async () => { await handleSave(); setAllowExit(true); router.back(); } },
        { text: "Cancel", style: "cancel" },
      ]
    );
  });

  if (!parentNote || !subNote) {
    return (
      <View style={[styles.root, { backgroundColor: t.bg }]}>
        <Text style={{ color: t.text }}>Loading...</Text>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={[styles.root, { backgroundColor: t.bg }]} behavior={Platform.OS === "ios" ? "padding" : "height"} keyboardVerticalOffset={Platform.OS === "ios" ? 0 : 20}>
      <View style={[styles.modeBar, { backgroundColor: t.bg, paddingTop: headerInset }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Save and go back"
          onPress={() => { Keyboard.dismiss(); router.back(); }}
          hitSlop={8}
          style={styles.compactButton}
        >
          <Ionicons name="chevron-back" size={16} color={t.accent} />
        </Pressable>
        <View style={styles.modeActions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Save note"
            accessibilityState={{ busy: isSaving }}
            disabled={isSaving}
            onPress={handleSave}
            hitSlop={8}
            style={{ minHeight: 32, justifyContent: "center", paddingHorizontal: 2 }}
          >
            <View style={[styles.formatToggle, { backgroundColor: t.card }]}>
              <Text style={{ color: t.accent, fontSize: 9, fontWeight: "700" }}>{isSaving ? "Saving..." : "save"}</Text>
            </View>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Set title"
            onPress={handleSetTitle}
            hitSlop={8}
            style={styles.toolToggle}
          >
            <View style={[styles.formatToggle, { backgroundColor: t.card }]}>
              <Text style={{ color: t.accent, fontSize: 9, fontWeight: "700" }}>set title</Text>
            </View>
          </Pressable>
          {isEditMode && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Text formatting"
              accessibilityState={{ expanded: formatToolbarOpen }}
              onPress={() => setFormatToolbarOpen((open) => !open)}
              hitSlop={8}
              style={styles.toolToggle}
            >
              <View style={[styles.formatToggle, { backgroundColor: t.card }]}>
                <Text style={{ color: t.accent, fontSize: 9, fontWeight: "700" }}>Aa</Text>
              </View>
            </Pressable>
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={isEditMode ? "Preview" : "Edit"}
            onPress={handleToggleMode}
            hitSlop={8}
            style={styles.toolToggle}
          >
            <View style={[styles.formatToggle, { backgroundColor: t.card }]}>
              <Text style={{ color: t.accent, fontSize: 9, fontWeight: "700" }}>{isEditMode ? "preview" : "edit"}</Text>
            </View>
          </Pressable>
        </View>
      </View>

      <View style={{ flex: 1 }}>
        {isEditMode && formatToolbarOpen && (
          <View style={[styles.formatToolbarPill, { backgroundColor: t.card, borderColor: t.border }]}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ alignItems: "center", gap: 4, paddingHorizontal: 12, paddingVertical: 8 }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Bold"
                onPress={() => handleFormat('toggleBold')}
                style={[styles.formatButton, { backgroundColor: t.bg, borderColor: t.border }]}
              >
                <Text style={{ color: t.text, fontSize: 12, fontWeight: "700" }}>B</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Italic"
                onPress={() => handleFormat('toggleItalic')}
                style={[styles.formatButton, { backgroundColor: t.bg, borderColor: t.border }]}
              >
                <Text style={{ color: t.text, fontSize: 12, fontStyle: "italic" }}>I</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Strikethrough"
                onPress={() => handleFormat('toggleStrike')}
                style={[styles.formatButton, { backgroundColor: t.bg, borderColor: t.border }]}
              >
                <Text style={{ color: t.text, fontSize: 12, textDecorationLine: "line-through" }}>S</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Code"
                onPress={() => handleFormat('toggleCode')}
                style={[styles.formatButton, { backgroundColor: t.bg, borderColor: t.border }]}
              >
                <Text style={{ color: t.text, fontSize: 12, fontFamily: "monospace" }}>&lt;&gt;</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Heading"
                onPress={() => handleFormat('toggleHeading')}
                style={[styles.formatButton, { backgroundColor: t.bg, borderColor: t.border }]}
              >
                <Text style={{ color: t.text, fontSize: 12, fontWeight: "700" }}>H</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="List"
                onPress={() => handleFormat('toggleList')}
                style={[styles.formatButton, { backgroundColor: t.bg, borderColor: t.border }]}
              >
                <Text style={{ color: t.text, fontSize: 12 }}>•</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Blockquote"
                onPress={() => handleFormat('toggleBlockquote')}
                style={[styles.formatButton, { backgroundColor: t.bg, borderColor: t.border }]}
              >
                <Text style={{ color: t.text, fontSize: 12 }}>&quot;</Text>
              </Pressable>
            </ScrollView>
          </View>
        )}
        {isEditMode ? (
          <TextInput
            style={[styles.contentInput, { color: t.text }]}
            placeholder="Write your note in markdown..."
            placeholderTextColor={t.sub}
            multiline
            value={content}
            onChangeText={setContent}
            autoFocus
            textAlignVertical="top"
          />
        ) : (
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16 }}>
            <EnrichedMarkdownText
              markdown={content}
              markdownStyle={{ paragraph: { color: t.text, fontSize: 16, lineHeight: 24 } }}
            />
          </ScrollView>
        )}
      </View>

      <Modal visible={titleModalVisible} transparent animationType="fade" onRequestClose={() => setTitleModalVisible(false)}>
        <Pressable style={styles.modalOverlay} onPress={() => setTitleModalVisible(false)}>
          <View style={[styles.modalContent, { backgroundColor: t.card, borderColor: t.border }]}>
            <Text style={[styles.modalTitle, { color: t.text }]}>Set Title</Text>
            <TextInput
              style={[styles.modalInput, { color: t.text, borderColor: t.border }]}
              placeholder="Enter title..."
              placeholderTextColor={t.sub}
              value={tempTitle}
              onChangeText={setTempTitle}
              autoFocus
            />
            <View style={styles.modalButtons}>
              <Pressable onPress={() => setTitleModalVisible(false)} style={[styles.modalButton, { borderColor: t.border }]}>
                <Text style={{ color: t.text }}>Cancel</Text>
              </Pressable>
              <Pressable onPress={handleSaveTitle} style={[styles.modalButton, styles.modalButtonPrimary, { backgroundColor: t.accent }]}>
                <Text style={{ color: t.accentText, fontWeight: "600" }}>Save</Text>
              </Pressable>
            </View>
          </View>
        </Pressable>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  modeBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingBottom: 8,
  },
  compactButton: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  modeActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    marginLeft: 4,
  },
  formatToggle: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    paddingHorizontal: 3,
    paddingVertical: 1,
    borderRadius: 6,
    minHeight: 20,
  },
  toolToggle: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  formatToolbarPill: {
    marginHorizontal: 12,
    marginTop: 8,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  formatButton: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    minWidth: 36,
    alignItems: "center",
  },
  contentInput: {
    flex: 1,
    fontSize: 16,
    lineHeight: 24,
    padding: 16,
    fontFamily: "RamaDefault",
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
  },
  modalContent: {
    width: "100%",
    maxWidth: 320,
    borderRadius: 16,
    padding: 20,
    borderWidth: StyleSheet.hairlineWidth,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: "700",
    marginBottom: 16,
  },
  modalInput: {
    fontSize: 16,
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    marginBottom: 16,
  },
  modalButtons: {
    flexDirection: "row",
    gap: 12,
  },
  modalButton: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: "center",
    borderWidth: StyleSheet.hairlineWidth,
  },
  modalButtonPrimary: {
    borderWidth: 0,
  },
});
