import { StyleSheet } from "react-native";
import { useFonts } from "expo-font";
import { store } from "./store";
import { useStore } from "./useStore";
import {
  Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold,
} from "@expo-google-fonts/inter";
import {
  Roboto_400Regular, Roboto_500Medium, Roboto_600SemiBold, Roboto_700Bold,
} from "@expo-google-fonts/roboto";
import {
  Merriweather_400Regular, Merriweather_500Medium, Merriweather_600SemiBold, Merriweather_700Bold,
} from "@expo-google-fonts/merriweather";
import {
  JetBrainsMono_400Regular, JetBrainsMono_500Medium, JetBrainsMono_600SemiBold, JetBrainsMono_700Bold,
} from "@expo-google-fonts/jetbrains-mono";
import {
  SpaceGrotesk_400Regular, SpaceGrotesk_500Medium, SpaceGrotesk_600SemiBold, SpaceGrotesk_700Bold,
} from "@expo-google-fonts/space-grotesk";
import {
  Caveat_400Regular, Caveat_500Medium, Caveat_600SemiBold, Caveat_700Bold,
} from "@expo-google-fonts/caveat";
import {
  Montserrat_100Thin, Montserrat_300Light, Montserrat_400Regular,
  Montserrat_500Medium, Montserrat_600SemiBold, Montserrat_700Bold,
} from "@expo-google-fonts/montserrat";
import {
  SourceSerif4_400Regular, SourceSerif4_500Medium, SourceSerif4_600SemiBold, SourceSerif4_700Bold,
} from "@expo-google-fonts/source-serif-4";
import {
  Lora_400Regular, Lora_500Medium, Lora_600SemiBold, Lora_700Bold,
} from "@expo-google-fonts/lora";
import {
  Newsreader_400Regular, Newsreader_500Medium, Newsreader_600SemiBold, Newsreader_700Bold,
} from "@expo-google-fonts/newsreader";
import {
  Figtree_400Regular, Figtree_500Medium, Figtree_600SemiBold, Figtree_700Bold,
} from "@expo-google-fonts/figtree";
import {
  Raleway_400Regular, Raleway_500Medium, Raleway_600SemiBold, Raleway_700Bold,
} from "@expo-google-fonts/raleway";

export interface AppFont { id: string; label: string }

export const APP_FONT_WEIGHTS = [400, 500, 600, 700] as const;
export type AppFontWeight = (typeof APP_FONT_WEIGHTS)[number];
export const SYSTEM_FONT_PREVIEW = "__rama-system-font-preview__";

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
  { id: "source-serif-4", label: "Source Serif 4" },
  { id: "lora", label: "Lora" },
  { id: "newsreader", label: "Newsreader" },
  { id: "figtree", label: "Figtree" },
  { id: "raleway", label: "Raleway" },
];

type FontFaces = Record<AppFontWeight, number>;
type FontAssetMap = Record<string, Record<string, number>>;

function weightedAssets(id: string, faces: FontFaces): Record<string, number> {
  return {
    [id]: faces[400],
    [`${id}-Bold`]: faces[700],
    ...Object.fromEntries(APP_FONT_WEIGHTS.map((weight) => [`${id}-${weight}`, faces[weight]])),
  };
}

