import React, { useMemo, useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { uid } from "../../lib/id";
import type { NoteWidgetSubtask, NoteWidgetTask } from "../../lib/types";

type TasksTheme = {
  bg: string;
  card: string;
  sidebar: string;
  border: string;
  text: string;
  sub: string;
  accent: string;
  accentText: string;
  danger: string;
};

function currentTimestamp() {
  return Date.now();
}

interface NoteTasksSheetProps {
  visible: boolean;
  theme: TasksTheme;
  tasks: NoteWidgetTask[];
  folder: string;
  folders: string[];
  pinned: boolean;
  onClose: () => void;
  onChangeTasks: (tasks: NoteWidgetTask[]) => void;
  onChangeFolder: (folder: string) => void;
  onTogglePinned: () => void;
  onExportTasks: () => void;
  onImportTasks: () => void;
}

export function NoteTasksSheet({
  visible,
  theme,
  tasks,
  folder,
  folders,
  pinned,
  onClose,
  onChangeTasks,
  onChangeFolder,
  onTogglePinned,
  onExportTasks,
  onImportTasks,
}: NoteTasksSheetProps) {
  const [activeTab, setActiveTab] = useState<"open" | "completed">("open");
  const [taskDraft, setTaskDraft] = useState("");
  const [subtaskDraft, setSubtaskDraft] = useState("");
  const [expandedTaskId, setExpandedTaskId] = useState<string | null>(null);
  const [folderPickerOpen, setFolderPickerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [newestFirst, setNewestFirst] = useState(true);

  const visibleTasks = useMemo(() => {
    const matches = tasks.filter((task) => task.done === (activeTab === "completed"));
    return newestFirst ? matches : [...matches].reverse();
  }, [activeTab, newestFirst, tasks]);
  const uniqueFolders = [...new Set(folders.filter(Boolean))];
  const folderOptions = ["", ...uniqueFolders];

  const addTask = () => {
    const text = taskDraft.trim();
    if (!text) return;
    onChangeTasks([{ id: uid(), text, done: false, notes: "", subtasks: [], createdAt: currentTimestamp(), completedAt: null }, ...tasks]);
    setTaskDraft("");
  };

  const updateTask = (taskId: string, patch: Partial<NoteWidgetTask>) => {
    onChangeTasks(tasks.map((task) => task.id === taskId ? { ...task, ...patch } : task));
  };

  const toggleTask = (taskId: string) => {
    const completedAt = currentTimestamp();
    onChangeTasks(tasks.map((task) => task.id === taskId
      ? { ...task, done: !task.done, completedAt: task.done ? null : completedAt }
      : task));
  };

  const addSubtask = (taskId: string) => {
    const text = subtaskDraft.trim();
    if (!text) return;
    const subtask: NoteWidgetSubtask = { id: uid(), text, done: false };
    onChangeTasks(tasks.map((task) => task.id === taskId
      ? { ...task, subtasks: [...(task.subtasks ?? []), subtask] }
      : task));
    setSubtaskDraft("");
  };

  const removeTask = (task: NoteWidgetTask) => {
    Alert.alert("Delete task?", `"${task.text}" will be removed from this note.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          onChangeTasks(tasks.filter((item) => item.id !== task.id));
          if (expandedTaskId === task.id) setExpandedTaskId(null);
        },
      },
    ]);
  };

  return (
    <Modal
      accessibilityViewIsModal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
      onDismiss={() => {
        setFolderPickerOpen(false);
        setSettingsOpen(false);
        setExpandedTaskId(null);
      }}
    >
      <SafeAreaView style={{ flex: 1, backgroundColor: theme.bg }} edges={["top", "right", "bottom", "left"]}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
          <View style={styles.header}>
            <View style={styles.headerTop}>
              <Text style={[styles.eyebrow, { color: theme.accent }]}>WORKSPACE</Text>
              <View style={styles.headerActions}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={pinned ? "Unpin this note" : "Pin this note"}
                  accessibilityState={{ selected: pinned }}
                  onPress={onTogglePinned}
                  style={[styles.headerButton, { backgroundColor: theme.card, borderColor: theme.border }]}
                >
                  <Ionicons name={pinned ? "pin" : "pin-outline"} size={22} color={pinned ? theme.accent : theme.sub} />
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={settingsOpen ? "Close task settings" : "Task settings"}
                  accessibilityState={{ expanded: settingsOpen }}
                  onPress={() => setSettingsOpen((open) => !open)}
                  style={[styles.headerButton, { backgroundColor: theme.card, borderColor: theme.border }]}
                >
                  <Ionicons name="settings-sharp" size={22} color={theme.sub} />
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close Tasks"
                  onPress={onClose}
                  style={[styles.headerButton, { backgroundColor: theme.card, borderColor: theme.border }]}
                >
                  <Ionicons name="close" size={22} color={theme.text} />
                </Pressable>
              </View>
            </View>
            <View style={styles.titleRow}>
              <Text style={[styles.title, { color: theme.text }]}>Tasks</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Task workspace folder: ${folder || "Default"}`}
                accessibilityState={{ expanded: folderPickerOpen }}
                onPress={() => {
                  setSettingsOpen(false);
                  setFolderPickerOpen((open) => !open);
                }}
                style={[styles.folderButton, { backgroundColor: theme.card, borderColor: theme.border }]}
              >
                <Ionicons name="folder" size={20} color={theme.accent} />
                <Text style={{ color: theme.text, fontSize: 16, flexShrink: 1 }} numberOfLines={1}>{folder || "Default"}</Text>
                <Ionicons name={folderPickerOpen ? "chevron-up" : "chevron-down"} size={19} color={theme.sub} />
              </Pressable>
            </View>
            {folderPickerOpen && (
              <View style={[styles.popover, { backgroundColor: theme.card, borderColor: theme.border }]}>
                {folderOptions.map((option, index) => {
                  const selected = option === folder;
                  return (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      key={`${option || "default"}-${index}`}
                      onPress={() => {
                        onChangeFolder(option);
                        setFolderPickerOpen(false);
                      }}
                      style={[styles.popoverOption, { borderBottomColor: theme.border }]}
                    >
                      <Ionicons name="folder-outline" size={17} color={selected ? theme.accent : theme.sub} />
                      <Text style={{ flex: 1, color: selected ? theme.accent : theme.text, fontSize: 14 }}>{option || "Default"}</Text>
                      {selected && <Ionicons name="checkmark" size={17} color={theme.accent} />}
                    </Pressable>
                  );
                })}
              </View>
            )}
            {settingsOpen && (
              <View style={[styles.settingsPanel, { backgroundColor: theme.card, borderColor: theme.border }]}>
                <View style={styles.settingsRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: theme.text, fontSize: 14, fontWeight: "600" }}>Sort tasks</Text>
                    <Text style={{ color: theme.sub, fontSize: 12, marginTop: 3 }}>New tasks appear first by default</Text>
                  </View>
                  <Pressable
                    accessibilityRole="switch"
                    accessibilityLabel="Show newest tasks first"
                    accessibilityState={{ checked: newestFirst }}
                    onPress={() => setNewestFirst((value) => !value)}
                    style={[styles.sortButton, { backgroundColor: newestFirst ? theme.accent + "22" : theme.sidebar }]}
                  >
                    <Text style={{ color: newestFirst ? theme.accent : theme.sub, fontSize: 12, fontWeight: "700" }}>
                      {newestFirst ? "Newest first" : "Oldest first"}
                    </Text>
                  </Pressable>
                </View>
                <View style={styles.exchangeActions}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Import tasks"
                    onPress={onImportTasks}
                    style={[styles.exchangeButton, { backgroundColor: theme.sidebar }]}
                  >
                    <Ionicons name="download-outline" size={18} color={theme.accent} />
                    <Text style={{ color: theme.text, fontSize: 13, fontWeight: "600" }}>Import</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Export tasks"
                    onPress={onExportTasks}
                    style={[styles.exchangeButton, { backgroundColor: theme.sidebar }]}
                  >
                    <Ionicons name="share-outline" size={18} color={theme.accent} />
                    <Text style={{ color: theme.text, fontSize: 13, fontWeight: "600" }}>Export</Text>
                  </Pressable>
                </View>
              </View>
            )}
          </View>

          <View style={{ flex: 1 }}>
            <View style={[styles.addTaskRow, { backgroundColor: theme.card, borderColor: theme.border }]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Add task"
                onPress={addTask}
                style={[styles.addTaskButton, { backgroundColor: theme.accent }]}
              >
                <Ionicons name="add" size={25} color={theme.accentText} />
              </Pressable>
              <TextInput
                accessibilityLabel="New task"
                value={taskDraft}
                onChangeText={setTaskDraft}
                onSubmitEditing={addTask}
                placeholder="What are you working on?"
                placeholderTextColor={theme.sub}
                returnKeyType="done"
                style={{ flex: 1, color: theme.text, fontSize: 17, paddingVertical: 8 }}
              />
            </View>

            <View style={[styles.tabs, { backgroundColor: theme.card, borderColor: theme.border }]}>
              {(["open", "completed"] as const).map((tab) => {
                const selected = activeTab === tab;
                const count = tasks.filter((task) => task.done === (tab === "completed")).length;
                return (
                  <Pressable
                    accessibilityRole="tab"
                    accessibilityState={{ selected }}
                    key={tab}
                    onPress={() => setActiveTab(tab)}
                    style={[styles.tab, selected && { backgroundColor: theme.sidebar }]}
                  >
                    <Ionicons
                      name={tab === "open" ? "list-outline" : "checkmark-circle-outline"}
                      size={20}
                      color={selected ? theme.text : theme.sub}
                    />
                    <Text style={{ color: selected ? theme.text : theme.sub, fontSize: 15, fontWeight: selected ? "600" : "400" }}>
                      {tab === "open" ? "Open" : "Completed"}{count ? ` (${count})` : ""}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <ScrollView
              style={{ flex: 1 }}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.taskList}
              showsVerticalScrollIndicator={false}
            >
              {visibleTasks.length === 0 ? (
                <View style={styles.emptyState}>
                  <Ionicons name={activeTab === "open" ? "checkmark-done-outline" : "list-outline"} size={36} color={theme.sub} />
                  <Text style={{ color: theme.sub, fontSize: 15, marginTop: 10 }}>
                    {activeTab === "open" ? "Nothing open. Add a task above." : "Completed tasks will appear here."}
                  </Text>
                </View>
              ) : visibleTasks.map((task) => {
                const expanded = expandedTaskId === task.id;
                return (
                  <View key={task.id} style={[styles.taskCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
                    <View style={styles.taskHeader}>
                      <Pressable
                        accessibilityRole="checkbox"
                        accessibilityLabel={`${task.done ? "Reopen" : "Complete"} ${task.text || "task"}`}
                        accessibilityState={{ checked: task.done }}
                        onPress={() => toggleTask(task.id)}
                        style={styles.checkButton}
                      >
                        <Ionicons
                          name={task.done ? "checkmark-circle" : "ellipse-outline"}
                          size={38}
                          color={task.done ? theme.accent : theme.sub}
                        />
                      </Pressable>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={[styles.taskTitle, { color: task.done ? theme.sub : theme.text, textDecorationLine: task.done ? "line-through" : "none" }]}>
                          {task.text}
                        </Text>
                        {!!task.sharedFolderName && task.sharedFolderName !== (folder || "Default") && (
                          <Text style={{ color: theme.sub, fontSize: 10, marginTop: 3 }} numberOfLines={1}>
                            <Ionicons name="folder-outline" size={11} color={theme.sub} /> {task.sharedFolderName}
                          </Text>
                        )}
                      </View>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`${expanded ? "Hide" : "Show"} details for ${task.text}`}
                        accessibilityState={{ expanded }}
                        onPress={() => {
                          setSubtaskDraft("");
                          setExpandedTaskId(expanded ? null : task.id);
                        }}
                        style={[styles.taskAction, { backgroundColor: theme.sidebar }]}
                      >
                        <Ionicons name="information-circle-outline" size={23} color={theme.sub} />
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Delete ${task.text}`}
                        onPress={() => removeTask(task)}
                        style={[styles.taskAction, { backgroundColor: theme.danger + "20" }]}
                      >
                        <Ionicons name="trash-outline" size={21} color={theme.danger} />
                      </Pressable>
                    </View>
                    {expanded && (
                      <View style={styles.taskDetails}>
                        <TextInput
                          accessibilityLabel={`Edit task title: ${task.text}`}
                          value={task.text}
                          onChangeText={(text) => updateTask(task.id, { text })}
                          placeholder="Task title"
                          placeholderTextColor={theme.sub}
                          style={[styles.taskTitleInput, { color: theme.text, backgroundColor: theme.sidebar }]}
                        />
                        <TextInput
                          accessibilityLabel={`Notes for ${task.text}`}
                          value={task.notes ?? ""}
                          onChangeText={(notes) => updateTask(task.id, { notes })}
                          placeholder="Add notes..."
                          placeholderTextColor={theme.sub}
                          multiline
                          textAlignVertical="top"
                          style={[styles.notesInput, { color: theme.text, backgroundColor: theme.sidebar }]}
                        />
                        {(task.subtasks ?? []).map((subtask) => (
                          <View key={subtask.id} style={[styles.subtaskRow, { backgroundColor: theme.sidebar }]}>
                            <Pressable
                              accessibilityRole="checkbox"
                              accessibilityLabel={`${subtask.done ? "Reopen" : "Complete"} subtask ${subtask.text}`}
                              accessibilityState={{ checked: subtask.done }}
                              onPress={() => updateTask(task.id, {
                                subtasks: (task.subtasks ?? []).map((item) => item.id === subtask.id ? { ...item, done: !item.done } : item),
                              })}
                            >
                              <Ionicons name={subtask.done ? "checkmark-circle" : "ellipse-outline"} size={23} color={subtask.done ? theme.accent : theme.sub} />
                            </Pressable>
                            <Text style={{ flex: 1, color: subtask.done ? theme.sub : theme.text, fontSize: 14, textDecorationLine: subtask.done ? "line-through" : "none" }}>
                              {subtask.text}
                            </Text>
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel={`Delete subtask ${subtask.text}`}
                              onPress={() => updateTask(task.id, { subtasks: (task.subtasks ?? []).filter((item) => item.id !== subtask.id) })}
                              hitSlop={8}
                            >
                              <Ionicons name="close" size={18} color={theme.sub} />
                            </Pressable>
                          </View>
                        ))}
                        <View style={[styles.addSubtaskRow, { backgroundColor: theme.sidebar }]}>
                          <Ionicons name="add-circle-outline" size={21} color={theme.sub} />
                          <TextInput
                            accessibilityLabel={`New subtask for ${task.text}`}
                            value={subtaskDraft}
                            onChangeText={setSubtaskDraft}
                            onSubmitEditing={() => addSubtask(task.id)}
                            placeholder="Add subtask..."
                            placeholderTextColor={theme.sub}
                            returnKeyType="done"
                            style={{ flex: 1, color: theme.text, fontSize: 14, paddingVertical: 5 }}
                          />
                          {!!subtaskDraft.trim() && (
                            <Pressable accessibilityRole="button" accessibilityLabel="Add subtask" onPress={() => addSubtask(task.id)} hitSlop={8}>
                              <Ionicons name="arrow-up-circle" size={22} color={theme.accent} />
                            </Pressable>
                          )}
                        </View>
                      </View>
                    )}
                  </View>
                );
              })}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 10 },
  headerTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  eyebrow: { fontSize: 11, letterSpacing: 4, fontWeight: "500" },
  headerActions: { flexDirection: "row", gap: 10 },
  headerButton: { width: 48, height: 48, alignItems: "center", justifyContent: "center", borderRadius: 18, borderWidth: StyleSheet.hairlineWidth },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 14, marginTop: 12 },
  title: { fontSize: 38, fontWeight: "300" },
  folderButton: { minHeight: 52, maxWidth: 230, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, borderRadius: 18, borderWidth: StyleSheet.hairlineWidth },
  popover: { marginTop: 10, paddingHorizontal: 14, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth },
  popoverOption: { minHeight: 45, flexDirection: "row", alignItems: "center", gap: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  settingsPanel: { marginTop: 10, paddingHorizontal: 14, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth },
  settingsRow: { flexDirection: "row", alignItems: "center", paddingVertical: 12 },
  exchangeActions: { flexDirection: "row", gap: 10, paddingBottom: 12 },
  exchangeButton: { flex: 1, minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: 12 },
  sortButton: { borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9 },
  addTaskRow: { minHeight: 76, flexDirection: "row", alignItems: "center", gap: 14, marginHorizontal: 20, marginTop: 16, paddingHorizontal: 16, borderRadius: 22, borderWidth: StyleSheet.hairlineWidth },
  addTaskButton: { width: 42, height: 42, alignItems: "center", justifyContent: "center", borderRadius: 21 },
  tabs: { flexDirection: "row", alignSelf: "flex-start", marginHorizontal: 20, marginTop: 18, marginBottom: 12, padding: 3, borderRadius: 18, borderWidth: StyleSheet.hairlineWidth },
  tab: { minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 9, paddingHorizontal: 17, borderRadius: 15 },
  taskList: { gap: 12, paddingHorizontal: 20, paddingTop: 4, paddingBottom: 28 },
  taskCard: { borderRadius: 22, borderWidth: StyleSheet.hairlineWidth, padding: 14 },
  taskHeader: { flexDirection: "row", alignItems: "center", gap: 10 },
  checkButton: { minWidth: 48, minHeight: 48, alignItems: "center", justifyContent: "center" },
  taskTitle: { flex: 1, fontSize: 17, lineHeight: 23, fontWeight: "600" },
  taskAction: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 14 },
  taskDetails: { gap: 12, paddingTop: 14, paddingHorizontal: 2 },
  taskTitleInput: { minHeight: 46, borderRadius: 13, paddingHorizontal: 13, fontSize: 15, fontWeight: "600" },
  notesInput: { minHeight: 132, borderRadius: 18, padding: 16, fontSize: 15, lineHeight: 22 },
  subtaskRow: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 14, paddingHorizontal: 12 },
  addSubtaskRow: { minHeight: 54, flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 14, paddingHorizontal: 14 },
  emptyState: { alignItems: "center", paddingVertical: 44 },
});
