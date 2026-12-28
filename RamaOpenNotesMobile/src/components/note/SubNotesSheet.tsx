import React, { useState } from "react";
import { View, Text, TextInput, Pressable, StyleSheet, Alert } from "react-native";
import { BottomSheet } from "../BottomSheet";

interface SubNotesSheetProps {
  visible: boolean;
  theme: { bg: string; card: string; border: string; text: string; sub: string; accent: string; accentText: string };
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

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      accessibilityLabel="Close new subnote panel"
      sheetStyle={[styles.sheet, { backgroundColor: theme.card, borderTopColor: theme.border }]}
    >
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
            <Text style={[styles.createButtonText, { color: theme.accentText }]}>Create Note</Text>
          </Pressable>
        </View>
      </View>
    </BottomSheet>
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
