import React, { useState, useEffect, useCallback, useRef } from "react";
import { View, Text, Pressable, StyleSheet, ScrollView, TextInput, Alert, Modal, KeyboardAvoidingView, Keyboard, Platform, Share, Dimensions } from "react-native";
import type { ScrollViewInstance, TextInputInstance } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { BottomSheet } from "../../../../components/BottomSheet";
import * as Clipboard from "expo-clipboard";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { useStore } from "../../../../lib/useStore";
import { useTheme, useHeaderInset } from "../../../../lib/hooks";
import { success, warn } from "../../../../lib/haptics";
import { EnrichedMarkdownText } from "react-native-enriched-markdown";
import { noteToHtml } from "../../../../lib/noteHtml";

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
  const [isEditMode, setIsEditMode] = useState(false);
  const [formatToolbarOpen, setFormatToolbarOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const optionsPanelHeight = Math.round(Dimensions.get("window").height * 0.65);
  const [historyOpen, setHistoryOpen] = useState(false);
  const historyPanelHeight = Math.round(Dimensions.get("window").height * 0.65);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [findIndex, setFindIndex] = useState(0);
  const editorRef = useRef<TextInputInstance | null>(null);
  const scrollRef = useRef<ScrollViewInstance | null>(null);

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
    if (!collection || !note) return false;
    setIsSaving(true);
    try {
      store.updateCollectionNote(parentId, collectionId, noteId, { title, content });
      setHasUnsavedChanges(false);
      success();
      return true;
    } catch {
      Alert.alert("Save failed", "Could not save your changes. Please try again.");
      return false;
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
          { text: "Save", onPress: async () => { if (await handleSave()) { allowExitRef.current = true; router.back(); } } },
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

  const handleExport = async (extension: string, mimeType: string, body: string) => {
    try {
      if (!FileSystem.cacheDirectory) throw new Error("Export storage is unavailable.");
      const baseName = (title || "note").replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-").toLowerCase() || "note";
      const path = `${FileSystem.cacheDirectory}${baseName}.${extension}`;
      await FileSystem.writeAsStringAsync(path, body);
      if (!(await Sharing.isAvailableAsync())) {
        Alert.alert("Sharing unavailable", "This device does not currently provide a share service.");
        return;
      }
      await Sharing.shareAsync(path, { mimeType, dialogTitle: `Export ${title || "note"}` });
      success();
    } catch (error) {
      Alert.alert("Export failed", error instanceof Error ? error.message : "Could not export this note.");
    }
  };

  const jumpToText = (index: number) => {
    const line = content.slice(0, index).split("\n").length - 1;
    scrollRef.current?.scrollTo({ y: Math.max(0, line * 26), animated: true });
  };

  if (!collection || !note) {
    return (
      <View style={[styles.container, { backgroundColor: t.bg }]}>
        <Text style={{ color: t.text }}>Note not found</Text>
      </View>
    );
  }

  const searchResults: number[] = [];
  if (findQuery.trim()) {
    const query = findQuery.trim().toLocaleLowerCase();
    const searchableContent = content.toLocaleLowerCase();
    let from = 0;
    while (searchResults.length < 20) {
      const index = searchableContent.indexOf(query, from);
      if (index < 0) break;
      searchResults.push(index);
      from = index + query.length;
    }
  }
  const stepFind = (direction: number) => {
    if (!searchResults.length) return;
    const nextIndex = (findIndex + direction + searchResults.length) % searchResults.length;
    setFindIndex(nextIndex);
    jumpToText(searchResults[nextIndex]);
  };
  const textOptionGroups: {
    title: string;
    items: { label: string; icon: React.ComponentProps<typeof Ionicons>["name"]; onPress: () => void }[];
  }[] = [
    {
      title: "EDIT",
      items: [
        { label: "Revision history", icon: "time-outline", onPress: () => setHistoryOpen(true) },
        { label: "Find in note", icon: "search-outline", onPress: () => { setFindQuery(""); setFindIndex(0); setFindOpen(true); } },
      ],
    },
    {
      title: "SHARE & EXPORT",
      items: [
        { label: "Share note", icon: "share-outline", onPress: () => {
          void Share.share({ message: `# ${title || "Untitled"}\n\n${content}` }).catch(() => {
            Alert.alert("Share failed", "Could not share this note.");
          });
        } },
        { label: "Copy as plain text", icon: "copy-outline", onPress: () => {
          void Clipboard.setStringAsync(`# ${title || "Untitled"}\n\n${content}`).then(success).catch(() => {
            Alert.alert("Copy failed", "Could not copy this note to the clipboard.");
          });
        } },
        { label: "Copy as HTML", icon: "code-slash-outline", onPress: () => {
          void Clipboard.setStringAsync(noteToHtml(title || "Untitled", content)).then(success).catch(() => {
            Alert.alert("Copy failed", "Could not copy HTML to the clipboard.");
          });
        } },
        { label: "Export Obsidian", icon: "logo-markdown", onPress: () => {
          const date = new Date(note.createdAt).toISOString().slice(0, 10);
          const frontMatter = `---\ntitle: "${(title || "Untitled").replace(/"/g, '\\"')}"\ncreated: ${date}\nupdated: ${new Date(note.updatedAt).toISOString().slice(0, 10)}\n---\n\n`;
          void handleExport("md", "text/markdown", `${frontMatter}${content}`);
        } },
      ],
    },
  ];

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: t.bg }]}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      keyboardVerticalOffset={Platform.OS === "ios" ? headerInset : 0}
    >
      <View style={[styles.header, { backgroundColor: t.sidebar, paddingTop: headerInset }]}>
        {findOpen ? (
          <View style={styles.findHeader}>
            <Pressable onPress={handleBack} hitSlop={8} style={styles.compactButton}>
              <Ionicons name="chevron-back" size={18} color={t.accent} />
            </Pressable>
            <View style={[styles.findInputWrap, { backgroundColor: t.card, borderColor: t.border }]}>
              <Ionicons name="search-outline" size={16} color={t.sub} />
              <TextInput
                accessibilityLabel="Find in note"
                style={[styles.findInput, { color: t.text }]}
                placeholder="Find in note"
                placeholderTextColor={t.sub}
                value={findQuery}
                onChangeText={(value) => {
                  setFindQuery(value);
                  setFindIndex(0);
                  const query = value.trim().toLocaleLowerCase();
                  if (query) {
                    const index = content.toLocaleLowerCase().indexOf(query);
                    if (index >= 0) jumpToText(index);
                  }
                }}
                onSubmitEditing={() => stepFind(1)}
                returnKeyType="search"
                autoFocus
              />
            </View>
            <Text accessibilityLiveRegion="polite" style={[styles.findCount, { color: t.sub }]}>
              {searchResults.length ? `${Math.min(findIndex + 1, searchResults.length)}/${searchResults.length}` : "0/0"}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Previous match"
              accessibilityState={{ disabled: !searchResults.length }}
              disabled={!searchResults.length}
              onPress={() => stepFind(-1)}
              hitSlop={6}
              style={styles.findNavButton}
            >
              <Ionicons name="chevron-up" size={18} color={searchResults.length ? t.accent : t.sub} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Next match"
              accessibilityState={{ disabled: !searchResults.length }}
              disabled={!searchResults.length}
              onPress={() => stepFind(1)}
              hitSlop={6}
              style={styles.findNavButton}
            >
              <Ionicons name="chevron-down" size={18} color={searchResults.length ? t.accent : t.sub} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close search"
              onPress={() => { Keyboard.dismiss(); setFindOpen(false); setFindQuery(""); setFindIndex(0); }}
              hitSlop={6}
              style={styles.findNavButton}
            >
              <Ionicons name="close" size={18} color={t.sub} />
            </Pressable>
          </View>
        ) : (
          <>
            <Pressable onPress={handleBack} hitSlop={8} style={styles.compactButton}>
              <Ionicons name="chevron-back" size={18} color={t.accent} />
            </Pressable>
            <View style={styles.modeActions}>
          {isEditMode && (
            <>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={isSaving ? "Saving note" : "Save note"}
                accessibilityState={{ disabled: isSaving }}
                disabled={isSaving}
                onPress={() => { void handleSave(); }}
                hitSlop={6}
                style={styles.modeSwitch}
              >
                <Text style={{ color: t.accent, fontSize: 12, fontWeight: "700" }}>{isSaving ? "Saving" : "Save"}</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Set note title"
                onPress={() => { setNewTitle(title); setShowTitleModal(true); setFormatToolbarOpen(false); }}
                hitSlop={6}
                style={styles.modeSwitch}
              >
                <Ionicons name="text-outline" size={15} color={t.accent} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={formatToolbarOpen ? "Hide formatting toolbar" : "Show formatting toolbar"}
                accessibilityState={{ expanded: formatToolbarOpen }}
                onPress={() => setFormatToolbarOpen((open) => !open)}
                hitSlop={6}
                style={styles.modeSwitch}
              >
                <Ionicons name="text" size={15} color={t.accent} />
              </Pressable>
            </>
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={isEditMode ? "Preview note" : "Edit note"}
            onPress={() => {
              if (hasUnsavedChanges) {
                Alert.alert(
                  "Unsaved Changes",
                  "Save your changes before switching modes?",
                  [
                    { text: "Discard", style: "destructive", onPress: () => { setTitle(note.title); setContent(note.content); setHasUnsavedChanges(false); setFormatToolbarOpen(false); setIsEditMode(false); } },
                    { text: "Save", onPress: async () => { if (await handleSave()) { setFormatToolbarOpen(false); setIsEditMode(false); } } },
                    { text: "Cancel", style: "cancel" },
                  ]
                );
              } else {
                setIsEditMode(!isEditMode);
                setFormatToolbarOpen(false);
              }
            }}
            hitSlop={8}
            style={styles.modeSwitch}
          >
            {!isEditMode && <Ionicons name="create-outline" size={15} color={t.accent} />}
            <Text style={{ color: t.accent, fontSize: 12, fontWeight: "700" }}>{isEditMode ? "Preview" : "Edit"}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Text options"
            accessibilityState={{ expanded: optionsOpen }}
            onPress={() => setOptionsOpen(true)}
            hitSlop={8}
            style={styles.modeSwitch}
          >
            <Ionicons name="ellipsis-horizontal" size={17} color={t.accent} />
          </Pressable>
            </View>
          </>
        )}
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

      <ScrollView ref={scrollRef} style={styles.content} contentContainerStyle={styles.contentContainer}>
        {isEditMode ? (
          <TextInput
            ref={editorRef}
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
          <>
            {!!title.trim() && (
              <Text accessibilityRole="header" style={[styles.previewTitle, { color: t.text }]}>
                {title}
              </Text>
            )}
            {content ? (
              <EnrichedMarkdownText
                markdown={content}
                markdownStyle={{
                  paragraph: { color: t.text, fontSize: 16, lineHeight: 25, marginBottom: 12 },
                  h1: { color: t.text, fontSize: 28, lineHeight: 34, fontWeight: "700", marginTop: 18, marginBottom: 10 },
                  h2: { color: t.text, fontSize: 23, lineHeight: 29, fontWeight: "700", marginTop: 16, marginBottom: 8 },
                  h3: { color: t.text, fontSize: 19, lineHeight: 25, fontWeight: "700", marginTop: 14, marginBottom: 6 },
                  blockquote: { color: t.sub, backgroundColor: t.card, borderColor: t.accent, borderWidth: 3, borderRadius: 8, padding: 10, marginTop: 8, marginBottom: 12 },
                  list: { color: t.text, fontSize: 16, lineHeight: 24, itemSpacing: 4, marginBottom: 12 },
                  code: { color: t.accent, backgroundColor: t.card },
                  codeBlock: { color: t.text, backgroundColor: t.card, borderColor: t.border, borderRadius: 10, padding: 12, marginTop: 8, marginBottom: 12 },
                  link: { color: t.accent, underline: true },
                  thematicBreak: { color: t.border, marginTop: 12, marginBottom: 12 },
                  table: { color: t.text, borderColor: t.border, headerBackgroundColor: t.card, headerTextColor: t.text, rowEvenBackgroundColor: t.card },
                }}
              />
            ) : (
              <Text style={[styles.preview, { color: t.sub }]}>Empty note</Text>
            )}
          </>
        )}
      </ScrollView>

      <BottomSheet
        visible={optionsOpen}
        onClose={() => setOptionsOpen(false)}
        accessibilityLabel="Close text options"
        sheetStyle={[styles.optionsSheet, { height: optionsPanelHeight, paddingTop: 16, backgroundColor: t.card, borderColor: t.border }]}
      >
        {(closeSheet) => (
          <>
            <ScrollView>
              {textOptionGroups.map((group) => (
                <View key={group.title} style={{ marginBottom: 10 }}>
                  <Text style={[styles.groupLabel, { color: t.sub }]}>{group.title}</Text>
                  {group.items.map((item) => (
                    <Pressable
                      key={item.label}
                      accessibilityRole="button"
                      onPress={() => closeSheet(item.onPress)}
                      style={({ pressed }) => [styles.optionRow, { backgroundColor: pressed ? t.bg : "transparent" }]}
                    >
                      <Ionicons name={item.icon} size={19} color={t.accent} />
                      <Text style={{ color: t.text, fontSize: 14, flex: 1 }}>{item.label}</Text>
                    </Pressable>
                  ))}
                </View>
              ))}
            </ScrollView>
          </>
        )}
      </BottomSheet>

      <BottomSheet
        visible={historyOpen}
        onClose={() => setHistoryOpen(false)}
        accessibilityLabel="Close revision history"
        sheetStyle={[styles.historySheet, { height: historyPanelHeight, backgroundColor: t.card, borderColor: t.border }]}
      >
        {(closeSheet) => (
          <>
            <ScrollView style={{ flex: 1 }}>
              {[...(note.revisions ?? [])].reverse().length ? [...(note.revisions ?? [])].reverse().map((revision) => (
                <Pressable
                  key={revision.ts}
                  accessibilityRole="button"
                  onPress={() => Alert.alert("Restore this revision?", new Date(revision.ts).toLocaleString(), [
                    { text: "Cancel", style: "cancel" },
                    { text: "Restore", onPress: () => {
                      store.updateCollectionNote(parentId, collectionId, noteId, { title: revision.title, content: revision.content });
                      setTitle(revision.title);
                      setContent(revision.content);
                      closeSheet(() => setIsEditMode(true));
                      success();
                    } },
                  ])}
                  style={[styles.optionRow, { borderBottomColor: t.border, borderBottomWidth: StyleSheet.hairlineWidth }]}
                >
                  <Ionicons name="time-outline" size={19} color={t.accent} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: t.text, fontSize: 14 }}>{revision.title || "Untitled"}</Text>
                    <Text style={{ color: t.sub, fontSize: 11, marginTop: 2 }}>{new Date(revision.ts).toLocaleString()} · {revision.content.length} chars</Text>
                  </View>
                </Pressable>
              )) : <Text style={{ color: t.sub, paddingVertical: 12 }}>No revisions saved yet.</Text>}
            </ScrollView>
          </>
        )}
      </BottomSheet>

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
                <Text style={[styles.primaryButtonText, { color: t.accentText }]}>Set</Text>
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
  findHeader: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  findInputWrap: {
    flex: 1,
    minWidth: 0,
    height: 36,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
  },
  findInput: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 0,
    fontSize: 14,
  },
  findCount: {
    minWidth: 30,
    textAlign: "center",
    fontSize: 11,
    fontVariant: ["tabular-nums"],
  },
  findNavButton: {
    width: 28,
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
  formatToolbar: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(0,0,0,0.1)",
  },
  modeSwitch: {
    minWidth: 36,
    minHeight: 36,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 4,
  },
  optionsOverlay: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0,0,0,0.45)",
  },
  optionsSheet: {
    width: "100%",
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
    paddingBottom: 16,
  },
  groupLabel: {
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.8,
    marginTop: 10,
    marginBottom: 4,
  },
  optionRow: {
    minHeight: 46,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 10,
    borderRadius: 12,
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
  previewTitle: {
    fontSize: 25,
    lineHeight: 32,
    fontWeight: "700",
    marginBottom: 16,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "center",
    padding: 32,
  },
  bottomSheetOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "flex-end",
  },
  historySheet: {
    height: "65%",
    width: "100%",
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 20,
    paddingBottom: 28,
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
