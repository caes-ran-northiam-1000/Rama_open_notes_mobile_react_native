import React, { useState } from "react";
import { View, Text, TextInput, Pressable, StyleSheet, ScrollView, Alert, Share, ActivityIndicator, Platform } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import * as Sharing from "expo-sharing";
import Constants from "expo-constants";
import { hashPasscode, newPinSalt } from "../lib/cryptoNotes";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useStore } from "../lib/useStore";
import { useTheme, useHeaderInset } from "../lib/hooks";
import { SHELL_THEMES, COLOR_FILTERS } from "../lib/shellTheme";
import { SortOption } from "../lib/types";
import { useSnackbar } from "../components/Snackbar";
import { EdgeFadeOverlay } from "../components/EdgeFade";
import { APP_FONTS, useAllFonts } from "../lib/fonts";
import { writingStreak, digestNoteBody, JOURNAL_FOLDER, promptOfDay} from "../lib/journal";
import { STRINGS } from "../lib/strings";
import { scheduleJournalPrompt, syncAmbientNotifications } from "../lib/notifications";
import { uid } from "../lib/id";
import { success } from "../lib/haptics";
import { applyInspectedBackup, backupErrorMessage, exportBackup, inspectBackupFile } from "../lib/cloudBackup";
import { BackupError, type InspectedBackup } from "../lib/backup";
import { requestAutoBackup, syncBackgroundBackupRegistration } from "../lib/backgroundTasks";
import { clearDiagnostics, exportDiagnostics, snapshotDiagnostics } from "../lib/diagnostics";
import { REVIEW_INTERVAL_OPTIONS, REVIEW_MIN_WORD_OPTIONS } from "../lib/review";

function Section({ title, t, children }: any) {
  return (
    <View style={{ marginBottom: 20 }}>
      <Text style={[styles.section, { color: t.sub }]}>{title}</Text>
      <View style={[styles.card, { backgroundColor: t.card, borderColor: t.border }]}>{children}</View>
    </View>
  );
}
function Row({ label, t, children }: any) {
  return (
    <View style={[styles.row, { flexDirection: "column", alignItems: "stretch" }]}>
      <Text style={[styles.rowLabel, { color: t.text }, { marginBottom: 6 }]}>{label}</Text>
      {children}
    </View>
  );
}
function ChoiceChip({ label, selected, onPress, t, children }: any) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.chip, { minHeight: 40, justifyContent: "center", borderColor: selected ? t.accent : t.border, backgroundColor: selected ? t.accent + "18" : "transparent" }]}
    >{children}</Pressable>
  );
}

