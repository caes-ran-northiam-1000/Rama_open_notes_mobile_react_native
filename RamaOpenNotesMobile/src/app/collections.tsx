import React, { useState } from "react";
import { View, Text, Pressable, TextInput, Alert } from "react-native";
import { PillScrollView as ScrollView } from "../components/PillScroll";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useStore } from "../lib/useStore";
import { useTheme, useHeaderInset } from "../lib/hooks";
import { createSmartCollection, type CollectionRule, type CollectionRuleOperator, type CollectionRuleType } from "../lib/smartCollections";

const TYPES: { value: CollectionRuleType; label: string }[] = [
  { value: "tag", label: "Tag" }, { value: "folder", label: "Folder" }, { value: "wordCount", label: "Word count" }, { value: "date", label: "Updated date" },
  { value: "hasImages", label: "Has image" }, { value: "hasFiles", label: "Has file" }, { value: "pinned", label: "Pinned" },
  { value: "locked", label: "Locked" }, { value: "color", label: "Colour" },
];
const boolRule = (type: CollectionRuleType) => ["hasImages", "hasFiles", "pinned", "locked"].includes(type);
const ops = (type: CollectionRuleType): CollectionRuleOperator[] =>
  type === "tag" || type === "folder" ? ["equals", "notEquals", "contains", "notContains"]
  : type === "wordCount" ? ["equals", "notEquals", "greaterThan", "lessThan"]
  : type === "date" ? ["after", "before"] : ["equals", "notEquals"];
const ruleLabel = (rule: CollectionRule) => rule.type + " " + rule.operator + " " + String(rule.value);

