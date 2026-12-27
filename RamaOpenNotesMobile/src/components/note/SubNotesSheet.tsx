import React, { useState } from "react";
import { View, Text, TextInput, Pressable, StyleSheet, Modal, Alert } from "react-native";
import { GestureDetector, Gesture } from "react-native-gesture-handler";

interface SubNotesSheetProps {
  visible: boolean;
  theme: { bg: string; card: string; border: string; text: string; sub: string; accent: string };
  onClose: () => void;
  onCreateSubNote: (title: string, content: string) => void;
}

export function SubNotesSheet({ visible, theme, onClose, onCreateSubNote }: SubNotesSheetProps) {
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");

  const handleCreate = () => {
    if (!title.trim()) {
      Alert.alert("Title required", "Please enter a title for your note.");
      return;
    }
    onCreateSubNote(title.trim(), content.trim());
    setTitle("");
    setContent("");
  };

  const swipeDownGesture = Gesture.Pan()
    .onEnd((e) => {
      if (e.translationY > 50) {
        onClose();
      }
    });

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.overlay} onPress={onClose}>
        <GestureDetector gesture={swipeDownGesture}>
          <Pressable style={[styles.sheet, { backgroundColor: theme.card, borderTopColor: theme.border }]} onPress={(e) => e.stopPropagation()}>
            <View style={styles.header}>
              <Text style={[styles.headerTitle, { color: theme.text }]}>New Note</Text>
            </View>

            <View style={styles.content}>
              <View style={[styles.createSection, { backgroundColor: theme.bg, borderColor: theme.border }]}>
                <TextInput
                  style={[styles.input, { color: theme.text, borderColor: theme.border }]}
                  placeholder="Note title"
                  placeholderTextColor={theme.sub}
                  value={title}
                  onChangeText={setTitle}
                />
                <TextInput
                  style={[styles.textArea, { color: theme.text, borderColor: theme.border }]}
                  placeholder="Note content (optional)"
                  placeholderTextColor={theme.sub}
                  value={content}
                  onChangeText={setContent}
                  multiline
                />
                <Pressable
                  style={[styles.createButton, { backgroundColor: theme.accent }]}
                  onPress={handleCreate}
                >
                  <Text style={styles.createButtonText}>Create Note</Text>
                </Pressable>
              </View>
            </View>
          </Pressable>
        </GestureDetector>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "flex-end",
  },
  sheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: "80%",
    borderWidth: 1,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
    paddingVertical: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(0,0,0,0.1)",
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: "700",
  },
  content: {
    padding: 16,
  },
  createSection: {
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 16,
  },
  input: {
    fontSize: 16,
    fontWeight: "600",
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    marginBottom: 12,
  },
  textArea: {
    fontSize: 14,
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    marginBottom: 12,
    minHeight: 80,
    textAlignVertical: "top",
  },
  createButton: {
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: "center",
  },
  createButtonText: {
    color: "#fff",
    fontSize: 16,
    fontWeight: "600",
  },
});
