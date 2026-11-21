import { useEffect, useState } from "react";
import { store, NoteStore } from "./store";

export function useStore(): NoteStore {
  const [, force] = useState(0);
  useEffect(() => store.subscribe(() => force((x) => x + 1)), []);
  return store;
}
