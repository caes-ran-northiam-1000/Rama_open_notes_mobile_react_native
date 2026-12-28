import React, { useState } from "react";
import { View, Text, TextInput, Pressable, StyleSheet, Alert, Share, ActivityIndicator, Platform, Modal } from "react-native";
import { PillScrollView as ScrollView } from "../components/PillScroll";
import * as DocumentPicker from "expo-document-picker";
import * as Sharing from "expo-sharing";
import Constants from "expo-constants";
import { hashPasscode, newPinSalt } from "../lib/cryptoNotes";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useStore } from "../lib/useStore";
import { store } from "../lib/store";
import { useTheme, useHeaderInset } from "../lib/hooks";
import { SortOption } from "../lib/types";
import { SHELL_THEMES } from "../lib/shellTheme";
import { useSnackbar } from "../components/Snackbar";
import { EdgeFadeOverlay } from "../components/EdgeFade";
import { APP_FONTS, APP_FONT_WEIGHTS, fontFamilyFor, normalizeFontWeight, SYSTEM_FONT_PREVIEW, useAllFonts } from "../lib/fonts";
import { digestNoteBody, JOURNAL_FOLDER } from "../lib/journal";
import { STRINGS } from "../lib/strings";
import { scheduleJournalPrompt, syncAmbientNotifications } from "../lib/notifications";
import { success } from "../lib/haptics";
import { applyInspectedBackup, backupErrorMessage, exportBackup, inspectBackupFile } from "../lib/cloudBackup";
import { BackupError, type InspectedBackup } from "../lib/backup";
import { clearDiagnostics, exportDiagnostics, snapshotDiagnostics } from "../lib/diagnostics";
import { REVIEW_INTERVAL_OPTIONS, REVIEW_MIN_WORD_OPTIONS } from "../lib/review";
import { SYNC_PROVIDERS } from "../lib/sync";
import { APP_LANGUAGES } from "../lib/languages";

function Section({ title, t, children }: any) {
  if (t.dark) {
    return (
      <View style={[styles.darkSection, { backgroundColor: t.card, borderColor: t.border }]}>
        <Text style={[styles.darkSectionTitle, { color: t.text }]}>{title}</Text>
        {children}
      </View>
    );
  }
  return (
    <View style={{ marginBottom: 22 }}>
      <View style={styles.sectionHeading}>
        <View style={[styles.sectionMarker, { backgroundColor: t.accent }]} />
        <Text style={[styles.section, { color: t.sub }]}>{title}</Text>
      </View>
      <View style={[styles.card, { backgroundColor: t.card, borderColor: t.border }]}>{children}</View>
    </View>
  );
}
function Row({ label, t, children }: any) {
  return (
    <View style={[styles.row, {
      flexDirection: "column",
      alignItems: "stretch",
      paddingVertical: 12,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: t.border,
    }]}>
      <Text style={[styles.rowLabel, { color: t.text, marginBottom: 8 }]}>{label}</Text>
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
      style={[styles.chip, { minHeight: 40, justifyContent: "center", borderWidth: selected && t.dark ? 1.5 : 1, borderColor: selected ? t.accent : t.border, backgroundColor: selected ? t.accent + (t.dark ? "24" : "18") : "transparent" }]}
    >{children}</Pressable>
  );
}

const FONT_WEIGHT_STYLES = { 400: "400", 500: "500", 600: "600", 700: "700" } as const;