const FONT_ASSETS: FontAssetMap = {
  inter: weightedAssets("inter", {
    400: Inter_400Regular, 500: Inter_500Medium, 600: Inter_600SemiBold, 700: Inter_700Bold,
  }),
  roboto: weightedAssets("roboto", {
    400: Roboto_400Regular, 500: Roboto_500Medium, 600: Roboto_600SemiBold, 700: Roboto_700Bold,
  }),
  merriweather: weightedAssets("merriweather", {
    400: Merriweather_400Regular, 500: Merriweather_500Medium, 600: Merriweather_600SemiBold, 700: Merriweather_700Bold,
  }),
  jetbrains: weightedAssets("jetbrains", {
    400: JetBrainsMono_400Regular, 500: JetBrainsMono_500Medium, 600: JetBrainsMono_600SemiBold, 700: JetBrainsMono_700Bold,
  }),
  space: weightedAssets("space", {
    400: SpaceGrotesk_400Regular, 500: SpaceGrotesk_500Medium, 600: SpaceGrotesk_600SemiBold, 700: SpaceGrotesk_700Bold,
  }),
  caveat: weightedAssets("caveat", {
    400: Caveat_400Regular, 500: Caveat_500Medium, 600: Caveat_600SemiBold, 700: Caveat_700Bold,
  }),
  montserrat: weightedAssets("montserrat", {
    400: Montserrat_400Regular, 500: Montserrat_500Medium, 600: Montserrat_600SemiBold, 700: Montserrat_700Bold,
  }),
  "montserrat-thin": weightedAssets("montserrat-thin", {
    400: Montserrat_100Thin, 500: Montserrat_100Thin, 600: Montserrat_300Light, 700: Montserrat_300Light,
  }),
  "montserrat-light": weightedAssets("montserrat-light", {
    400: Montserrat_300Light, 500: Montserrat_300Light, 600: Montserrat_400Regular, 700: Montserrat_400Regular,
  }),
  "source-serif-4": weightedAssets("source-serif-4", {
    400: SourceSerif4_400Regular, 500: SourceSerif4_500Medium, 600: SourceSerif4_600SemiBold, 700: SourceSerif4_700Bold,
  }),
  lora: weightedAssets("lora", {
    400: Lora_400Regular, 500: Lora_500Medium, 600: Lora_600SemiBold, 700: Lora_700Bold,
  }),
  newsreader: weightedAssets("newsreader", {
    400: Newsreader_400Regular, 500: Newsreader_500Medium, 600: Newsreader_600SemiBold, 700: Newsreader_700Bold,
  }),
  figtree: weightedAssets("figtree", {
    400: Figtree_400Regular, 500: Figtree_500Medium, 600: Figtree_600SemiBold, 700: Figtree_700Bold,
  }),
  raleway: weightedAssets("raleway", {
    400: Raleway_400Regular, 500: Raleway_500Medium, 600: Raleway_600SemiBold, 700: Raleway_700Bold,
  }),
};

const ALL_FONT_ASSETS = Object.values(FONT_ASSETS).reduce((acc, faces) => ({ ...acc, ...faces }), {});
const FONT_ALIASES = new Set(Object.values(FONT_ASSETS).flatMap((faces) => Object.keys(faces)));

export function normalizeFontWeight(value: unknown): AppFontWeight {
  if (value === "bold") return 700;
  const numeric = typeof value === "number" ? value : Number.parseInt(String(value), 10);
  if (!Number.isFinite(numeric)) return 400;
  return APP_FONT_WEIGHTS.reduce((best, weight) =>
    Math.abs(weight - numeric) < Math.abs(best - numeric) ? weight : best, 400);
}

export function fontFamilyFor(id: string, weight: unknown): string | undefined {
  if (!id) return undefined;
  const family = FONT_ASSETS[id];
  if (!family) return undefined;
  const alias = `${id}-${normalizeFontWeight(weight)}`;
  return family[alias] !== undefined ? alias : id;
}

/** Loads the app default plus all weights for the selected family. */
export function useAppFonts() {
  const sel = useStore((s) => s.prefs.fontFamily);
  const extra = sel ? FONT_ASSETS[sel] ?? {} : {};
  return useFonts({
    RamaDefault: Inter_400Regular,
    "RamaDefault-Bold": Inter_700Bold,
    ...extra,
  });
}

/** Loads all bundled faces for the Settings picker previews. */
export function useAllFonts() {
  return useFonts({ ...ALL_FONT_ASSETS });
}

function styledWeight(value: unknown, preferred: AppFontWeight): AppFontWeight {
  const explicit = value === "bold" ? 700 : normalizeFontWeight(value);
  return normalizeFontWeight(Math.max(preferred, explicit));
}

let patched = false;
/** Applies the selected family and minimum weight across app text, except code faces. */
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
          const preferredWeight = normalizeFontWeight(store.prefs.fontWeight);
          const weight = styledWeight(flat.fontWeight, preferredWeight);
          if (flat.fontFamily === SYSTEM_FONT_PREVIEW) {
            return Orig({
              ...props,
              style: [props.style, { fontFamily: undefined, fontWeight: String(normalizeFontWeight(flat.fontWeight)) }],
            });
          }
          if (flat.fontFamily && (FONT_ALIASES.has(flat.fontFamily) || flat.fontFamily === "Menlo" || flat.fontFamily === "monospace")) {
            return Orig(props);
          }
          const family = fontFamilyFor(store.prefs.fontFamily, weight);
          return Orig({
            ...props,
            style: [props.style, { fontFamily: family, fontWeight: String(weight) }],
          });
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
