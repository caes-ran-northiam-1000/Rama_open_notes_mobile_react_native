import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { store, type NoteStore } from "./store.ts";

export function useStore(): NoteStore;
export function useStore<T>(selector: (store: NoteStore) => T, isEqual?: (a: T, b: T) => boolean): T;
export function useStore<T>(selector?: (store: NoteStore) => T, isEqual: (a: T | NoteStore, b: T | NoteStore) => boolean = Object.is): NoteStore | T {
  const [, force] = useState(0);
  const selectorRef = useRef(selector);
  const equalRef = useRef(isEqual);
  const valueRef = useRef<NoteStore | T>(selector ? selector(store) : store);
  const current = selector ? selector(store) : store;

  useLayoutEffect(() => {
    selectorRef.current = selector;
    equalRef.current = isEqual;
    if (!equalRef.current(valueRef.current, current)) {
      valueRef.current = current;
      force((value) => value + 1);
    }
  }, [selector, isEqual, current]);

  useEffect(() => store.subscribe(() => {
    const next = selectorRef.current ? selectorRef.current(store) : store;
    if (equalRef.current(valueRef.current, next)) return;
    valueRef.current = next;
    force((value) => value + 1);
  }), []);
  return current;
}
