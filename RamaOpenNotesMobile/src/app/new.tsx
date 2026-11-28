import { useEffect, useRef, useState } from "react";
import { router, useLocalSearchParams } from "expo-router";
import { store } from "../lib/store";
import { parseNewNotePrefill } from "../lib/quickCapture";
import { useStore } from "../lib/useStore";

/** Quick-capture target for the home-screen widget and deep links (rama-notes://new). */
export default function NewNoteScreen() {
  useStore();
  const params = useLocalSearchParams();
  const [prefill] = useState(() => parseNewNotePrefill(params));
  const creating = useRef(false);
  useEffect(() => {
    if (creating.current) return;
    creating.current = true;
    let active = true;
    void store.load().then(() => {
      if (!active) return;
      const n = store.createNote({ ...prefill, folder: prefill.folder ?? store.prefs.defaultFolder });
      router.replace(`/note/${n.id}`);
    }).catch(() => { creating.current = false; });
    return () => { active = false; };
  }, [prefill]);
  return null;
}
