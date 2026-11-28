"use client";

import { useEffect } from "react";
import { clearSession, saveSession } from "@/lib/autosave";
import { useFormStore } from "@/store/useFormStore";

const DELAY = 800;

export function useAutosave() {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const flush = () => {
      clearTimeout(timer);
      const { document, fields } = useFormStore.getState();
      if (document && !document.encrypted) void saveSession(document, fields);
    };
    const unsubscribe = useFormStore.subscribe((state, previous) => {
      if (state.document === previous.document && state.fields === previous.fields) return;
      clearTimeout(timer);
      // A protected document must not leave an older session posing as current.
      if (state.document?.encrypted) void clearSession();
      else if (state.document) timer = setTimeout(flush, DELAY);
    });
    window.addEventListener("pagehide", flush);
    return () => {
      clearTimeout(timer);
      unsubscribe();
      window.removeEventListener("pagehide", flush);
    };
  }, []);
}