export default function SettingsScreen() {
  const store = useStore();
  const t = useTheme();
  const headerInset = useHeaderInset();
  useAllFonts(); // load every face so font-picker previews render correctly
  const snack = useSnackbar();
  const [showAll, setShowAll] = useState(false);
  const [pinModal, setPinModal] = useState<"set" | "change" | "remove" | null>(null);
  const [pin1, setPin1] = useState("");
  const [pin2, setPin2] = useState("");
  const [backupBusy, setBackupBusy] = useState<"export" | "import" | null>(null);
  const [backupPass, setBackupPass] = useState("");
  const [restoreInfo, setRestoreInfo] = useState<InspectedBackup | null>(null);
  const [restorePass, setRestorePass] = useState("");
  const [restoreMode, setRestoreMode] = useState<"merge" | "replace">("merge");
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [jsonRestore, setJsonRestore] = useState<{ text: string; name: string } | null>(null);
  const [jsonRestorePass, setJsonRestorePass] = useState("");
  const [jsonRestoreBusy, setJsonRestoreBusy] = useState(false);
  const [diagnosticCount, setDiagnosticCount] = useState(() => snapshotDiagnostics().length);
  const visible = showAll ? SHELL_THEMES : SHELL_THEMES.slice(0, 6);
  const todayPrompt = React.useMemo(() => promptOfDay(), []);
  const moodStats = React.useMemo(() => {
    const moods = new Map<string, number>();
    // eslint-disable-next-line react-hooks/purity -- cutoff is render-stable enough for stats
    const cutoff = Date.now() - 30 * 86400_000;
    store.notes.forEach((n) => { if (n.deletedAt || n.incognito || n.updatedAt < cutoff) return; n.tags.filter((tg) => tg.startsWith("mood:")).forEach((tg) => moods.set(tg, (moods.get(tg) ?? 0) + 1)); });
    return [...moods.entries()].sort((a, b) => b[1] - a[1]);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- store.rev is the change signal; store.notes mutates in place
  }, [store.rev]);
  const folders = store.folderNames();



  return (
    <View style={[styles.root, { backgroundColor: t.bg }]}>
      <View style={[styles.header, { backgroundColor: t.sidebar, borderBottomColor: t.border, paddingTop: headerInset }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={() => router.back()} hitSlop={8} style={styles.hbtn}>
          <Ionicons name="chevron-back" size={22} color={t.text} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: t.text }]}>Settings</Text>
      </View>
      <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ padding: 16 }}>
        <Section title={STRINGS.appearance} t={t}>
          <View style={styles.themeGrid}>
            {visible.map((th) => {
              const active = store.prefs.themeId === th.id;
              const c = th.colors;
              return (
                <Pressable key={th.id} accessibilityRole="button" accessibilityLabel={`Use ${th.name} theme`} accessibilityState={{ selected: active }} onPress={() => store.setPrefs({ themeId: th.id })} style={styles.themeCell}>
                  <View style={[styles.themeCard, { backgroundColor: c.window, borderColor: active ? c.accent : c.border, borderWidth: active ? 2 : 1 }]}>
                    <View style={{ flexDirection: "row", gap: 3 }}>
                      <View style={{ width: 14, height: 14, borderRadius: 4, backgroundColor: c.sidebar }} />
                      <View style={{ flex: 1, height: 14, borderRadius: 4, backgroundColor: c.card, borderWidth: 1, borderColor: c.border }} />
                    </View>
                    <View style={{ width: 20, height: 5, borderRadius: 3, backgroundColor: c.accent, marginTop: 5 }} />
                  </View>
                  <Text style={{ color: active ? t.accent : t.sub, fontSize: 11, marginTop: 4 }} numberOfLines={1}>{th.name}</Text>
                </Pressable>
              );
            })}
          </View>
          {!showAll && (
            <Pressable accessibilityRole="button" accessibilityLabel={`Show all ${SHELL_THEMES.length} themes`} onPress={() => setShowAll(true)} style={[styles.moreBtn, { minHeight: 40, justifyContent: "center" }]}>
              <Text style={{ color: t.accent, fontSize: 13 }}>View more ({SHELL_THEMES.length - 6})</Text>
            </Pressable>
          )}
        </Section>

        <Row label="High contrast" t={t}>
          <Pressable accessibilityRole="switch" accessibilityLabel="High contrast" accessibilityState={{ checked: store.prefs.highContrast }} onPress={() => store.setPrefs({ highContrast: !store.prefs.highContrast })} style={{ minHeight: 40, justifyContent: "center" }}>
            <Text style={{ color: store.prefs.highContrast ? t.accent : t.sub, fontSize: 14, fontWeight: "600" }}>{store.prefs.highContrast ? "On" : "Off"}</Text>
          </Pressable>
        </Row>

        <Section title={STRINGS.transparency} t={t}>
          <Row label="Translucent UI" t={t}>
            <Pressable accessibilityRole="switch" accessibilityLabel="Translucent interface" accessibilityState={{ checked: (store.prefs.translucency ?? 0) > 0 }} onPress={() => store.setPrefs({ translucency: (store.prefs.translucency ?? 0) > 0 ? 0 : 40 })} style={{ minHeight: 40, justifyContent: "center" }}>
              <Text style={{ color: (store.prefs.translucency ?? 0) > 0 ? t.accent : t.sub, fontSize: 14, fontWeight: "600" }}>
                {(store.prefs.translucency ?? 0) > 0 ? `On · ${store.prefs.translucency}%` : "Off"}
              </Text>
            </Pressable>
          </Row>
          {(store.prefs.translucency ?? 0) > 0 && (
            <Row label="Amount" t={t}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                <Pressable accessibilityRole="button" accessibilityLabel="Decrease translucency" onPress={() => store.setPrefs({ translucency: Math.max(0, (store.prefs.translucency ?? 0) - 10) })}
                  style={{ width: 44, height: 44, borderRadius: 8, borderWidth: 1, borderColor: t.border, alignItems: "center", justifyContent: "center" }}>
                  <Ionicons name="remove" size={16} color={t.text} />
                </Pressable>
                <Text style={{ color: t.text, fontSize: 14, minWidth: 38, textAlign: "center" }}>{store.prefs.translucency}%</Text>
                <Pressable accessibilityRole="button" accessibilityLabel="Increase translucency" onPress={() => store.setPrefs({ translucency: Math.min(100, (store.prefs.translucency ?? 0) + 10) })}
                  style={{ width: 44, height: 44, borderRadius: 8, borderWidth: 1, borderColor: t.border, alignItems: "center", justifyContent: "center" }}>
                  <Ionicons name="add" size={16} color={t.text} />
                </Pressable>
              </View>
            </Row>
          )}
        </Section>

        <Section title={STRINGS.colourFilter} t={t}>
          <View style={styles.chipRow}>
            {COLOR_FILTERS.map((f) => {
              const active = store.prefs.filterId === f.id;
              return (
                <ChoiceChip key={f.id} label={`${f.name} color filter`} selected={active} onPress={() => store.setPrefs({ filterId: f.id })} t={t}>
                  <Text style={{ color: active ? t.accent : t.text, fontSize: 13 }}>{f.name}</Text>
                </ChoiceChip>
              );
            })}
          </View>
        </Section>

        <Section title={STRINGS.notes} t={t}>
          <Row label="Sort by" t={t}>
            <View style={styles.chipRow}>
              {(["updated", "created", "title", "folder", "manual"] as SortOption[]).map((s) => (
                <ChoiceChip key={s} label={`Sort by ${s}`} selected={store.prefs.sortBy === s} onPress={() => store.setPrefs({ sortBy: s })} t={t}>
                  <Text style={{ color: store.prefs.sortBy === s ? t.accent : t.text, fontSize: 13, textTransform: "capitalize" }}>{s}</Text>
                </ChoiceChip>
              ))}
            </View>
          </Row>
          <Row label="Pinned first" t={t}>
            <Pressable accessibilityRole="checkbox" accessibilityLabel="Pinned notes first" accessibilityState={{ checked: store.prefs.pinnedFirst }} onPress={() => store.setPrefs({ pinnedFirst: !store.prefs.pinnedFirst })} style={{ minWidth: 44, minHeight: 40, justifyContent: "center" }}>
              <Ionicons name={store.prefs.pinnedFirst ? "checkbox" : "square-outline"} size={22} color={store.prefs.pinnedFirst ? t.accent : t.sub} />
            </Pressable>
          </Row>
          <Row label="Default folder" t={t}>
            <View style={styles.chipRow}>
              {["", ...store.folderNames()].map((f) => (
                <ChoiceChip key={f || "none"} label={`Default folder ${f || "None"}`} selected={store.prefs.defaultFolder === f} onPress={() => store.setPrefs({ defaultFolder: f })} t={t}>
                  <Text style={{ color: store.prefs.defaultFolder === f ? t.accent : t.text, fontSize: 13 }}>{f || "None"}</Text>
                </ChoiceChip>
              ))}
            </View>
          </Row>
          {!!store.prefs.savedSearches.length && (
            <Row label="Saved searches" t={t}>
              <Pressable accessibilityRole="button" accessibilityLabel={`Clear ${store.prefs.savedSearches.length} saved searches`} onPress={() => store.setPrefs({ savedSearches: [] })} style={{ minHeight: 40, justifyContent: "center" }}>
                <Text style={{ color: t.danger, fontSize: 13 }}>Clear {store.prefs.savedSearches.length} saved search{store.prefs.savedSearches.length === 1 ? "" : "es"}</Text>
              </Pressable>
            </Row>
          )}
          <Row label="Daily word goal" t={t}>
            <View style={styles.chipRow}>
              {[0, 250, 500, 1000].map((v) => (
                <ChoiceChip key={v} label={`Daily word goal ${v === 0 ? "off" : v}`} selected={store.prefs.wordGoal === v} onPress={() => store.setPrefs({ wordGoal: v })} t={t}>
                  <Text style={{ color: store.prefs.wordGoal === v ? t.accent : t.text, fontSize: 13 }}>{v === 0 ? "Off" : v}</Text>
                </ChoiceChip>
              ))}
            </View>
          </Row>
          <Row label="Display zoom" t={t}>
            <View style={styles.chipRow}>
              {[0.75, 0.85, 0.95, 1.05, 1.15, 1.25, 1.35, 1.5].map((v) => (
                <ChoiceChip key={v} label={`Display zoom ${Math.round(v * 100)} percent`} selected={store.prefs.textScale === v} onPress={() => store.setPrefs({ textScale: v })} t={t}>
                  <Text style={{ color: store.prefs.textScale === v ? t.accent : t.text, fontSize: 13 }}>{Math.round(v * 100)}%</Text>
                </ChoiceChip>
              ))}
            </View>
          </Row>
          <Row label="Font" t={t}>
            <View style={styles.chipRow}>
              <ChoiceChip label="System font" selected={!store.prefs.fontFamily} onPress={() => store.setPrefs({ fontFamily: "" })} t={t}>
                <Text style={{ color: !store.prefs.fontFamily ? t.accent : t.text, fontSize: 13 }}>System</Text>
              </ChoiceChip>
              {APP_FONTS.map((f) => (
                <ChoiceChip key={f.id} label={`${f.label} font`} selected={store.prefs.fontFamily === f.id} onPress={() => store.setPrefs({ fontFamily: f.id })} t={t}>
                  <Text style={{ color: store.prefs.fontFamily === f.id ? t.accent : t.text, fontSize: 13, fontFamily: f.id }}>{f.label}</Text>
                </ChoiceChip>
              ))}
            </View>
            {store.prefs.fontFamily ? (
              <Text style={{ color: t.sub, fontSize: 13, marginTop: 8, fontFamily: store.prefs.fontFamily }}>
                The quick brown fox jumps over the lazy dog — 0123456789
              </Text>
            ) : null}
          </Row>
          <Row label="Auto-correct & spellcheck" t={t}>
            <Pressable accessibilityRole="switch" accessibilityLabel="Auto-correct and spellcheck" accessibilityState={{ checked: store.prefs.autoCorrect }} onPress={() => store.setPrefs({ autoCorrect: !store.prefs.autoCorrect })} style={{ minHeight: 40, justifyContent: "center" }}>
              <Text style={{ color: store.prefs.autoCorrect ? t.accent : t.sub, fontSize: 14, fontWeight: "600" }}>
                {store.prefs.autoCorrect ? "On" : "Off"}
              </Text>
            </Pressable>
          </Row>
          <Row label="Ascending" t={t}>
            <Pressable accessibilityRole="button" accessibilityLabel="Toggle ascending sort" accessibilityState={{ selected: store.prefs.sortAsc }} onPress={() => store.setPrefs({ sortAsc: !store.prefs.sortAsc })} style={{ minWidth: 44, minHeight: 40, justifyContent: "center" }}>
              <Ionicons name={store.prefs.sortAsc ? "arrow-up" : "arrow-down"} size={20} color={t.sub} />
            </Pressable>
          </Row>
        </Section>

        <Section title={STRINGS.folders} t={t}>
          {folders.length === 0 && <Text style={{ color: t.sub, fontSize: 13 }}>No folders yet</Text>}
          {folders.map((f) => (
            <View key={f} style={styles.row}>
              <Ionicons name="folder-outline" size={16} color={t.sub} />
              <Text style={[styles.rowLabel, { color: t.text, flex: 1 }]}>{f}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel={`Delete folder ${f}`} onPress={() => Alert.alert("Delete folder?", `Notes in "${f}" move to All Notes.`, [
                { text: "Cancel", style: "cancel" },
                { text: "Delete", style: "destructive", onPress: () => store.deleteFolder(f) },
              ])} hitSlop={8}>
                <Ionicons name="trash-outline" size={16} color={t.danger} />
              </Pressable>
            </View>
          ))}
        </Section>

        <Section title={STRINGS.journal} t={t}>
          {(() => { const st = writingStreak(store.notes, !!(store.prefs as any).streakFreeze); return (
            <>
              <Row label={STRINGS.writingStreak} t={t}>
                <Text style={{ color: t.text, fontSize: 14 }}>{st.current}d current · best {st.best}d · {st.totalDays} active days</Text>
              </Row>
              <Row label={STRINGS.dailyPrompt} t={t}>
                <Text style={{ color: t.sub, fontSize: 13, flex: 1 }}>{todayPrompt}</Text>
              </Row>
              <Row label={STRINGS.shareToJournal} t={t}>
                <Pressable accessibilityRole="switch" accessibilityLabel={STRINGS.shareToJournal} accessibilityState={{ checked: !!(store.prefs as any).shareToJournal }} onPress={() => { const on = !(store.prefs as any).shareToJournal; store.setPrefs({ shareToJournal: on } as any); success(); }} style={{ minHeight: 40, justifyContent: "center" }}>
                  <Text style={{ color: (store.prefs as any).shareToJournal ? t.accent : t.sub, fontSize: 14, fontWeight: "600" }}>{(store.prefs as any).shareToJournal ? "On" : "Off"}</Text>
                </Pressable>
              </Row>
              <Row label={STRINGS.streakFreeze} t={t}>
                <Pressable accessibilityRole="switch" accessibilityLabel={STRINGS.streakFreeze} accessibilityState={{ checked: !!(store.prefs as any).streakFreeze }} onPress={() => { store.setPrefs({ streakFreeze: !(store.prefs as any).streakFreeze } as any); success(); }} style={{ minHeight: 40, justifyContent: "center" }}>
                  <Text style={{ color: (store.prefs as any).streakFreeze ? t.accent : t.sub, fontSize: 14, fontWeight: "600" }}>{(store.prefs as any).streakFreeze ? "On · 1 rest day/wk" : "Off"}</Text>
                </Pressable>
              </Row>
              <Row label={STRINGS.autoDailyNote} t={t}>
                <Pressable accessibilityRole="switch" accessibilityLabel={STRINGS.autoDailyNote} accessibilityState={{ checked: !!(store.prefs as any).dailyNoteAuto }} onPress={() => { store.setPrefs({ dailyNoteAuto: !(store.prefs as any).dailyNoteAuto } as any); success(); }} style={{ minHeight: 40, justifyContent: "center" }}>
                  <Text style={{ color: (store.prefs as any).dailyNoteAuto ? t.accent : t.sub, fontSize: 14, fontWeight: "600" }}>{(store.prefs as any).dailyNoteAuto ? "On" : "Off"}</Text>
                </Pressable>
              </Row>
              <Row label={STRINGS.promptReminder} t={t}>
                <Pressable accessibilityRole="switch" accessibilityLabel={STRINGS.promptReminder} accessibilityState={{ checked: !!(store.prefs as any).journalPrompt }} onPress={async () => { const on = !(store.prefs as any).journalPrompt; store.setPrefs({ journalPrompt: on } as any); await scheduleJournalPrompt(on); success(); }} style={{ minHeight: 40, justifyContent: "center" }}>
                  <Text style={{ color: (store.prefs as any).journalPrompt ? t.accent : t.sub, fontSize: 14, fontWeight: "600" }}>{(store.prefs as any).journalPrompt ? "On · 9:00 daily" : "Off"}</Text>
                </Pressable>
              </Row>
              {moodStats.length > 0 && (
                <Row label={STRINGS.mood30d} t={t}>
                  <Text style={{ fontSize: 15 }}>{moodStats.map(([k, c]) => `${k.slice(5)}${c > 1 ? `×${c}` : ""}`).join("  ")}</Text>
                </Row>
              )}
              {(() => {
                const dayKey = (value: Date) => `${value.getFullYear()}-${value.getMonth()}-${value.getDate()}`;
                const days = new Set(store.notes.filter((n) => n.folder === JOURNAL_FOLDER && !n.deletedAt).map((n) => dayKey(new Date(n.createdAt))));
                const now = new Date(); const dim = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
                const first = new Date(now.getFullYear(), now.getMonth(), 1).getDay();
                return (
                  <Row label={`Journal · ${now.toLocaleString(undefined, { month: "long" })}`} t={t}>
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: "row", flexWrap: "wrap", width: 168 }}>
                        {Array.from({ length: first }, (_, i) => <View key={"b" + i} style={{ width: 24, height: 24 }} />)}
                        {Array.from({ length: dim }, (_, i) => (
                          <View key={i} style={{ width: 24, height: 24, alignItems: "center", justifyContent: "center" }}>
                            <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: days.has(dayKey(new Date(now.getFullYear(), now.getMonth(), i + 1))) ? t.accent : t.border }} />
                          </View>
                        ))}
                      </View>
                    </View>
                  </Row>
                );
              })()}
              {/* writing-activity heatmap: last 12 weeks, words written per day (est.) */}
              {(() => {
                const perDay = new Map<string, number>();
                for (const n of store.notes) {
                  if (n.deletedAt || n.incognito) continue;
                  const d = new Date(n.updatedAt); d.setHours(0,0,0,0);
                  const k = d.toDateString();
                  perDay.set(k, (perDay.get(k) ?? 0) + (n.body.trim() ? n.body.trim().split(/\s+/).length : 0));
                }
                const weeks: { label: string; cells: { k: string; v: number }[] }[] = [];
                const today = new Date(); today.setHours(0,0,0,0);
                const start = new Date(today); start.setDate(start.getDate() - 7 * 11 - today.getDay());
                const max = Math.max(1, ...perDay.values());
                for (let w = 0; w < 12; w++) {
                  const cells: { k: string; v: number }[] = [];
                  for (let d = 0; d < 7; d++) {
                    const day = new Date(start); day.setDate(start.getDate() + w * 7 + d);
                    cells.push({ k: day.toDateString(), v: perDay.get(day.toDateString()) ?? 0 });
                  }
                  weeks.push({ label: "", cells });
                }
                const intensity = (v: number) => v === 0 ? t.border : v < max * 0.25 ? t.accent + "44" : v < max * 0.5 ? t.accent + "77" : v < max * 0.75 ? t.accent + "aa" : t.accent;
                return (
                  <Row label={STRINGS.activity12wk} t={t}>
                    <View>
                      <View style={{ flexDirection: "row", gap: 3 }}>
                        {weeks.map((wk, wi) => (
                          <View key={wi} style={{ gap: 3 }}>
                            {wk.cells.map((c) => (
                              <View key={c.k} style={{ width: 11, height: 11, borderRadius: 2, backgroundColor: intensity(c.v) }} />
                            ))}
                          </View>
                        ))}
                      </View>
                      <Text style={{ color: t.sub, fontSize: 10, marginTop: 4 }}>Darker = more words written</Text>
                    </View>
                  </Row>
                );
              })()}
            </>
          ); })()}
          <Pressable accessibilityRole="button" style={styles.actionRow} onPress={() => {
            const n = store.createNote({ folder: JOURNAL_FOLDER, title: `Digest — ${new Date().toLocaleDateString()}`, body: digestNoteBody(store.notes) });
            snack.show("Digest note created"); success(); router.push(`/note/${n.id}`);
          }}>
            <Ionicons name="newspaper-outline" size={18} color={t.accent} />
            <Text style={{ color: t.text, fontSize: 15 }}>{STRINGS.generateDigest}</Text>
          </Pressable>
        </Section>

        <Section title={STRINGS.themePacks} t={t}>
          <Pressable accessibilityRole="button" style={styles.actionRow} onPress={async () => {
            const th = SHELL_THEMES.find((x) => x.id === store.prefs.themeId) ?? SHELL_THEMES[0];
            const pack = { name: th.name, mode: th.mode, colors: th.colors, exportedAt: new Date().toISOString() };
            try { await Share.share({ message: JSON.stringify(pack, null, 2) }); } catch {}
          }}>
            <Ionicons name="share-outline" size={18} color={t.accent} />
            <Text style={{ color: t.text, fontSize: 15 }}>Export current theme as pack</Text>
          </Pressable>
          <Pressable accessibilityRole="button" style={styles.actionRow} onPress={async () => {
            const res = await DocumentPicker.getDocumentAsync({ type: "application/json", copyToCacheDirectory: true });
            if (res.canceled || !res.assets?.[0]) return;
            try {
              const fs = await import("expo-file-system/legacy");
              const pack = JSON.parse(await fs.readAsStringAsync(res.assets[0].uri));
              if (!pack?.colors?.accent || !pack?.name) throw new Error("bad pack");
              const id = `pack:${uid()}`;
              store.setPrefs({ customThemes: [...store.prefs.customThemes, { id, name: pack.name, mode: pack.mode === "dark" ? "dark" : "light", colors: pack.colors }] });
              store.setPrefs({ themeId: id });
              snack.show(`Theme "${pack.name}" imported`); success();
            } catch { snack.show("Invalid theme pack"); }
          }}>
            <Ionicons name="color-wand-outline" size={18} color={t.accent} />
            <Text style={{ color: t.text, fontSize: 15 }}>Import theme pack (.json)</Text>
          </Pressable>
          {store.prefs.customThemes.length > 0 && (
            <Row label="Imported themes" t={t}>
              <Text style={{ color: t.sub, fontSize: 13 }}>{store.prefs.customThemes.map((x) => x.name).join(", ")}</Text>
            </Row>
          )}
        </Section>

        <Section title={STRINGS.about} t={t}>
          <Row label="App" t={t}>
            <Text style={{ color: t.text, fontSize: 14 }}>Rama Open Notes Mobile</Text>
          </Row>
          <Row label="Version" t={t}>
            <Text style={{ color: t.text, fontSize: 14 }}>{Constants.expoConfig?.version ?? "1.0.0"}</Text>
          </Row>
          <Row label="Expo SDK" t={t}>
            <Text style={{ color: t.text, fontSize: 14 }}>{Constants.expoConfig?.sdkVersion ?? "—"}</Text>
          </Row>
          <Row label="Storage engine" t={t}>
            <Text style={{ color: t.text, fontSize: 14 }}>{Platform.OS === "web" ? "AsyncStorage (web)" : "SQLite (transactional)"} · {store.notes.length} notes · {Object.keys(store.revisionsMap).length} revision sets</Text>
          </Row>
        </Section>

        <Section title={STRINGS.privacy} t={t}>
          <Text style={{ color: t.sub, fontSize: 13, lineHeight: 19 }}>
            Rama Open Notes stores everything on-device in app-private storage. No accounts, no analytics, no network calls — your notes never leave your phone unless you export or share them yourself.
          </Text>
        </Section>

        <Section title="LOCAL DIAGNOSTICS" t={t}>
          <Text style={{ color: t.sub, fontSize: 13, lineHeight: 19, marginBottom: 8 }}>
            {diagnosticCount} sanitized event{diagnosticCount === 1 ? "" : "s"} in memory. Diagnostics contain only coarse operation codes and app/OS versions — never note content, paths, URLs, credentials, or raw errors. They are not uploaded.
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Export sanitized local diagnostics"
            style={styles.actionRow}
            onPress={() => { void Share.share({ message: exportDiagnostics() }).catch(() => {}); }}
          >
            <Ionicons name="bug-outline" size={18} color={t.accent} />
            <Text style={{ color: t.text, fontSize: 15 }}>Export sanitized diagnostics</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear local diagnostics"
            style={styles.actionRow}
            onPress={() => Alert.alert("Clear local diagnostics?", "This removes the sanitized in-memory event history. It does not affect notes or backups.", [
              { text: "Cancel", style: "cancel" },
              { text: "Clear", style: "destructive", onPress: () => { clearDiagnostics(); setDiagnosticCount(0); snack.show("Local diagnostics cleared"); } },
            ])}
          >
            <Ionicons name="trash-outline" size={18} color={t.danger} />
            <Text style={{ color: t.danger, fontSize: 15 }}>Clear local diagnostics</Text>
          </Pressable>
        </Section>

        <Section title={STRINGS.links} t={t}>
          <Pressable accessibilityRole="button" style={styles.actionRow} onPress={() => {
            Alert.alert("Open-source licenses", "Built with Expo, React Native, expo-router, expo-audio, expo-notifications, react-native-pdf, react-native-android-widget and other MIT/Apache-2.0 packages. See package.json for the full list.", [{ text: "OK" }]);
          }}>
            <Ionicons name="library-outline" size={18} color={t.accent} />
            <Text style={{ color: t.text, fontSize: 15 }}>Open-source licenses</Text>
          </Pressable>
          <Pressable accessibilityRole="button" style={styles.actionRow} onPress={() => {
            Alert.alert("Support", "Rama Open Notes is offline-first. For issues or feature requests, export a backup from Settings → Data and share it with the maintainer.", [{ text: "OK" }]);
          }}>
            <Ionicons name="help-buoy-outline" size={18} color={t.accent} />
            <Text style={{ color: t.text, fontSize: 15 }}>Help & support</Text>
          </Pressable>
        </Section>

        <Section title="TEMPLATES" t={t}>
          {store.prefs.customTemplates.length === 0 && (
            <Text style={{ color: t.sub, fontSize: 13 }}>No custom templates — save one from any note&rsquo;s meta panel</Text>
          )}
          {store.prefs.customTemplates.map((tpl) => (
            <View key={tpl.name} style={{ flexDirection: "row", alignItems: "center", paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border, gap: 8 }}>
              <Text style={{ color: t.text, fontSize: 14, flex: 1 }} numberOfLines={1}>{tpl.name}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel={`Delete template ${tpl.name}`} onPress={() => store.setPrefs({ customTemplates: store.prefs.customTemplates.filter((x) => x.name !== tpl.name) })} hitSlop={6} style={{ minWidth: 44, minHeight: 40, alignItems: "center", justifyContent: "center" }}>
                <Ionicons name="trash-outline" size={16} color={t.danger} />
              </Pressable>
            </View>
          ))}
        </Section>

        <Section title="STATISTICS" t={t}>
          <Row label="Notes" t={t}>
            <Text style={{ color: t.text, fontSize: 14 }}>{store.activeNotes().length} active · {store.notes.filter((n) => n.deletedAt !== null).length} in trash</Text>
          </Row>
          <Row label="Folders" t={t}>
            <Text style={{ color: t.text, fontSize: 14 }}>{store.folderNames().length}</Text>
          </Row>
          <Row label="Words" t={t}>
            <Text style={{ color: t.text, fontSize: 14 }}>{store.activeNotes().reduce((a, n) => a + (n.body.trim() ? n.body.trim().split(/\s+/).length : 0), 0).toLocaleString()}</Text>
          </Row>
          <Row label="Pinned" t={t}>
            <Text style={{ color: t.text, fontSize: 14 }}>{store.activeNotes().filter((n) => n.pinned).length}</Text>
          </Row>
          <Row label="Locked" t={t}>
            <Text style={{ color: t.text, fontSize: 14 }}>{store.activeNotes().filter((n) => n.locked).length}</Text>
          </Row>
          <Row label="Attachments" t={t}>
            <Text style={{ color: t.text, fontSize: 14 }}>{store.activeNotes().reduce((a, n) => a + n.images.length + n.files.length, 0)}</Text>
          </Row>
        </Section>

        <Section title="NOTIFICATIONS" t={t}>
          {([
            ["On this day", "notifyOnThisDay"],
            ["Streak reminder", "notifyStreakRisk"],
            ["Weekly report", "notifyWeeklyReport"],
            ["Daily review", "notifyReview"],
          ] as const).map(([label, key]) => (
            <Row key={key} label={label} t={t}>
              <Pressable accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked: !!(store.prefs as any)[key] }} onPress={() => {
                const next = { ...store.prefs, [key]: !(store.prefs as any)[key] };
                store.setPrefs({ [key]: !(store.prefs as any)[key] } as any);
                void syncAmbientNotifications(next);
                success();
              }} style={{ minHeight: 40, justifyContent: "center" }}>
                <Text style={{ color: (store.prefs as any)[key] ? t.accent : t.sub, fontSize: 14, fontWeight: "600" }}>
                  {(store.prefs as any)[key] ? "On" : "Off"}
                </Text>
              </Pressable>
            </Row>
          ))}
          {store.prefs.notifyReview && (
            <>
              <Row label="Review notes older than" t={t}>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                  {REVIEW_INTERVAL_OPTIONS.map((days) => {
                    const selected = store.prefs.reviewIntervalDays === days;
                    return (
                      <Pressable
                        key={days}
                        accessibilityRole="button"
                        accessibilityLabel={`${days} ${days === 1 ? "day" : "days"}`}
                        accessibilityState={{ selected }}
                        onPress={() => store.setPrefs({ reviewIntervalDays: days })}
                        style={{ minWidth: 48, minHeight: 40, justifyContent: "center", alignItems: "center", paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: selected ? t.accent : t.border, backgroundColor: selected ? t.accent + "18" : "transparent" }}
                      >
                        <Text style={{ color: selected ? t.accent : t.sub, fontSize: 14, fontWeight: "600" }}>{days}d</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </Row>
              <Row label="Minimum note length" t={t}>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                  {REVIEW_MIN_WORD_OPTIONS.map((words) => {
                    const selected = store.prefs.reviewMinWords === words;
                    return (
                      <Pressable
                        key={words}
                        accessibilityRole="button"
                        accessibilityLabel={`${words} words`}
                        accessibilityState={{ selected }}
                        onPress={() => store.setPrefs({ reviewMinWords: words })}
                        style={{ minWidth: 56, minHeight: 40, justifyContent: "center", alignItems: "center", paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: selected ? t.accent : t.border, backgroundColor: selected ? t.accent + "18" : "transparent" }}
                      >
                        <Text style={{ color: selected ? t.accent : t.sub, fontSize: 14, fontWeight: "600" }}>{words}</Text>
                      </Pressable>
                    );
                  })}
                </View>
                <Text style={{ color: t.sub, fontSize: 12, marginTop: 8 }}>Locked, archived, deleted, and incognito notes are never selected.</Text>
              </Row>
            </>
          )}
        </Section>

        <Section title="PREFERENCES" t={t}>
          <Row label="Haptic feedback" t={t}>
            <Pressable accessibilityRole="switch" accessibilityLabel="Haptic feedback" accessibilityState={{ checked: store.prefs.haptics }} onPress={() => store.setPrefs({ haptics: !store.prefs.haptics })} style={{ minHeight: 40, justifyContent: "center" }}>
              <Text style={{ color: store.prefs.haptics ? t.accent : t.sub, fontSize: 14, fontWeight: "600" }}>
                {store.prefs.haptics ? "On" : "Off"}
              </Text>
            </Pressable>
          </Row>
          <Row label="App lock" t={t}>
            {store.prefs.passcodeHash ? (
              <View style={{ flexDirection: "row", gap: 14 }}>
                <Pressable accessibilityRole="button" accessibilityLabel="Change app PIN" onPress={() => { setPin1(""); setPin2(""); setPinModal("change"); }} style={{ minHeight: 40, justifyContent: "center" }}>
                  <Text style={{ color: t.accent, fontSize: 14 }}>Change</Text>
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel="Disable app PIN" onPress={() => { setPinModal("remove"); setPin1(""); setPin2(""); }} style={{ minHeight: 40, justifyContent: "center" }}>
                  <Text style={{ color: t.danger, fontSize: 14 }}>Disable</Text>
                </Pressable>
              </View>
            ) : (
              <Pressable accessibilityRole="button" accessibilityLabel="Enable app PIN lock" onPress={() => { setPin1(""); setPin2(""); setPinModal("set"); }} style={{ minHeight: 40, justifyContent: "center" }}>
                <Text style={{ color: t.accent, fontSize: 14 }}>Enable PIN lock</Text>
              </Pressable>
            )}
          </Row>
        </Section>

        <Section title="BACKUP & RESTORE" t={t}>
          <View style={{ backgroundColor: t.sidebar, borderRadius: 12, padding: 12, marginBottom: 12 }}>
            <Text style={{ color: t.sub, fontSize: 12, lineHeight: 18 }}>
              Manual cloud backup — nothing syncs automatically.{"\n\n"}
              1. Tap <Text style={{ color: t.text, fontWeight: "600" }}>Export Backup</Text> and pick <Text style={{ color: t.text, fontWeight: "600" }}>Google Drive</Text> (or Files) in the share sheet to save the .zip.{"\n"}
              2. To restore on this or another device, tap <Text style={{ color: t.text, fontWeight: "600" }}>Import Backup</Text> and choose that file from Drive.{"\n"}
              3. Pick <Text style={{ color: t.text, fontWeight: "600" }}>Merge</Text> to add missing notes, or <Text style={{ color: t.text, fontWeight: "600" }}>Replace</Text> to restore exactly what the backup contains.
            </Text>
          </View>
          <Row label="Backup passphrase (optional)" t={t}>
            <TextInput
              accessibilityLabel="Backup passphrase"
              style={{ borderWidth: 1, borderRadius: 10, borderColor: t.border, paddingHorizontal: 12, paddingVertical: 9, color: t.text, fontSize: 14 }}
              value={backupPass} onChangeText={setBackupPass} secureTextEntry autoCapitalize="none" autoCorrect={false}
              placeholder="Encrypt this backup" placeholderTextColor={t.sub}
            />
          </Row>
          <Pressable accessibilityRole="button" accessibilityLabel="Export encrypted backup" accessibilityState={{ disabled: backupBusy !== null, busy: backupBusy === "export" }} style={styles.actionRow} disabled={backupBusy !== null} onPress={async () => {
            setBackupBusy("export");
            let path: string | null = null;
            try {
              path = await exportBackup(backupPass.trim() || undefined);
              if (await Sharing.isAvailableAsync()) {
                await Sharing.shareAsync(path, { mimeType: "application/zip", dialogTitle: "Save Rama Open Notes backup" });
              }
              store.setPrefs({ lastManualBackupAt: Date.now() });
              snack.show("Backup exported — choose Google Drive or Files to save it"); success();
            } catch (e) { snack.show(backupErrorMessage(e)); }
            finally {
              setBackupBusy(null);
              if (path) { const fs = await import("expo-file-system/legacy"); fs.deleteAsync(path, { idempotent: true }).catch(() => {}); }
            }
          }}>
            {backupBusy === "export" ? <ActivityIndicator size="small" color={t.accent} /> : <Ionicons name="cloud-upload-outline" size={18} color={t.accent} />}
            <Text style={{ color: t.text, fontSize: 15 }}>{backupBusy === "export" ? "Creating backup…" : "Export Backup (.zip)"}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Import backup" accessibilityState={{ disabled: backupBusy !== null, busy: backupBusy === "import" }} style={styles.actionRow} disabled={backupBusy !== null} onPress={async () => {
            setBackupBusy("import");
            try {
              const res = await DocumentPicker.getDocumentAsync({ type: "*/*", copyToCacheDirectory: true });
              if (res.canceled || !res.assets?.[0]) return;
              const inspected = await inspectBackupFile(res.assets[0].uri);
              setRestoreInfo(inspected); setRestorePass(""); setRestoreMode("merge");
            } catch (e) { snack.show(backupErrorMessage(e)); }
            finally { setBackupBusy(null); }
          }}>
            {backupBusy === "import" ? <ActivityIndicator size="small" color={t.accent} /> : <Ionicons name="cloud-download-outline" size={18} color={t.accent} />}
            <Text style={{ color: t.text, fontSize: 15 }}>{backupBusy === "import" ? "Reading backup…" : "Import Backup"}</Text>
          </Pressable>
          {(store.prefs.lastManualBackupAt > 0 || store.prefs.lastManualRestoreAt > 0) && (
            <Text style={{ color: t.sub, fontSize: 12, marginTop: -4, marginBottom: 8, marginLeft: 30 }}>
              {store.prefs.lastManualBackupAt > 0 && `Last backup ${new Date(store.prefs.lastManualBackupAt).toLocaleString()}`}
              {store.prefs.lastManualBackupAt > 0 && store.prefs.lastManualRestoreAt > 0 && " · "}
              {store.prefs.lastManualRestoreAt > 0 && `Last restore ${new Date(store.prefs.lastManualRestoreAt).toLocaleString()}`}
            </Text>
          )}
        </Section>

        <Section title={STRINGS.data} t={t}>
          <Pressable accessibilityRole="button" style={styles.actionRow} onPress={async () => {
            try {
              const message = await store.exportJSON(backupPass.trim() || undefined);
              await Share.share({ message });
              store.setPrefs({ lastExportAt: Date.now(), lastBackupError: undefined });
            } catch (error) {
              snack.show(error instanceof BackupError ? error.message : "Export failed");
            }
          }}>
            <Ionicons name="share-outline" size={18} color={t.accent} />
            <Text style={{ color: t.text, fontSize: 15 }}>{STRINGS.exportAll}</Text>
          </Pressable>
          <Text style={{ color: t.sub, fontSize: 11, lineHeight: 16, marginTop: -6, marginBottom: 8, marginLeft: 30 }}>
            JSON export uses the backup passphrase above. Locked notes require it and are restored unlocked without their PIN verifiers.
          </Text>
          {store.prefs.lastExportAt > 0 && (
            <Text style={{ color: t.sub, fontSize: 12, marginTop: -8, marginBottom: 8, marginLeft: 30 }}>
              Last exported {new Date(store.prefs.lastExportAt).toLocaleString()}
            </Text>
          )}
          <Row label={STRINGS.autoBackup} t={t}>
            <Pressable accessibilityRole="switch" accessibilityLabel={STRINGS.autoBackup} accessibilityState={{ checked: store.prefs.autoBackup }} onPress={() => {
              if (!store.prefs.autoBackup && !store.prefs.backupDirUri) { snack.show("Choose a backup location first"); return; }
              store.setPrefs({ autoBackup: !store.prefs.autoBackup, lastBackupError: undefined });
              void syncBackgroundBackupRegistration();
              if (store.prefs.autoBackup) void requestAutoBackup();
              success();
            }} style={{ minHeight: 40, justifyContent: "center" }}>
              <Text style={{ color: store.prefs.autoBackup ? t.accent : t.sub, fontSize: 14, fontWeight: "600" }}>{store.prefs.autoBackup ? "On" : "Off"}</Text>
            </Pressable>
          </Row>
          <Pressable accessibilityRole="button" style={styles.actionRow} onPress={async () => {
            try {
              const fs = await import("expo-file-system/legacy");
              let dir: string;
              if (Platform.OS === "android") {
                const perm = await (fs as any).StorageAccessFramework.requestDirectoryPermissionsAsync();
                if (!perm.granted) return;
                dir = perm.directoryUri;
              } else {
                dir = `${fs.documentDirectory}backups/`;
                await fs.makeDirectoryAsync(dir, { intermediates: true });
              }
              store.setPrefs({ backupDirUri: dir, lastBackupError: undefined });
              void syncBackgroundBackupRegistration();
              const uri = await store.backupNow(dir);
              snack.show(uri ? (Platform.OS === "android" ? "Backup saved to folder" : "Backup saved in the app's Files folder") : (store.prefs.lastBackupError ?? "Backup failed"));
              if (uri) success();
            } catch { snack.show("Couldn't set the backup location"); }
          }}>
            <Ionicons name="folder-open-outline" size={18} color={t.accent} />
            <Text style={{ color: t.text, fontSize: 15 }}>{STRINGS.chooseBackupFolder}{store.prefs.backupDirUri ? " ✓" : ""}</Text>
          </Pressable>
          <Text style={{ color: t.sub, fontSize: 11, lineHeight: 16, marginTop: -6, marginBottom: 8, marginLeft: 30 }}>
            {Platform.OS === "android" ? "When enabled, the system schedules best-effort weekly encrypted backups. Timing depends on battery and OS restrictions." : "iOS backups stay in this app's Files folder. Background timing is controlled by the system; export a ZIP to copy them elsewhere."}
          </Text>
          {(store.prefs.lastBackupAt > 0 || store.prefs.lastBackupError) && (
            <Text style={{ color: store.prefs.lastBackupError ? t.danger : t.sub, fontSize: 12, marginTop: -4, marginBottom: 8, marginLeft: 30 }}>
              {store.prefs.lastBackupAt > 0 && `Last backup ${new Date(store.prefs.lastBackupAt).toLocaleString()}`}
              {store.prefs.lastBackupError ? ` · ${store.prefs.lastBackupError}` : ""}
            </Text>
          )}
          <Pressable accessibilityRole="button" style={styles.actionRow} onPress={async () => {
            const n = await store.cleanOrphans();
            snack.show(n ? `Removed ${n} orphaned file(s)` : "No orphaned files found"); success();
          }}>
            <Ionicons name="sparkles-outline" size={18} color={t.accent} />
            <Text style={{ color: t.text, fontSize: 15 }}>Scan &amp; clean orphaned files</Text>
          </Pressable>
          <Pressable accessibilityRole="button" style={styles.actionRow} onPress={async () => {
            const fs = await import("expo-file-system/legacy");
            const lines: string[] = [];
            let total = 0;
            for (const f of store.folders) {
              const notes = store.activeNotes().filter((n) => n.folder === f.name);
              const words = notes.reduce((a, n) => a + (n.body.trim() ? n.body.trim().split(/\s+/).length : 0), 0);
              lines.push(`${f.name || "Root"}: ${notes.length} notes · ${words} words`);
            }
            const root = store.activeNotes().filter((n) => !n.folder);
            if (root.length) lines.unshift(`Root: ${root.length} notes`);
            for (const sub of ["images", "files", "attachments", "dup"]) {
              try {
                const dir = `${fs.documentDirectory}${sub}/`;
                let bytes = 0;
                for (const f2 of (await fs.readDirectoryAsync(dir)).slice(0, 300)) {
                  const info = await fs.getInfoAsync(`${dir}${f2}`);
                  if (info.exists) bytes += (info as any).size ?? 0;
                }
                total += bytes;
                lines.push(`${sub}/: ${(bytes / 1048576).toFixed(1)} MB on disk`);
              } catch {}
            }
            lines.push(`Attachments total: ${(total / 1048576).toFixed(1)} MB`);
            const largest = [...store.activeNotes()].sort((a, b) => b.body.length - a.body.length).slice(0, 3);
            largest.forEach((n) => lines.push(`Largest: "${(n.title || "Untitled").slice(0, 30)}" ${Math.round(n.body.length / 1024)}KB`));
            Alert.alert("Storage", lines.join("\n"));
          }}>
            <Ionicons name="pie-chart-outline" size={18} color={t.accent} />
            <Text style={{ color: t.text, fontSize: 15 }}>Storage breakdown</Text>
          </Pressable>
          <Pressable accessibilityRole="button" style={styles.actionRow} onPress={async () => {
            const uri = await store.backupNow();
            snack.show(uri ? "Backup written" : (store.prefs.backupDirUri ? (store.prefs.lastBackupError ?? "Backup failed") : "Set a backup location first"));
          }}>
            <Ionicons name="cloud-download-outline" size={18} color={t.accent} />
            <Text style={{ color: t.text, fontSize: 15 }}>{STRINGS.backUpNow}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" style={styles.actionRow} onPress={async () => {
            const res = await DocumentPicker.getDocumentAsync({ type: "application/json", copyToCacheDirectory: true });
            if (res.canceled || !res.assets?.[0]) return;
            try {
              const fs = await import("expo-file-system/legacy");
              const text = await fs.readAsStringAsync(res.assets[0].uri);
              setJsonRestore({ text, name: res.assets[0].name ?? "JSON backup" });
              setJsonRestorePass("");
            } catch {
              snack.show("Import failed — invalid file");
            }
          }}>
            <Ionicons name="download-outline" size={18} color={t.accent} />
            <Text style={{ color: t.text, fontSize: 15 }}>{STRINGS.importNotes}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" style={styles.actionRow} onPress={async () => {
            const res = await DocumentPicker.getDocumentAsync({ type: "text/markdown,text/plain", copyToCacheDirectory: true });
            if (res.canceled || !res.assets?.[0]) return;
            try {
              const fs = await import("expo-file-system/legacy");
              const text = await fs.readAsStringAsync(res.assets[0].uri);
              const name = res.assets[0].name?.replace(/\.(md|markdown|txt)$/i, "") || "Imported";
              store.createNote({ title: name, body: text });
              snack.show("Markdown imported");
            } catch { snack.show("Import failed"); }
          }}>
            <Ionicons name="document-text-outline" size={18} color={t.accent} />
            <Text style={{ color: t.text, fontSize: 15 }}>{STRINGS.importMarkdown}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" style={styles.actionRow} onPress={() => {
            Alert.alert("Reset all data?", "This permanently deletes every note, folder, tag, template, and preference. This cannot be undone.", [
              { text: "Cancel", style: "cancel" },
              { text: "Reset everything", style: "destructive", onPress: async () => { await store.resetAll(); snack.show("All data reset"); } },
            ]);
          }}>
            <Ionicons name="trash-outline" size={18} color={t.danger} />
            <Text style={{ color: t.danger, fontSize: 15 }}>Reset all data</Text>
          </Pressable>
        </Section>
      </ScrollView>
      <EdgeFadeOverlay edges={["top", "bottom"]} />
      </View>

      {/* passcode modal */}
      {pinModal && (
        <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.5)", alignItems: "center", justifyContent: "center" }}>
          <View style={{ width: "80%", borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, backgroundColor: t.card, padding: 20 }}>
            <Text style={{ color: t.text, fontSize: 16, fontWeight: "600", marginBottom: 12 }}>
              {pinModal === "remove" ? "Disable app lock?" : pinModal === "change" ? "New PIN" : "Set PIN lock"}
            </Text>
            {pinModal !== "remove" && (
              <>
                <PinField label="PIN (4-8 digits)" value={pin1} onChange={setPin1} theme={t} />
                <PinField label="Confirm PIN" value={pin2} onChange={setPin2} theme={t} />
              </>
            )}
            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 10, marginTop: 14 }}>
              <Pressable onPress={() => setPinModal(null)} style={{ paddingVertical: 8, paddingHorizontal: 14 }}>
                <Text style={{ color: t.sub }}>Cancel</Text>
              </Pressable>
              <Pressable onPress={async () => {
                try {
                  if (pinModal === "remove") {
                    await store.changePasscode("", "");
                    setPinModal(null); snack.show("App lock disabled"); return;
                  }
                  if (pin1.length < 4 || pin1 !== pin2) { snack.show("PINs must match (min 4 digits)"); return; }
                  const salt = newPinSalt();
                  await store.changePasscode(await hashPasscode(pin1, salt), salt);
                  setPinModal(null); snack.show("App lock enabled");
                } catch {
                  snack.show("Couldn't update app lock — backup key storage is unavailable");
                }
              }} style={{ paddingVertical: 8, paddingHorizontal: 14 }}>
                <Text style={{ color: t.accent, fontWeight: "600" }}>Save</Text>
              </Pressable>
            </View>
          </View>
        </View>
      )}

      {jsonRestore && (
        <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.5)", alignItems: "center", justifyContent: "center", padding: 24 }}>
          <View style={{ width: "100%", borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, backgroundColor: t.card, padding: 20 }}>
            <Text style={{ color: t.text, fontSize: 16, fontWeight: "600", marginBottom: 6 }}>Import JSON backup?</Text>
            <Text style={{ color: t.sub, fontSize: 13, lineHeight: 19, marginBottom: 12 }}>
              {jsonRestore.name}. Enter its passphrase if it was encrypted. Imported locked notes are restored unlocked.
            </Text>
            <TextInput
              style={{ borderWidth: 1, borderRadius: 10, borderColor: t.border, paddingHorizontal: 12, paddingVertical: 9, color: t.text, fontSize: 14, marginBottom: 12 }}
              value={jsonRestorePass} onChangeText={setJsonRestorePass} secureTextEntry autoCapitalize="none" autoCorrect={false}
              placeholder="Backup passphrase (if required)" placeholderTextColor={t.sub}
            />
            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 10 }}>
              <Pressable disabled={jsonRestoreBusy} onPress={() => setJsonRestore(null)} style={{ paddingVertical: 8, paddingHorizontal: 14 }}>
                <Text style={{ color: t.sub }}>Cancel</Text>
              </Pressable>
              <Pressable disabled={jsonRestoreBusy} onPress={async () => {
                setJsonRestoreBusy(true);
                try {
                  const added = await store.importJSON(jsonRestore.text, jsonRestorePass.trim() || undefined);
                  setJsonRestore(null);
                  snack.show(`${added} note(s) imported`);
                } catch (error) {
                  snack.show(error instanceof BackupError ? error.message : "Import failed — invalid file");
                } finally { setJsonRestoreBusy(false); }
              }} style={{ paddingVertical: 8, paddingHorizontal: 14 }}>
                <Text style={{ color: t.accent, fontWeight: "600" }}>{jsonRestoreBusy ? "Importing…" : "Import"}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      )}

      {/* backup restore preview */}
      {restoreInfo && (
        <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.5)", alignItems: "center", justifyContent: "center", padding: 24 }}>
          <View style={{ width: "100%", borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, backgroundColor: t.card, padding: 20 }}>
            <Text style={{ color: t.text, fontSize: 16, fontWeight: "600", marginBottom: 6 }}>Restore backup?</Text>
            <Text style={{ color: t.sub, fontSize: 13, lineHeight: 19, marginBottom: 12 }}>
              {restoreInfo.manifest.encryptedManifest
                ? "Encrypted backup — filenames, dates and note counts are verified after you enter its passphrase."
                : `Created ${restoreInfo.manifest.exportedAt ? new Date(restoreInfo.manifest.exportedAt).toLocaleString() : "unknown date"}\n${restoreInfo.manifest.noteCount} note${restoreInfo.manifest.noteCount === 1 ? "" : "s"}${(restoreInfo.manifest.attachments?.length ?? 0) > 0 ? ` · ${restoreInfo.manifest.attachments.length} attachment${restoreInfo.manifest.attachments.length === 1 ? "" : "s"}` : ""}`}
              {restoreInfo.manifest.encrypted && !restoreInfo.manifest.encryptedManifest && "\nEncrypted backup"}
            </Text>
            {restoreInfo.manifest.encrypted && (
              <TextInput
                style={{ borderWidth: 1, borderRadius: 10, borderColor: t.border, paddingHorizontal: 12, paddingVertical: 9, color: t.text, fontSize: 14, marginBottom: 12 }}
                value={restorePass} onChangeText={setRestorePass} secureTextEntry autoCapitalize="none" autoCorrect={false}
                placeholder="Backup passphrase" placeholderTextColor={t.sub}
              />
            )}
            <Text style={{ color: t.sub, fontSize: 11, fontWeight: "700", letterSpacing: 1, marginBottom: 6 }}>RESTORE MODE</Text>
            <View style={{ flexDirection: "row", gap: 8, marginBottom: 12 }}>
              {(["merge", "replace"] as const).map((m) => (
                <Pressable key={m} onPress={() => setRestoreMode(m)}
                  style={{ flex: 1, borderRadius: 10, borderWidth: 1, borderColor: restoreMode === m ? t.accent : t.border, paddingVertical: 9, alignItems: "center" }}>
                  <Text style={{ color: restoreMode === m ? t.accent : t.text, fontSize: 13, fontWeight: "600" }}>{m === "merge" ? "Merge" : "Replace all"}</Text>
                </Pressable>
              ))}
            </View>
            {restoreMode === "replace" && (
              <Text style={{ color: t.danger, fontSize: 12, lineHeight: 17, marginBottom: 12 }}>
                Replace removes every current note, folder and setting, then restores exactly what this backup contains. A rollback snapshot is kept automatically.
              </Text>
            )}
            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 10 }}>
              <Pressable onPress={() => setRestoreInfo(null)} style={{ paddingVertical: 8, paddingHorizontal: 14 }} disabled={restoreBusy}>
                <Text style={{ color: t.sub }}>Cancel</Text>
              </Pressable>
              <Pressable disabled={restoreBusy} onPress={async () => {
                if (restoreInfo.manifest.encrypted && !restorePass.trim()) { snack.show("Enter the backup passphrase"); return; }
                setRestoreBusy(true);
                try {
                  const r = await applyInspectedBackup(restoreInfo, { passphrase: restorePass.trim() || undefined, mode: restoreMode });
                  store.setPrefs({ lastManualRestoreAt: Date.now() });
                  setRestoreInfo(null);
                  snack.show(restoreMode === "replace"
                    ? `Restored ${r.added} notes`
                    : `Restored ${r.added} note${r.added === 1 ? "" : "s"} · ${r.skipped} already present`);
                  success();
                } catch (e) { snack.show(backupErrorMessage(e)); }
                finally { setRestoreBusy(false); }
              }} style={{ paddingVertical: 8, paddingHorizontal: 14, opacity: restoreBusy ? 0.6 : 1 }}>
                {restoreBusy ? <ActivityIndicator size="small" color={t.accent} /> : <Text style={{ color: t.accent, fontWeight: "600" }}>Restore</Text>}
              </Pressable>
            </View>
          </View>
        </View>
      )}
    </View>
  );
}

