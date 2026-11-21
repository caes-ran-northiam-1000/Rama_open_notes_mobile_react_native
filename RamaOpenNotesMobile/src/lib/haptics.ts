import * as Haptics from "expo-haptics";
import { store } from "./store";

function enabled() { return store.prefs.haptics !== false; }
export function tap() { if (enabled()) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}); }
export function success() { if (enabled()) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}); }
export function warn() { if (enabled()) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {}); }