export default function SettingsScreen() {
  useStore((state) => state.rev);
  const t = useTheme();
  const headerInset = useHeaderInset();
  const [fontsLoaded] = useAllFonts();
  const snack = useSnackbar();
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
  const [fontModalOpen, setFontModalOpen] = useState(false);
  const [fontDropdownOpen, setFontDropdownOpen] = useState(false);
  const [draftFontFamily, setDraftFontFamily] = useState(store.prefs.fontFamily);
  const [draftFontWeight, setDraftFontWeight] = useState(normalizeFontWeight(store.prefs.fontWeight));
  const [languageModalOpen, setLanguageModalOpen] = useState(false);
  const [languageDropdownOpen, setLanguageDropdownOpen] = useState(false);
  const [draftLanguage, setDraftLanguage] = useState(store.prefs.language);
  const activeFont = APP_FONTS.find((font) => font.id === store.prefs.fontFamily);
  const activeFontLabel = store.prefs.fontFamily ? activeFont?.label ?? "System" : "System";
  const activeLanguage = APP_LANGUAGES.find((language) => language.code === store.prefs.language) ?? APP_LANGUAGES[0];
  const openFontSettings = () => {
    setDraftFontFamily(store.prefs.fontFamily);
    setDraftFontWeight(normalizeFontWeight(store.prefs.fontWeight));
    setFontDropdownOpen(false);
    setFontModalOpen(true);
  };
  const applyFontSettings = () => {
    store.setPrefs({ fontFamily: draftFontFamily, fontWeight: draftFontWeight });
    setFontModalOpen(false);
    setFontDropdownOpen(false);
    success();
    snack.show("Font applied throughout the app");
  };
  const openLanguageSettings = () => {
    setDraftLanguage(store.prefs.language);
    setLanguageDropdownOpen(false);
    setLanguageModalOpen(true);
  };
  const applyLanguageSettings = () => {
    store.setPrefs({ language: draftLanguage });
    setLanguageModalOpen(false);
    setLanguageDropdownOpen(false);
    success();
    snack.show("Language preference saved");
  };
return (
    <View style={[styles.root, { backgroundColor: t.bg }]}>
      <View style={[styles.header, { backgroundColor: t.bg, borderBottomColor: t.border, paddingTop: headerInset }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={() => router.back()} hitSlop={8} style={[styles.hbtn, { backgroundColor: t.card, borderColor: t.border }]}>
          <Ionicons name="chevron-back" size={20} color={t.text} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: t.text }]}>Settings</Text>
      </View>
      <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 18, paddingBottom: 48 }}>
        <View style={[styles.hero, { backgroundColor: t.card, borderColor: t.border }]}>
          <View style={styles.heroTop}>
            <View style={[styles.heroIcon, { backgroundColor: t.accent + "18" }]}>
              <Ionicons name="options-outline" size={22} color={t.accent} />
            </View>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={[styles.heroTitle, { color: t.text }]}>Make this space yours</Text>
              <Text style={[styles.heroDescription, { color: t.sub }]}>
                Shape your writing experience, protect your library, and manage your data.
              </Text>
            </View>
          </View>
        </View>
        <Section title={STRINGS.appearance} t={t}>
          <View style={styles.themeGrid}>
            {SHELL_THEMES.map((theme) => {
              const active = store.prefs.themeId === theme.id;
              const colors = theme.colors;
              return (
                <Pressable
                  key={theme.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Use ${theme.name} theme`}
                  accessibilityState={{ selected: active }}
                  onPress={() => { store.setPrefs({ themeId: theme.id }); success(); }}
                  style={styles.themeCell}
                >
                  <View style={[styles.themeCard, { backgroundColor: colors.window, borderColor: active ? colors.accent : colors.border, borderWidth: active ? 2 : 1 }]}>
                    <View style={{ flexDirection: "row", gap: 4 }}>
                      <View style={{ width: 18, height: 18, borderRadius: 5, backgroundColor: colors.sidebar }} />
                      <View style={{ flex: 1, height: 18, borderRadius: 5, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }} />
                    </View>
                    <View style={{ width: 30, height: 6, borderRadius: 3, backgroundColor: colors.accent, marginTop: 7 }} />
                  </View>
                  <Text style={{ color: active ? t.accent : t.sub, fontSize: 12, marginTop: 6, fontWeight: active ? "700" : "500" }} numberOfLines={1}>
                    {theme.name}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={{ color: t.sub, fontSize: 12, marginTop: 8 }}>
            Theme selection is independent of your device appearance.
          </Text>
        </Section>
        <Section title="Accessibility" t={t}>
          <Row label="High contrast" t={t}>
            <Pressable accessibilityRole="switch" accessibilityLabel="High contrast" accessibilityState={{ checked: store.prefs.highContrast }} onPress={() => store.setPrefs({ highContrast: !store.prefs.highContrast })} style={{ minHeight: 40, justifyContent: "center" }}>
              <Text style={{ color: store.prefs.highContrast ? t.accent : t.sub, fontSize: 14, fontWeight: "600" }}>{store.prefs.highContrast ? "On" : "Off"}</Text>
            </Pressable>
          </Row>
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
            <Pressable accessibilityRole="checkbox" accessibilityLabel="Pinned notes first" accessibilityState={{ checked: store.prefs.pinnedFirst }} onPress={() => store.setPrefs({ pinnedFirst: !store.prefs.pinnedFirst })} style={{ minWidth: 34, minHeight: 40, justifyContent: "center" }}>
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
          <Row label="Typography" t={t}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Choose app font. Current font: ${activeFontLabel}, weight ${normalizeFontWeight(store.prefs.fontWeight)}`}
              onPress={openFontSettings}
              style={[styles.fontSummary, { borderColor: t.border, backgroundColor: t.bg }]}
            >
              <View style={[styles.fontSummaryIcon, { backgroundColor: t.accent + "18" }]}>
                <Ionicons name="text-outline" size={19} color={t.accent} />
              </View>
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={{ color: t.text, fontSize: 14, fontWeight: "700" }}>{activeFontLabel}</Text>
                <Text style={{ color: t.sub, fontSize: 12 }}>Weight {normalizeFontWeight(store.prefs.fontWeight)} · applied app-wide</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={t.sub} />
            </Pressable>
            <Text
              style={{
                color: t.text,
                fontSize: 18,
                lineHeight: 25,
                marginTop: 12,
                fontFamily: fontFamilyFor(store.prefs.fontFamily, store.prefs.fontWeight) ?? SYSTEM_FONT_PREVIEW,
                fontWeight: FONT_WEIGHT_STYLES[normalizeFontWeight(store.prefs.fontWeight)],
              }}
            >
              Thoughtful words, beautifully set.
            </Text>
            <Text style={{ color: t.sub, fontSize: 12, marginTop: 3 }}>Choose a typeface and weight for the entire app.</Text>
          </Row>
          <Row label="Preferred language" t={t}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Choose preferred language. Current language: ${activeLanguage.name}`}
              onPress={openLanguageSettings}
              style={[styles.fontSummary, { borderColor: t.border, backgroundColor: t.bg }]}
            >
              <View style={[styles.fontSummaryIcon, { backgroundColor: t.accent + "18" }]}>
                <Ionicons name="language-outline" size={19} color={t.accent} />
              </View>
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={{ color: t.text, fontSize: 14, fontWeight: "700" }}>{activeLanguage.nativeName}</Text>
                <Text style={{ color: t.sub, fontSize: 12 }}>Saved preference · interface remains English for now</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={t.sub} />
            </Pressable>
          </Row>
          <Row label="Auto-correct & spellcheck" t={t}>
            <Pressable accessibilityRole="switch" accessibilityLabel="Auto-correct and spellcheck" accessibilityState={{ checked: store.prefs.autoCorrect }} onPress={() => store.setPrefs({ autoCorrect: !store.prefs.autoCorrect })} style={{ minHeight: 40, justifyContent: "center" }}>
              <Text style={{ color: store.prefs.autoCorrect ? t.accent : t.sub, fontSize: 14, fontWeight: "600" }}>
                {store.prefs.autoCorrect ? "On" : "Off"}
              </Text>
            </Pressable>
          </Row>
          <Row label="Ascending" t={t}>
            <Pressable accessibilityRole="button" accessibilityLabel="Toggle ascending sort" accessibilityState={{ selected: store.prefs.sortAsc }} onPress={() => store.setPrefs({ sortAsc: !store.prefs.sortAsc })} style={{ minWidth: 34, minHeight: 40, justifyContent: "center" }}>
              <Ionicons name={store.prefs.sortAsc ? "arrow-up" : "arrow-down"} size={20} color={t.sub} />
            </Pressable>
          </Row>
        </Section>

<Section title={STRINGS.journal} t={t}>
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
          <Pressable accessibilityRole="button" style={styles.actionRow} onPress={() => {
            const n = store.createNote({ folder: JOURNAL_FOLDER, title: "Digest — " + new Date().toLocaleDateString(), body: digestNoteBody(store.notes) });
            snack.show("Digest note created"); success(); router.push("/note/" + n.id);
          }}>
            <Ionicons name="newspaper-outline" size={18} color={t.accent} />
            <Text style={{ color: t.text, fontSize: 15 }}>{STRINGS.generateDigest}</Text>
          </Pressable>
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
            <Text style={{ color: t.text, fontSize: 14 }}>{Platform.OS === "web" ? "AsyncStorage (web)" : "SQLite (transactional)"}</Text>
          </Row>
        </Section>

        <Section title={STRINGS.privacy} t={t}>
          <Text style={{ color: t.sub, fontSize: 13, lineHeight: 19 }}>
            Core notes and attachments are stored in app-private on-device storage; no hosted notes account or notes service is required. The app may use network access for platform integrations and app updates. Notes leave the device only through an action you initiate, such as export, share, or a configured backup destination. Scheduled local backups are device-key encrypted.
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
              <Pressable accessibilityRole="button" accessibilityLabel={`Delete template ${tpl.name}`} onPress={() => store.setPrefs({ customTemplates: store.prefs.customTemplates.filter((x) => x.name !== tpl.name) })} hitSlop={6} style={{ minWidth: 34, minHeight: 40, alignItems: "center", justifyContent: "center" }}>
                <Ionicons name="trash-outline" size={16} color={t.danger} />
              </Pressable>
            </View>
          ))}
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

        <Section title="DATA & BACKUP" t={t}>
          {SYNC_PROVIDERS.map((provider) => (
            <View key={provider.id} style={[styles.driveSyncCard, { borderColor: t.border, backgroundColor: t.bg }]}>
              <View style={[styles.driveSyncIcon, { backgroundColor: t.accent + "18" }]}>
                <Ionicons name="cloud-outline" size={20} color={t.accent} />
              </View>
              <View style={{ flex: 1, gap: 5 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <Text style={{ color: t.text, fontSize: 14, fontWeight: "700" }}>{provider.label} sync</Text>
                  <Text style={[styles.driveSyncBadge, { color: t.sub, backgroundColor: t.sidebar }]}>
                    {provider.availability === "coming-soon" ? "COMING SOON" : "AVAILABLE"}
                  </Text>
                </View>
                <Text style={{ color: t.sub, fontSize: 12, lineHeight: 17 }}>
                  Sync notes across devices. Google account connection and setup will be added in a future update.
                </Text>
              </View>
            </View>
          ))}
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
            const n = await store.cleanOrphans();
            snack.show(n ? `Removed ${n} orphaned file(s)` : "No orphaned files found"); success();
          }}>
            <Ionicons name="sparkles-outline" size={18} color={t.accent} />
            <Text style={{ color: t.text, fontSize: 15 }}>Scan &amp; clean orphaned files</Text>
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

      <Modal visible={fontModalOpen} animationType="slide" onRequestClose={() => setFontModalOpen(false)}>
        <View style={[styles.fontModalRoot, { backgroundColor: t.bg }]}>
          <View style={[styles.fontModalHeader, { paddingTop: headerInset, borderBottomColor: t.border }]}>
            <Pressable accessibilityRole="button" accessibilityLabel="Close font settings" onPress={() => setFontModalOpen(false)} style={[styles.hbtn, { backgroundColor: t.card, borderColor: t.border }]}>
              <Ionicons name="chevron-back" size={20} color={t.text} />
            </Pressable>
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text style={{ color: t.text, fontSize: 18, fontWeight: "700" }}>Typography</Text>
              <Text style={{ color: t.sub, fontSize: 12, marginTop: 2 }}>Personalize text throughout the app</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Apply font settings" onPress={applyFontSettings} style={[styles.fontApplyButton, { backgroundColor: t.accent }]}>
              <Text style={{ color: t.accentText, fontSize: 13, fontWeight: "700" }}>Apply</Text>
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 44 }}>
            <Text style={[styles.fontEyebrow, { color: t.sub }]}>FONT FAMILY</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: fontDropdownOpen }}
              accessibilityLabel={`Font family: ${draftFontFamily ? APP_FONTS.find((font) => font.id === draftFontFamily)?.label ?? "System" : "System default"}`}
              onPress={() => setFontDropdownOpen((open) => !open)}
              style={[styles.fontDropdownTrigger, { backgroundColor: t.card, borderColor: t.border }]}
            >
              <View style={{ flex: 1 }}>
                <Text style={{ color: t.sub, fontSize: 11 }}>Selected typeface</Text>
                <Text style={{ color: t.text, fontSize: 15, fontWeight: "600", marginTop: 3 }}>
                  {draftFontFamily ? APP_FONTS.find((font) => font.id === draftFontFamily)?.label ?? "System default" : "System default"}
                </Text>
              </View>
              <Ionicons name={fontDropdownOpen ? "chevron-up" : "chevron-down"} size={19} color={t.sub} />
            </Pressable>
            {fontDropdownOpen && (
              <View style={[styles.fontDropdownList, { backgroundColor: t.card, borderColor: t.border }]}>
                {[{ id: "", label: "System default" }, ...APP_FONTS].map((font) => {
                  const selected = draftFontFamily === font.id;
                  const previewFamily = font.id ? fontFamilyFor(font.id, 400) : SYSTEM_FONT_PREVIEW;
                  return (
                    <Pressable
                      key={font.id || "system"}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      onPress={() => { setDraftFontFamily(font.id); setFontDropdownOpen(false); }}
                      style={[styles.fontOption, { borderBottomColor: t.border }]}
                    >
                      <Text style={{ flex: 1, color: selected ? t.accent : t.text, fontSize: 15, fontWeight: "500", fontFamily: previewFamily }}>{font.label}</Text>
                      {selected ? <Ionicons name="checkmark" size={18} color={t.accent} /> : null}
                    </Pressable>
                  );
                })}
              </View>
            )}

            <Text style={[styles.fontEyebrow, { color: t.sub, marginTop: 26 }]}>WEIGHT</Text>
            <View style={styles.fontWeightRow}>
              {APP_FONT_WEIGHTS.map((weight) => {
                const selected = draftFontWeight === weight;
                return (
                  <Pressable
                    key={weight}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                    accessibilityLabel={`${weight} font weight`}
                    onPress={() => setDraftFontWeight(weight)}
                    style={[styles.fontWeightChoice, { borderColor: selected ? t.accent : t.border, backgroundColor: selected ? t.accent + "18" : t.card }]}
                  >
                    <Text style={{ color: selected ? t.accent : t.text, fontSize: 13, fontWeight: FONT_WEIGHT_STYLES[weight] }}>{weight}</Text>
                    <Text style={{ color: selected ? t.accent : t.sub, fontSize: 10, marginTop: 4 }}>
                      {weight === 400 ? "Regular" : weight === 500 ? "Medium" : weight === 600 ? "SemiBold" : "Bold"}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={[styles.fontEyebrow, { color: t.sub, marginTop: 28 }]}>LIVE PREVIEW</Text>
            <View style={[styles.fontPreviewCard, { backgroundColor: t.card, borderColor: t.border }]}>
              <Text style={{ color: t.text, fontSize: 25, lineHeight: 33, fontWeight: FONT_WEIGHT_STYLES[draftFontWeight], fontFamily: fontFamilyFor(draftFontFamily, draftFontWeight) ?? SYSTEM_FONT_PREVIEW }}>
                A quieter kind of clarity
              </Text>
              <Text style={{ color: t.sub, fontSize: 15, lineHeight: 23, marginTop: 10, fontWeight: FONT_WEIGHT_STYLES[draftFontWeight], fontFamily: fontFamilyFor(draftFontFamily, draftFontWeight) ?? SYSTEM_FONT_PREVIEW }}>
                Good ideas deserve room to breathe. Capture a thought, shape it over time, and keep every detail close.
              </Text>
              <Text style={{ color: t.accent, fontSize: 13, marginTop: 14, fontWeight: FONT_WEIGHT_STYLES[draftFontWeight], fontFamily: fontFamilyFor(draftFontFamily, draftFontWeight) ?? SYSTEM_FONT_PREVIEW }}>
                0123456789 · Aa Bb Cc
              </Text>
            </View>
            {!fontsLoaded && draftFontFamily ? (
              <View style={styles.fontLoading}>
                <ActivityIndicator size="small" color={t.accent} />
                <Text style={{ color: t.sub, fontSize: 12 }}>Loading font previews…</Text>
              </View>
            ) : null}
            <Text style={{ color: t.sub, fontSize: 12, lineHeight: 18, marginTop: 16 }}>
              Your selection is a preview until you tap Apply. Code and monospaced text keep their specialized typeface.
            </Text>
          </ScrollView>
        </View>
      </Modal>

      <Modal visible={languageModalOpen} animationType="slide" onRequestClose={() => setLanguageModalOpen(false)}>
        <View style={[styles.fontModalRoot, { backgroundColor: t.bg }]}>
          <View style={[styles.fontModalHeader, { paddingTop: headerInset, borderBottomColor: t.border }]}>
            <Pressable accessibilityRole="button" accessibilityLabel="Cancel language selection" onPress={() => setLanguageModalOpen(false)} style={[styles.hbtn, { backgroundColor: t.card, borderColor: t.border }]}>
              <Ionicons name="chevron-back" size={20} color={t.text} />
            </Pressable>
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text style={{ color: t.text, fontSize: 18, fontWeight: "700" }}>Language</Text>
              <Text style={{ color: t.sub, fontSize: 12, marginTop: 2 }}>Set your preferred language</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Apply language preference" onPress={applyLanguageSettings} style={[styles.fontApplyButton, { backgroundColor: t.accent }]}>
              <Text style={{ color: t.accentText, fontSize: 13, fontWeight: "700" }}>Apply</Text>
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 44 }}>
            <Text style={[styles.fontEyebrow, { color: t.sub }]}>PREFERRED LANGUAGE</Text>
            <Text style={{ color: t.sub, fontSize: 13, lineHeight: 19, marginBottom: 16 }}>
              Choose from 20 widely spoken languages. Your preference will be saved; translated interface text is not available yet.
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: languageDropdownOpen }}
              accessibilityLabel={`Preferred language: ${APP_LANGUAGES.find((language) => language.code === draftLanguage)?.name ?? "English"}`}
              onPress={() => setLanguageDropdownOpen((open) => !open)}
              style={[styles.fontDropdownTrigger, { backgroundColor: t.card, borderColor: t.border }]}
            >
              <View style={{ flex: 1 }}>
                <Text style={{ color: t.sub, fontSize: 11 }}>Selected language</Text>
                <Text style={{ color: t.text, fontSize: 15, fontWeight: "600", marginTop: 3 }}>
                  {APP_LANGUAGES.find((language) => language.code === draftLanguage)?.nativeName ?? "English"}
                </Text>
              </View>
              <Ionicons name={languageDropdownOpen ? "chevron-up" : "chevron-down"} size={19} color={t.sub} />
            </Pressable>
            {languageDropdownOpen && (
              <View style={[styles.fontDropdownList, { backgroundColor: t.card, borderColor: t.border }]}>
                {APP_LANGUAGES.map((language) => {
                  const selected = draftLanguage === language.code;
                  return (
                    <Pressable
                      key={language.code}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      onPress={() => { setDraftLanguage(language.code); setLanguageDropdownOpen(false); }}
                      style={[styles.fontOption, { minHeight: 54, borderBottomColor: t.border }]}
                    >
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={{ color: selected ? t.accent : t.text, fontSize: 14, fontWeight: "600" }}>{language.nativeName}</Text>
                        {language.name !== language.nativeName ? (
                          <Text style={{ color: t.sub, fontSize: 10 }}>{language.name}</Text>
                        ) : null}
                      </View>
                      {selected ? <Ionicons name="checkmark" size={18} color={t.accent} /> : null}
                    </Pressable>
                  );
                })}
              </View>
            )}
          </ScrollView>
        </View>
      </Modal>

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
  darkSection: { marginBottom: 20, borderRadius: 22, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 16, paddingTop: 16, paddingBottom: 5 },
  darkSectionTitle: { fontSize: 18, fontWeight: "500", letterSpacing: -0.25, marginBottom: 12 },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 14, paddingTop: 0, paddingBottom: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  hbtn: { width: 38, height: 38, borderRadius: 19, borderWidth: StyleSheet.hairlineWidth, alignItems: "center", justifyContent: "center" },
  headerTitle: { fontSize: 18, fontWeight: "700", marginLeft: 10, letterSpacing: -0.3 },
  hero: { borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, padding: 18, marginBottom: 26 },
  heroTop: { flexDirection: "row", alignItems: "center", gap: 14 },
  heroIcon: { width: 48, height: 48, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  heroTitle: { fontSize: 17, fontWeight: "700", letterSpacing: -0.35 },
  heroDescription: { fontSize: 12, lineHeight: 18 },
  sectionHeading: { flexDirection: "row", alignItems: "center", gap: 8, marginLeft: 3, marginBottom: 9 },
  sectionMarker: { width: 6, height: 6, borderRadius: 3 },
  section: { fontSize: 10, fontWeight: "800", letterSpacing: 1.15 },
  card: { borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 15, paddingVertical: 5, shadowColor: "#000000", shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.045, shadowRadius: 10, elevation: 1 },
  themeGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  themeCell: { width: "48%", alignItems: "flex-start" },
  themeCard: { width: "100%", height: 68, borderRadius: 12, padding: 8, justifyContent: "space-between" },
  moreBtn: { marginTop: 10, alignItems: "center" },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  chip: { borderWidth: 1, borderRadius: 13, paddingHorizontal: 12, paddingVertical: 6 },
  row: { flexDirection: "row", alignItems: "center", paddingVertical: 8, gap: 8 },
  rowLabel: { fontSize: 13, fontWeight: "600", flex: 1, letterSpacing: 0.05 },
  actionRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10, minHeight: 44 },
  fontSummary: { minHeight: 62, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12, paddingVertical: 10, flexDirection: "row", alignItems: "center", gap: 11 },
  fontSummaryIcon: { width: 38, height: 38, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  fontModalRoot: { flex: 1 },
  fontModalHeader: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  fontApplyButton: { minWidth: 68, minHeight: 38, borderRadius: 11, alignItems: "center", justifyContent: "center", paddingHorizontal: 14 },
  fontEyebrow: { fontSize: 10, fontWeight: "800", letterSpacing: 1.1, marginBottom: 9 },
  fontDropdownTrigger: { minHeight: 64, flexDirection: "row", alignItems: "center", paddingHorizontal: 14, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth },
  fontDropdownList: { marginTop: 8, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
  fontOption: { minHeight: 46, flexDirection: "row", alignItems: "center", paddingHorizontal: 14, borderBottomWidth: StyleSheet.hairlineWidth },
  fontWeightRow: { flexDirection: "row", gap: 8 },
  fontWeightChoice: { flex: 1, minHeight: 62, borderRadius: 12, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  fontPreviewCard: { borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, padding: 18, marginTop: 2 },
  fontLoading: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 12 },
  driveSyncCard: { flexDirection: "row", alignItems: "flex-start", gap: 12, borderWidth: StyleSheet.hairlineWidth, borderRadius: 15, padding: 13, marginBottom: 14 },
  driveSyncIcon: { width: 38, height: 38, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  driveSyncBadge: { overflow: "hidden", borderRadius: 7, paddingHorizontal: 7, paddingVertical: 4, fontSize: 8, fontWeight: "800", letterSpacing: 0.6 },
});
