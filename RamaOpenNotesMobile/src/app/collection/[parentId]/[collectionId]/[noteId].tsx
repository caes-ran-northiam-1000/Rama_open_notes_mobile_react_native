import React, { useState, useEffect, useCallback, useRef } from "react";
import { View, Text, Pressable, StyleSheet, ScrollView, TextInput, Alert, Modal, KeyboardAvoidingView, Platform } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useStore } from "../../../../lib/useStore";
import { useTheme, useHeaderInset } from "../../../../lib/hooks";
import { success, warn } from "../../../../lib/haptics";

export default function CollectionNoteEditor() {
  const { parentId, collectionId, noteId } = useLocalSearchParams<{ parentId: string; collectionId: string; noteId: string }>();
  const store = useStore();
  const t = useTheme();
  const headerInset = useHeaderInset();

  const collection = store.getCollection(parentId, collectionId);
  const note = collection?.notes.find((n: { id: string }) => n.id === noteId);

  const [title, setTitle] = useState(() => note?.title ?? "");
  const [content, setContent] = useState(() => note?.content ?? "");
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [showTitleModal, setShowTitleModal] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [isEditMode, setIsEditMode] = useState(true);
  const [formatToolbarOpen, setFormatToolbarOpen] = useState(false);

  const allowExitRef = useRef(false);
  const noteIdRef = useRef(noteId);

  useEffect(() => {
    noteIdRef.current = noteId;
  }, [noteId]);

  useEffect(() => {
    if (note && note.id === noteIdRef.current) {
      requestAnimationFrame(() => {
        setTitle(note.title);
        setContent(note.content);
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note?.id, note?.title, note?.content]);

  useEffect(() => {
    requestAnimationFrame(() => {
      setHasUnsavedChanges(title !== (note?.title ?? "") || content !== (note?.content ?? ""));
    });
  }, [title, content, note?.title, note?.content]);

  const handleSave = useCallback(async () => {
    if (!collection || !note) return;
    setIsSaving(true);
    try {
      store.updateCollectionNote(parentId, collectionId, noteId, { title, content });
      setHasUnsavedChanges(false);
      success();
    } catch {
      Alert.alert("Save failed", "Could not save your changes. Please try again.");
    } finally {
      setIsSaving(false);
    }
  }, [parentId, collectionId, noteId, title, content, store, collection, note]);

  const handleBack = useCallback(() => {
    if (hasUnsavedChanges && !allowExitRef.current) {
      Alert.alert(
        "Unsaved Changes",
        "You have unsaved changes. What would you like to do?",
        [
          { text: "Discard", style: "destructive", onPress: () => { setHasUnsavedChanges(false); allowExitRef.current = true; router.back(); } },
          { text: "Save", onPress: async () => { await handleSave(); allowExitRef.current = true; router.back(); } },
          { text: "Cancel", style: "cancel" },
        ]
      );
    } else {
      router.back();
    }
  }, [hasUnsavedChanges, handleSave]);

  const handleTitleChange = () => {
    if (newTitle.trim()) {
      setTitle(newTitle.trim());
      setShowTitleModal(false);
      setNewTitle("");
    }
  };

  const insertMarkdown = (prefix: string) => {
    setContent((prev: string) => prev + prefix);
  };

  if (!collection || !note) {
    return (
      <View style={[styles.container, { backgroundColor: t.bg }]}>
        <Text style={{ color: t.text }}>Note not found</Text>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: t.bg }]}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      keyboardVerticalOffset={Platform.OS === "ios" ? headerInset : 0}
    >
      <View style={[styles.header, { backgroundColor: t.sidebar, paddingTop: headerInset }]}>
        <Pressable onPress={handleBack} hitSlop={8} style={styles.compactButton}>
          <Ionicons name="chevron-back" size={18} color={t.accent} />
        </Pressable>

        <View style={styles.modeActions}>
          <Pressable
            onPress={handleSave}
            disabled={isSaving}
            hitSlop={8}
            style={{ minHeight: 24, justifyContent: "center", paddingHorizontal: 4 }}
          >
            <View style={[styles.formatToggle, { backgroundColor: t.card }]}>
              <Text style={{ color: t.accent, fontSize: 9, fontWeight: "700" }}>{isSaving ? "Saving..." : "save"}</Text>
            </View>
          </Pressable>

          <Pressable
            onPress={() => { setNewTitle(title); setShowTitleModal(true); }}
            hitSlop={8}
            style={{ minHeight: 24, justifyContent: "center", paddingHorizontal: 4 }}
          >
            <View style={[styles.formatToggle, { backgroundColor: t.card }]}>
              <Text style={{ color: t.accent, fontSize: 9, fontWeight: "700" }}>set title</Text>
            </View>
          </Pressable>

          {isEditMode && (
            <Pressable
              onPress={() => setFormatToolbarOpen((open) => !open)}
              hitSlop={8}
              style={{ minHeight: 24, justifyContent: "center", paddingHorizontal: 4 }}
            >
              <View style={[styles.formatToggle, { backgroundColor: t.card }]}>
                <Text style={{ color: t.accent, fontSize: 9, fontWeight: "700" }}>Aa</Text>
              </View>
            </Pressable>
          )}

          <Pressable
            onPress={() => {
              if (hasUnsavedChanges) {
                Alert.alert(
                  "Unsaved Changes",
                  "Save your changes before switching modes?",
                  [
                    { text: "Discard", style: "destructive", onPress: () => { setHasUnsavedChanges(false); setIsEditMode(!isEditMode); } },
                    { text: "Save", onPress: async () => { await handleSave(); setIsEditMode(!isEditMode); } },
                    { text: "Cancel", style: "cancel" },
                  ]
                );
              } else {
                setIsEditMode(!isEditMode);
              }
            }}
            hitSlop={8}
            style={{ minHeight: 24, justifyContent: "center", paddingHorizontal: 4 }}
          >
            <View style={[styles.formatToggle, { backgroundColor: t.card }]}>
              <Text style={{ color: t.accent, fontSize: 9, fontWeight: "700" }}>{isEditMode ? "preview" : "edit"}</Text>
            </View>
          </Pressable>
        </View>
      </View>

      {formatToolbarOpen && isEditMode && (
        <View style={[styles.formatToolbar, { backgroundColor: t.card, borderColor: t.border }]}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.formatToolbarContent}>
            {[
              { label: "B", action: () => insertMarkdown("**bold**") },
              { label: "I", action: () => insertMarkdown("*italic*") },
              { label: "S", action: () => insertMarkdown("~~strike~~") },
              { label: "<>", action: () => insertMarkdown("`code`") },
              { label: "H", action: () => insertMarkdown("## Heading") },
              { label: "•", action: () => insertMarkdown("- item") },
              { label: ">", action: () => insertMarkdown("> quote") },
            ].map((btn) => (
              <Pressable
                key={btn.label}
                onPress={() => { btn.action(); warn(); }}
                style={styles.formatButton}
              >
                <Text style={[styles.formatButtonText, { color: t.text }]}>{btn.label}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      )}

      <ScrollView style={styles.content} contentContainerStyle={styles.contentContainer}>
        {isEditMode ? (
          <TextInput
            style={[styles.editor, { color: t.text }]}
            placeholder="Start writing..."
            placeholderTextColor={t.sub}
            value={content}
            onChangeText={setContent}
            multiline
            autoFocus
            textAlignVertical="top"
          />
        ) : (
          <Text style={[styles.preview, { color: t.text }]}>
            {content || "Empty note"}
          </Text>
        )}
      </ScrollView>

      <Modal visible={showTitleModal} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: t.card }]}>
            <Text style={[styles.modalTitle, { color: t.text }]}>Set Title</Text>
            <TextInput
              style={[styles.input, { color: t.text, borderColor: t.border }]}
              placeholder="Note title"
              placeholderTextColor={t.sub}
              value={newTitle}
              onChangeText={setNewTitle}
              autoFocus
            />
            <View style={styles.buttonRow}>
              <Pressable
                style={[styles.secondaryButton, { borderColor: t.border }]}
                onPress={() => { setShowTitleModal(false); setNewTitle(""); }}
              >
                <Text style={[styles.secondaryButtonText, { color: t.text }]}>Cancel</Text>
              </Pressable>
              <Pressable
                style={[styles.primaryButton, { backgroundColor: t.accent }]}
                onPress={handleTitleChange}
              >
                <Text style={styles.primaryButtonText}>Set</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(0,0,0,0.1)",
  },
  compactButton: {
    width: 36,
    height: 36,
    justifyContent: "center",
    alignItems: "center",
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
  formatToolbar: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(0,0,0,0.1)",
  },
  formatToolbarContent: {
    flexDirection: "row",
    gap: 8,
  },
  formatButton: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  formatButtonText: {
    fontSize: 14,
    fontWeight: "700",
  },
  content: {
    flex: 1,
  },
  contentContainer: {
    padding: 16,
  },
  editor: {
    fontSize: 16,
    lineHeight: 24,
    minHeight: 400,
  },
  preview: {
    fontSize: 16,
    lineHeight: 24,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "center",
    padding: 32,
  },
  modalContent: {
    borderRadius: 20,
    padding: 24,
    gap: 16,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: "700",
  },
  input: {
    fontSize: 16,
    fontWeight: "600",
    padding: 14,
    borderRadius: 10,
    borderWidth: 1,
  },
  buttonRow: {
    flexDirection: "row",
    gap: 10,
  },
  primaryButton: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: "center",
  },
  primaryButtonText: {
    color: "#fff",
    fontSize: 16,
    fontWeight: "600",
  },
  secondaryButton: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: "center",
    borderWidth: 1,
  },
  secondaryButtonText: {
    fontSize: 16,
    fontWeight: "600",
  },
});