export default function CollectionsScreen() {
  const store = useStore(), t = useTheme(), inset = useHeaderInset();
  const [name, setName] = useState("");
  const [type, setType] = useState<CollectionRuleType>("tag");
  const [operator, setOperator] = useState<CollectionRuleOperator>("contains");
  const [value, setValue] = useState("work");
  const [booleanValue, setBooleanValue] = useState(true);
  const [rules, setRules] = useState<CollectionRule[]>([]);

  const addRule = () => {
    const parsed: string | number | boolean = boolRule(type) ? booleanValue : type === "wordCount" ? Number(value) : value.trim();
    if (!boolRule(type) && (!value.trim() || type === "wordCount" && (!Number.isFinite(parsed) || Number(parsed) < 0))) {
      Alert.alert("Invalid rule", "Enter a valid rule value."); return;
    }
    if (rules.length >= 8) { Alert.alert("Rule limit", "Use up to eight rules per collection."); return; }
    setRules((current) => [...current, { type, operator, value: parsed }]);
    setValue("");
  };
  const create = () => {
    try {
      const collection = createSmartCollection(name, "albums-outline", rules);
      store.setPrefs({ smartCollections: [...store.prefs.smartCollections, collection] });
      setName(""); setRules([]);
      Alert.alert("Collection saved", collection.name + " now appears in Smart Views.");
    } catch { Alert.alert("Cannot create collection", "Add a name and at least one valid rule."); }
  };
  const remove = (id: string) => Alert.alert("Delete collection?", "Notes are not changed or deleted.", [
    { text: "Cancel", style: "cancel" },
    { text: "Delete", style: "destructive", onPress: () => store.setPrefs({ smartCollections: store.prefs.smartCollections.filter((item) => item.id !== id) }) },
  ]);

  return (
    <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: inset }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingBottom: 12 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={() => router.back()} style={{ width: 38, height: 38, justifyContent: "center" }}><Ionicons name="chevron-back" size={22} color={t.text} /></Pressable>
        <View style={{ flex: 1, marginLeft: 8 }}>
          <Text accessibilityRole="header" style={{ color: t.text, fontSize: 19, fontWeight: "700" }}>Smart Collections</Text>
          <Text style={{ color: t.sub, fontSize: 12 }}>Reusable views built from note rules.</Text>
        </View>
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}>
        <View style={{ backgroundColor: t.card, borderColor: t.border, borderWidth: 1, borderRadius: 14, padding: 14, gap: 12 }}>
          <Text style={{ color: t.text, fontWeight: "700", fontSize: 16 }}>Create a collection</Text>
          <TextInput value={name} onChangeText={setName} placeholder="Collection name" placeholderTextColor={t.sub} accessibilityLabel="Collection name" style={{ minHeight: 44, borderWidth: 1, borderColor: t.border, borderRadius: 9, paddingHorizontal: 12, color: t.text }} />
          <Text style={{ color: t.sub, fontSize: 12 }}>Rule type</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 7 }}>
            {TYPES.map((item) => <Pressable key={item.value} accessibilityRole="button" accessibilityState={{ selected: type === item.value }} onPress={() => { setType(item.value); setOperator(ops(item.value)[0]); setValue(item.value === "wordCount" ? "100" : item.value === "date" ? "__last_7_days__" : ""); }} style={{ minHeight: 36, paddingHorizontal: 11, borderRadius: 18, borderWidth: 1, borderColor: type === item.value ? t.accent : t.border, justifyContent: "center" }}><Text style={{ color: type === item.value ? t.accent : t.text, fontSize: 12 }}>{item.label}</Text></Pressable>)}
          </View>
          <Text style={{ color: t.sub, fontSize: 12 }}>Operator</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 7 }}>
            {ops(type).map((item) => <Pressable key={item} accessibilityRole="button" accessibilityState={{ selected: operator === item }} onPress={() => setOperator(item)} style={{ minHeight: 34, paddingHorizontal: 10, borderRadius: 17, borderWidth: 1, borderColor: operator === item ? t.accent : t.border, justifyContent: "center" }}><Text style={{ color: operator === item ? t.accent : t.text, fontSize: 11 }}>{item}</Text></Pressable>)}
          </View>
          {boolRule(type) ? (
            <Pressable accessibilityRole="switch" accessibilityLabel="Rule value" accessibilityState={{ checked: booleanValue }} onPress={() => setBooleanValue((v) => !v)} style={{ minHeight: 42, justifyContent: "center" }}><Text style={{ color: booleanValue ? t.accent : t.sub, fontWeight: "600" }}>{booleanValue ? "True" : "False"}</Text></Pressable>
          ) : type === "date" ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 7 }}>
              {[
                { value: "__last_7_days__", operator: "after" as const, label: "Updated in last 7 days" },
                { value: "__older_than_30_days__", operator: "before" as const, label: "Not updated in 30 days" },
              ].map((preset) => (
                <Pressable key={preset.value} accessibilityRole="button" accessibilityState={{ selected: value === preset.value }} onPress={() => { setValue(preset.value); setOperator(preset.operator); }} style={{ minHeight: 36, paddingHorizontal: 10, borderRadius: 9, borderWidth: 1, borderColor: value === preset.value ? t.accent : t.border, justifyContent: "center" }}>
                  <Text style={{ color: value === preset.value ? t.accent : t.text, fontSize: 12 }}>{preset.label}</Text>
                </Pressable>
              ))}
            </View>
          ) : (
            <TextInput value={value} onChangeText={setValue} placeholder={type === "wordCount" ? "e.g. 100" : "Rule value"} placeholderTextColor={t.sub} accessibilityLabel="Rule value" keyboardType={type === "wordCount" ? "number-pad" : "default"} style={{ minHeight: 42, borderWidth: 1, borderColor: t.border, borderRadius: 9, paddingHorizontal: 12, color: t.text }} />
          )}
          <Pressable accessibilityRole="button" onPress={addRule} style={{ minHeight: 40, borderWidth: 1, borderColor: t.accent, borderRadius: 9, alignItems: "center", justifyContent: "center" }}><Text style={{ color: t.accent, fontWeight: "600" }}>Add rule</Text></Pressable>
          {rules.map((rule, index) => <View key={index} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><Text style={{ color: t.text, flex: 1, fontSize: 12 }}>AND · {ruleLabel(rule)}</Text><Pressable accessibilityRole="button" accessibilityLabel="Remove rule" onPress={() => setRules((current) => current.filter((_, i) => i !== index))}><Ionicons name="close-circle-outline" size={18} color={t.sub} /></Pressable></View>)}
          <Pressable disabled={!name.trim() || !rules.length} accessibilityRole="button" accessibilityState={{ disabled: !name.trim() || !rules.length }} onPress={create} style={{ minHeight: 44, borderRadius: 10, backgroundColor: t.accent, opacity: !name.trim() || !rules.length ? 0.45 : 1, justifyContent: "center", alignItems: "center" }}><Text style={{ color: t.accentText, fontWeight: "700" }}>Save collection</Text></Pressable>
        </View>
        <Text style={{ color: t.sub, fontSize: 12, fontWeight: "700", letterSpacing: 1 }}>YOUR COLLECTIONS</Text>
        {!store.prefs.smartCollections.length && <Text style={{ color: t.sub, fontSize: 13 }}>No custom collections yet.</Text>}
        {store.prefs.smartCollections.map((collection) => (
          <View key={collection.id} style={{ backgroundColor: t.card, borderColor: t.border, borderWidth: 1, borderRadius: 12, padding: 13, gap: 8 }}>
            <Text style={{ color: t.text, fontSize: 15, fontWeight: "700" }}>{collection.name}</Text>
            {collection.rules.map((rule, i) => <Text key={i} style={{ color: t.sub, fontSize: 12 }}>{i + 1}. {ruleLabel(rule)}</Text>)}
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Pressable accessibilityRole="button" onPress={() => router.replace({ pathname: "/", params: { collection: collection.id } } as any)} style={{ minHeight: 38, paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: t.accent, justifyContent: "center" }}><Text style={{ color: t.accent, fontWeight: "600" }}>Open</Text></Pressable>
              <Pressable accessibilityRole="button" onPress={() => remove(collection.id)} style={{ minHeight: 38, paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: t.border, justifyContent: "center" }}><Text style={{ color: t.danger, fontWeight: "600" }}>Delete</Text></Pressable>
            </View>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}
