import React, { useMemo, useState } from "react";
import { View, Text, Pressable } from "react-native";
import { PillScrollView as ScrollView } from "../components/PillScroll";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useStore } from "../lib/useStore";
import { store } from "../lib/store";
import { useTheme, useHeaderInset } from "../lib/hooks";
import { calculateLibraryStats } from "../lib/analytics";

function Section({ title, subtitle, theme, children }: any) {
  const t = theme;
  return (
    <View style={{ gap: 11 }}>
      <View style={{ gap: 3, paddingHorizontal: 2 }}>
        <Text accessibilityRole="header" style={{ color: t.text, fontSize: 15, fontWeight: "800", letterSpacing: -0.2 }}>{title}</Text>
        {subtitle ? <Text style={{ color: t.sub, fontSize: 11, lineHeight: 16 }}>{subtitle}</Text> : null}
      </View>
      <View style={{ backgroundColor: t.card, borderColor: t.border, borderWidth: 1, borderRadius: 18, padding: 14, gap: 12 }}>
        {children}
      </View>
    </View>
  );
}

function Metric({ label, value, detail, theme, icon }: { label: string; value: string; detail?: string; theme: any; icon?: string }) {
  const t = theme;
  return (
    <View style={{ width: "48.5%", minHeight: 94, borderWidth: 1, borderColor: t.border, backgroundColor: t.card, borderRadius: 16, padding: 12, gap: 5 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        {icon ? <Ionicons name={icon as any} size={14} color={t.accent} /> : null}
        <Text style={{ color: t.sub, fontSize: 11, fontWeight: "600", flex: 1 }}>{label}</Text>
      </View>
      <Text style={{ color: t.text, fontSize: 23, fontWeight: "800", letterSpacing: -0.5, fontVariant: ["tabular-nums"] }}>{value}</Text>
      {detail ? <Text style={{ color: t.sub, fontSize: 10, lineHeight: 14 }}>{detail}</Text> : null}
    </View>
  );
}

function Breakdown({ label, count, total, theme }: { label: string; count: number; total: number; theme: any }) {
  const t = theme;
  const percent = total > 0 ? Math.max(0, Math.min(100, (count / total) * 100)) : 0;
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Text style={{ color: t.text, fontSize: 12, flex: 1 }} numberOfLines={1}>{label}</Text>
        <Text style={{ color: t.sub, fontSize: 11, fontVariant: ["tabular-nums"] }}>{count.toLocaleString()}</Text>
      </View>
      <View style={{ height: 6, borderRadius: 4, backgroundColor: t.sidebar, overflow: "hidden" }}>
        <View style={{ width: percent + "%", height: "100%", backgroundColor: t.accent, borderRadius: 4 }} />
      </View>
    </View>
  );
}

function formatBytes(bytes: number): string {
  if (bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return (bytes / Math.pow(1024, index)).toFixed(index === 0 ? 0 : 1) + " " + units[index];
}

export default function StatsScreen() {
  const revision = useStore((state) => state.rev);
  const t = useTheme();
  const headerInset = useHeaderInset();
  const [refreshTime, setRefreshTime] = useState(() => Date.now());
  const summary = useMemo(() => calculateLibraryStats(store.notes, refreshTime, store.folderNames()), [revision, refreshTime]);
  const stats = summary.writing;
  const maxActivity = Math.max(1, ...stats.weeklyActivity.map((day) => day.notes));
  const maxFolderCount = Math.max(1, ...summary.folderBreakdown.map((folder) => folder.notes));
  const maxTagCount = Math.max(1, ...summary.tagBreakdown.map((tag) => tag.count));
  const [activeRange, setActiveRange] = useState<"week" | "twelve-weeks">("week");
  const taskProgress = summary.tasksTotal > 0 ? summary.tasksDone / summary.tasksTotal : 0;

  return (
    <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: headerInset }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: t.border }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={() => router.back()} hitSlop={10} style={{ width: 38, height: 38, alignItems: "center", justifyContent: "center" }}>
          <Ionicons name="chevron-back" size={22} color={t.text} />
        </Pressable>
        <View style={{ flex: 1, gap: 2 }}>
          <Text accessibilityRole="header" style={{ color: t.text, fontSize: 19, fontWeight: "800", letterSpacing: -0.35 }}>Stats</Text>
          <Text style={{ color: t.sub, fontSize: 11 }}>A clear picture of your notes and writing activity.</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Refresh statistics" onPress={() => setRefreshTime(Date.now())} hitSlop={8} style={{ width: 38, height: 38, alignItems: "center", justifyContent: "center" }}>
          <Ionicons name="refresh" size={18} color={t.accent} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={{ padding: 16, gap: 20, paddingBottom: 40 }}>
        <View style={{ gap: 10 }}>
          <View style={{ gap: 3, paddingHorizontal: 2 }}>
            <Text style={{ color: t.text, fontSize: 16, fontWeight: "800" }}>Your library</Text>
            <Text style={{ color: t.sub, fontSize: 11 }}>Active, non-private notes. Locked and incognito notes are left out.</Text>
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 9 }}>
            <Metric theme={t} label="Active notes" value={summary.activeNotes.toLocaleString()} icon="document-text-outline" />
            <Metric theme={t} label="Total words" value={stats.totalWords.toLocaleString()} detail="Current words across active notes" icon="text-outline" />
            <Metric theme={t} label="Folders" value={summary.folderCount.toLocaleString()} icon="folder-outline" />
            <Metric theme={t} label="Pinned notes" value={summary.pinnedNotes.toLocaleString()} icon="pin-outline" />
            <Metric theme={t} label="Favorites" value={summary.favoriteNotes.toLocaleString()} icon="star-outline" />
            <Metric theme={t} label="Upcoming reminders" value={summary.notesWithReminders.toLocaleString()} icon="alarm-outline" />
            <Metric theme={t} label="Overdue reminders" value={summary.overdueReminders.toLocaleString()} icon="alert-circle-outline" />
            <Metric theme={t} label="Created this month" value={summary.createdThisMonth.toLocaleString()} icon="calendar-outline" />
            <Metric theme={t} label="Created · 7 days" value={summary.notesCreatedLast7Days.toLocaleString()} />
            <Metric theme={t} label="Created · 30 days" value={summary.notesCreatedLast30Days.toLocaleString()} />
            <Metric theme={t} label="Updated · 30 days" value={summary.notesUpdatedLast30Days.toLocaleString()} />
            <Metric theme={t} label="Unfiled notes" value={summary.unfiledNotes.toLocaleString()} icon="file-tray-outline" />
          </View>
        </View>

        <Section theme={t} title="Writing activity" subtitle="Activity is based on note update dates. Word counts describe the current text in notes updated on each day, not a word-by-word edit history.">
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <View style={{ flex: 1, minWidth: 130, gap: 3 }}>
              <Text style={{ color: t.sub, fontSize: 11 }}>Today</Text>
              <Text style={{ color: t.text, fontSize: 21, fontWeight: "800", fontVariant: ["tabular-nums"] }}>{stats.notesToday} notes</Text>
              <Text style={{ color: t.sub, fontSize: 10 }}>{stats.wordsToday.toLocaleString()} current words</Text>
            </View>
            <View style={{ flex: 1, minWidth: 130, gap: 3 }}>
              <Text style={{ color: t.sub, fontSize: 11 }}>Last 7 days</Text>
              <Text style={{ color: t.text, fontSize: 21, fontWeight: "800", fontVariant: ["tabular-nums"] }}>{stats.notesThisWeek} notes</Text>
              <Text style={{ color: t.sub, fontSize: 10 }}>{stats.wordsThisWeek.toLocaleString()} current words</Text>
            </View>
          </View>
          <View style={{ height: 1, backgroundColor: t.border }} />
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <View style={{ flex: 1, minWidth: 120 }}>
              <Text style={{ color: t.sub, fontSize: 11 }}>Current streak</Text>
              <Text style={{ color: t.text, fontSize: 18, fontWeight: "800" }}>{stats.currentStreakDays} days</Text>
            </View>
            <View style={{ flex: 1, minWidth: 120 }}>
              <Text style={{ color: t.sub, fontSize: 11 }}>Longest streak</Text>
              <Text style={{ color: t.text, fontSize: 18, fontWeight: "800" }}>{stats.longestStreakDays} days</Text>
            </View>
            <View style={{ flex: 1, minWidth: 120 }}>
              <Text style={{ color: t.sub, fontSize: 11 }}>Average note</Text>
              <Text style={{ color: t.text, fontSize: 18, fontWeight: "800" }}>{stats.averageWordsPerNote.toLocaleString()} words</Text>
            </View>
          </View>
          <View style={{ height: 1, backgroundColor: t.border }} />
          <View style={{ gap: 10 }}>
            <Text style={{ color: t.text, fontSize: 12, fontWeight: "700" }}>Notes updated · last 7 days</Text>
            <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: 7, height: 118 }}>
              {stats.weeklyActivity.map((day) => {
                const height = day.notes === 0 ? 3 : Math.max(8, Math.round((day.notes / maxActivity) * 86));
                return (
                  <View key={day.dateKey} style={{ flex: 1, alignItems: "center", justifyContent: "flex-end", height: "100%", gap: 6 }}>
                    <Text style={{ color: t.sub, fontSize: 9, fontVariant: ["tabular-nums"] }}>{day.notes || ""}</Text>
                    <View accessibilityRole="progressbar" accessibilityLabel={day.label + ": " + day.notes + " notes updated"} accessibilityValue={{ min: 0, max: maxActivity, now: day.notes }} style={{ width: "100%", height, minHeight: 3, backgroundColor: t.accent, borderRadius: 5, opacity: day.notes ? 1 : 0.18 }} />
                    <Text style={{ color: t.sub, fontSize: 9 }}>{day.label}</Text>
                  </View>
                );
              })}
            </View>
          </View>
          <View style={{ flexDirection: "row", gap: 8 }}>
            {([
              ["week", "7 days"],
              ["twelve-weeks", "12 weeks"],
            ] as const).map(([value, label]) => (
              <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: activeRange === value }} onPress={() => setActiveRange(value)} style={{ minHeight: 36, paddingHorizontal: 12, justifyContent: "center", borderWidth: 1, borderColor: activeRange === value ? t.accent : t.border, borderRadius: 10, backgroundColor: activeRange === value ? t.accent + "14" : "transparent" }}>
                <Text style={{ color: activeRange === value ? t.accent : t.sub, fontSize: 11, fontWeight: "700" }}>{label}</Text>
              </Pressable>
            ))}
          </View>
          {activeRange === "twelve-weeks" ? (
            <View style={{ gap: 7 }}>
              <Text style={{ color: t.sub, fontSize: 10 }}>Each column is a week, Sunday to Saturday. Darker squares mean more notes were updated.</Text>
              <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 3 }}>
                {Array.from({ length: 12 }, (_, weekIndex) => (
                  <View key={weekIndex} style={{ gap: 4 }}>
                    {stats.activityCalendar.slice(weekIndex * 7, weekIndex * 7 + 7).map((day) => {
                      const opacity = day.notes === 0 ? 0.18 : Math.min(1, 0.25 + day.notes / Math.max(1, maxActivity) * 0.75);
                      return (
                        <View key={day.dateKey} accessibilityRole="image" accessibilityLabel={day.dateKey + ": " + day.notes + " notes updated"} style={{ width: 12, height: 12, borderRadius: 3, backgroundColor: t.accent, opacity }} />
                      );
                    })}
                  </View>
                ))}
              </View>
            </View>
          ) : null}
          <View style={{ gap: 3 }}>
            <Text style={{ color: t.sub, fontSize: 11 }}>Most productive day</Text>
            <Text style={{ color: t.text, fontSize: 13, fontWeight: "700" }}>{stats.mostProductiveDay}</Text>
          </View>
        </Section>

        <Section theme={t} title="Tasks" subtitle="Markdown checklists across your active notes. Completing a task in the app updates its original note.">
          <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 9 }}>
            <Metric theme={t} label="Total tasks" value={summary.tasksTotal.toLocaleString()} />
            <Metric theme={t} label="Still open" value={summary.tasksOpen.toLocaleString()} />
            <Metric theme={t} label="Completed" value={summary.tasksDone.toLocaleString()} />
            <Metric theme={t} label="Notes with tasks" value={summary.notesWithTasks.toLocaleString()} />
          </View>
          <View style={{ gap: 7 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              <Text style={{ color: t.sub, fontSize: 11, fontWeight: "700" }}>Completion</Text>
              <Text style={{ color: t.accent, fontSize: 12, fontWeight: "800" }}>{Math.round(taskProgress * 100)}%</Text>
            </View>
            <View style={{ height: 7, borderRadius: 4, backgroundColor: t.sidebar, overflow: "hidden" }}>
              <View style={{ height: "100%", width: (taskProgress * 100) + "%", backgroundColor: t.accent, borderRadius: 4 }} />
            </View>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Open task workspace" onPress={() => router.push("/tasks")} style={{ minHeight: 38, flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Text style={{ color: t.accent, fontSize: 12, fontWeight: "700" }}>Open task workspace</Text>
            <Ionicons name="arrow-forward" size={14} color={t.accent} />
          </Pressable>
        </Section>

        <Section theme={t} title="Reminders" subtitle="Upcoming and overdue reminders on active, non-private notes.">
          <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 9 }}>
            <Metric theme={t} label="Upcoming" value={summary.notesWithReminders.toLocaleString()} icon="alarm-outline" />
            <Metric theme={t} label="Overdue" value={summary.overdueReminders.toLocaleString()} icon="alert-circle-outline" />
          </View>
        </Section>

        <Section theme={t} title="Where your notes live" subtitle="Distribution across active folders and unfiled notes.">
          {summary.folderBreakdown.length ? summary.folderBreakdown.slice(0, 10).map((folder) => (
            <Breakdown key={folder.name} theme={t} label={folder.name} count={folder.notes} total={maxFolderCount} />
          )) : <Text style={{ color: t.sub, fontSize: 12 }}>No active notes yet.</Text>}
        </Section>

        <Section theme={t} title="Tags and topics" subtitle="Most-used tags, counting each tag once per note.">
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <Text style={{ color: t.sub, fontSize: 11 }}>Unique tags</Text>
            <Text style={{ color: t.text, fontSize: 12, fontWeight: "700" }}>{summary.uniqueTags}</Text>
          </View>
          {summary.tagBreakdown.length ? summary.tagBreakdown.slice(0, 8).map((tag) => (
            <Breakdown key={tag.name} theme={t} label={"#" + tag.name} count={tag.count} total={maxTagCount} />
          )) : <Text style={{ color: t.sub, fontSize: 12 }}>Add tags to your notes to see topic patterns here.</Text>}
        </Section>

        <Section theme={t} title="Journal and mood" subtitle="Journal totals and mood tags from the last 30 days; private notes are excluded.">
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <Text style={{ color: t.sub, fontSize: 12 }}>Journal entries</Text>
            <Text style={{ color: t.text, fontSize: 13, fontWeight: "700" }}>{summary.journalNotes.toLocaleString()}</Text>
          </View>
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <Text style={{ color: t.sub, fontSize: 12 }}>Words in journal notes</Text>
            <Text style={{ color: t.text, fontSize: 13, fontWeight: "700" }}>{summary.journalWords.toLocaleString()}</Text>
          </View>
          <View style={{ height: 1, backgroundColor: t.border }} />
          {summary.moodBreakdown.length ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {summary.moodBreakdown.map((mood) => (
                <View key={mood.name} style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 11, backgroundColor: t.sidebar }}>
                  <Text style={{ color: t.text, fontSize: 13 }}>{mood.name}</Text>
                  <Text style={{ color: t.sub, fontSize: 11, fontWeight: "700" }}>{mood.count}</Text>
                </View>
              ))}
            </View>
          ) : <Text style={{ color: t.sub, fontSize: 12 }}>Mood tags from recent journal entries will appear here.</Text>}
        </Section>

        <Section theme={t} title="Files and attachments" subtitle="File sizes include only attachment records that store a size; photo-library sizes are not included in this estimate.">
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <View style={{ flex: 1, minWidth: 105, gap: 3 }}>
              <Text style={{ color: t.sub, fontSize: 11 }}>Photos</Text>
              <Text style={{ color: t.text, fontSize: 18, fontWeight: "800" }}>{summary.imageAttachments.toLocaleString()}</Text>
            </View>
            <View style={{ flex: 1, minWidth: 105, gap: 3 }}>
              <Text style={{ color: t.sub, fontSize: 11 }}>Audio</Text>
              <Text style={{ color: t.text, fontSize: 18, fontWeight: "800" }}>{summary.audioAttachments.toLocaleString()}</Text>
            </View>
            <View style={{ flex: 1, minWidth: 105, gap: 3 }}>
              <Text style={{ color: t.sub, fontSize: 11 }}>Videos</Text>
              <Text style={{ color: t.text, fontSize: 18, fontWeight: "800" }}>{summary.videoAttachments.toLocaleString()}</Text>
            </View>
            <View style={{ flex: 1, minWidth: 105, gap: 3 }}>
              <Text style={{ color: t.sub, fontSize: 11 }}>Documents</Text>
              <Text style={{ color: t.text, fontSize: 18, fontWeight: "800" }}>{summary.documentAttachments.toLocaleString()}</Text>
            </View>
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <View style={{ flex: 1, minWidth: 90, gap: 3 }}>
              <Text style={{ color: t.sub, fontSize: 11 }}>Video</Text>
              <Text style={{ color: t.text, fontSize: 18, fontWeight: "800" }}>{summary.videoAttachments.toLocaleString()}</Text>
            </View>
            <View style={{ flex: 1, minWidth: 90, gap: 3 }}>
              <Text style={{ color: t.sub, fontSize: 11 }}>Notes with files</Text>
              <Text style={{ color: t.text, fontSize: 18, fontWeight: "800" }}>{summary.notesWithAttachments.toLocaleString()}</Text>
            </View>
            <View style={{ flex: 1, minWidth: 90, gap: 3 }}>
              <Text style={{ color: t.sub, fontSize: 11 }}>Notes with images</Text>
              <Text style={{ color: t.text, fontSize: 18, fontWeight: "800" }}>{summary.notesWithImages.toLocaleString()}</Text>
            </View>
            <View style={{ flex: 1, minWidth: 90, gap: 3 }}>
              <Text style={{ color: t.sub, fontSize: 11 }}>Notes with audio</Text>
              <Text style={{ color: t.text, fontSize: 18, fontWeight: "800" }}>{summary.notesWithAudio.toLocaleString()}</Text>
            </View>
          </View>
          <View style={{ height: 1, backgroundColor: t.border }} />
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <Text style={{ color: t.sub, fontSize: 12 }}>File attachments</Text>
            <Text style={{ color: t.text, fontSize: 12, fontWeight: "700" }}>{summary.fileAttachments.toLocaleString()}</Text>
          </View>
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <Text style={{ color: t.sub, fontSize: 12 }}>Known attachment size</Text>
            <Text style={{ color: t.text, fontSize: 12, fontWeight: "700" }}>{formatBytes(summary.knownFileAttachmentBytes)}</Text>
          </View>
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <Text style={{ color: t.sub, fontSize: 12 }}>Notes with task manager</Text>
            <Text style={{ color: t.text, fontSize: 12, fontWeight: "700" }}>{summary.notesWithTaskManager.toLocaleString()}</Text>
          </View>
        </Section>

        <Section theme={t} title="Library status" subtitle="Archive and Trash counts exclude locked and incognito notes.">
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <Text style={{ color: t.sub, fontSize: 12 }}>Archived notes</Text>
            <Text style={{ color: t.text, fontSize: 12, fontWeight: "700" }}>{summary.archivedNotes.toLocaleString()}</Text>
          </View>
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <Text style={{ color: t.sub, fontSize: 12 }}>In Trash</Text>
            <Text style={{ color: t.text, fontSize: 12, fontWeight: "700" }}>{summary.trashedNotes.toLocaleString()}</Text>
          </View>
        </Section>
      </ScrollView>
    </View>
  );
}