function PinField({ label, value, onChange, theme }: any) {
  return (
    <View style={{ marginBottom: 10 }}>
      <Text style={{ color: theme.sub, fontSize: 12, marginBottom: 4 }}>{label}</Text>
      <TextInput
        style={{ borderWidth: 1, borderRadius: 10, borderColor: theme.border, paddingHorizontal: 12, paddingVertical: 10, color: theme.text, fontSize: 16, letterSpacing: 4 }}
        value={value} onChangeText={(v) => onChange(v.replace(/[^0-9]/g, "").slice(0, 8))}
        keyboardType="number-pad" secureTextEntry maxLength={8}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 8, paddingTop: 0, paddingBottom: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  hbtn: { padding: 8 },
  headerTitle: { fontSize: 16, fontWeight: "600", marginLeft: 6 },
  section: { fontSize: 11, fontWeight: "700", letterSpacing: 1, marginBottom: 8, marginLeft: 4 },
  card: { borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, padding: 12 },
  themeGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  themeCell: { width: "30%", alignItems: "center" },
  themeCard: { width: "100%", height: 44, borderRadius: 10, padding: 6, justifyContent: "space-between" },
  moreBtn: { marginTop: 10, alignItems: "center" },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 5 },
  row: { flexDirection: "row", alignItems: "center", paddingVertical: 8, gap: 8 },
  rowLabel: { fontSize: 14, flex: 1 },
  actionRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8, minHeight: 44 },
});
