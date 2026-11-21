import { useEffect } from "react";
import { router } from "expo-router";
import { store } from "../lib/store";
import { useStore } from "../lib/useStore";

/** Quick-capture target for the home-screen widget (rama-notes://new). */
export default function NewNoteScreen() {
  useStore(); // keep store subscription alive while redirecting
  useEffect(() => {
    const n = store.createNote({ folder: store.prefs.defaultFolder });
    router.replace(`/note/${n.id}`);
  }, []);
  return null;
}
