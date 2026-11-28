import { StyleSheet } from "react-native";
import { useFonts } from "expo-font";
import { store } from "./store";
import { useStore } from "./useStore";
import { Inter_400Regular, Inter_700Bold } from "@expo-google-fonts/inter";
import { Roboto_400Regular, Roboto_700Bold } from "@expo-google-fonts/roboto";
import { Merriweather_400Regular, Merriweather_700Bold } from "@expo-google-fonts/merriweather";
import { JetBrainsMono_400Regular, JetBrainsMono_700Bold } from "@expo-google-fonts/jetbrains-mono";
import { SpaceGrotesk_400Regular, SpaceGrotesk_700Bold } from "@expo-google-fonts/space-grotesk";
import { Caveat_400Regular, Caveat_700Bold } from "@expo-google-fonts/caveat";
import { Montserrat_100Thin, Montserrat_300Light, Montserrat_400Regular, Montserrat_700Bold } from "@expo-google-fonts/montserrat";

export interface AppFont { id: string; label: string }

export const APP_FONTS: AppFont[] = [
  { id: "inter", label: "Inter" },
  { id: "roboto", label: "Roboto" },
  { id: "merriweather", label: "Merriweather" },
  { id: "jetbrains", label: "JetBrains Mono" },
  { id: "space", label: "Space Grotesk" },
  { id: "caveat", label: "Caveat" },
  { id: "montserrat", label: "Montserrat" },
  { id: "montserrat-thin", label: "Montserrat Thin" },
  { id: "montserrat-light", label: "Montserrat Light" },
];

const FONT_ASSETS = {
  inter: { "inter": Inter_400Regular, "inter-Bold": Inter_700Bold },
  roboto: { "roboto": Roboto_400Regular, "roboto-Bold": Roboto_700Bold },
  merriweather: { "merriweather": Merriweather_400Regular, "merriweather-Bold": Merriweather_700Bold },
  jetbrains: { "jetbrains": JetBrainsMono_400Regular, "jetbrains-Bold": JetBrainsMono_700Bold },
  space: { "space": SpaceGrotesk_400Regular, "space-Bold": SpaceGrotesk_700Bold },
  caveat: { "caveat": Caveat_400Regular, "caveat-Bold": Caveat_700Bold },
  montserrat: { "montserrat": Montserrat_400Regular, "montserrat-Bold": Montserrat_700Bold },
  "montserrat-thin": { "montserrat-thin": Montserrat_100Thin, "montserrat-thin-Bold": Montserrat_300Light },
  "montserrat-light": { "montserrat-light": Montserrat_300Light, "montserrat-light-Bold": Montserrat_400Regular },
};

const ALL_FONT_ASSETS = Object.values(FONT_ASSETS).reduce((acc, f) => ({ ...acc, ...f }), {});

/** Loads only the fonts the app actually renders: Inter default + the
    user-selected family. ~18 font faces are no longer fetched eagerly. */
export function useAppFonts() {
  const sel = useStore((s) => s.prefs.fontFamily);
  const extra = sel ? (FONT_ASSETS as Record<string, Record<string, number>>)[sel] ?? {} : {};
  return useFonts({
    RamaDefault: Inter_400Regular,
    "RamaDefault-Bold": Inter_700Bold,
    ...extra,
  });
}

/** Loads every bundled face — used by the font picker in Settings so all
    previews render correctly. */
export function useAllFonts() {
  return useFonts({ ...ALL_FONT_ASSETS });
}

function currentFontFamily(bold: boolean): string | null {
  const id = store.prefs.fontFamily;
  return id ? `${id}${bold ? "-Bold" : ""}` : null;
}

let patched = false;
/** Inject the selected font family into every Text/TextInput that doesn't set its own. */
export function applyFontPatch() {
  if (patched) return;
  patched = true;
  try {
     
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- Mutate React Native's live export object for the global font patch.
    const RN = require("react-native");
    for (const key of ["Text", "TextInput"] as const) {
      const Orig = RN[key];
      if (!Orig) continue;
      const Wrapped = (props: any) => {
        try {
          const flat = StyleSheet.flatten(props?.style) || {};
          if (flat.fontFamily) return Orig(props);
          const w = flat.fontWeight;
          const bold = w === "bold" || w === "700" || w === "600" || (typeof w === "number" && w >= 600);
          const ff = currentFontFamily(bold);
          if (!ff) return Orig(props);
          return Orig({ ...props, style: [props.style, { fontFamily: ff }] });
        } catch {
          return Orig(props);
        }
      };
      Wrapped.displayName = `Fonted${key}`;
      Object.assign(Wrapped, Orig);
      try {
        Object.defineProperty(RN, key, { value: Wrapped, configurable: true, writable: true });
      } catch {
        RN[key] = Wrapped;
      }
    }
  } catch {
    // font patch unavailable — app still works with system font
  }
}

applyFontPatch();
