"use client";

import { useEffect } from "react";
import { clampRect } from "@/lib/coords";
import { useFormStore } from "@/store/useFormStore";

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

export function useShortcuts() {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      // Leave typing (and its native undo) alone.
      const typing = target.closest(
        "input:not([type=checkbox], [type=range], [type=color]), textarea, select, dialog, [contenteditable]",
      );
      if (typing) return;
      const state = useFormStore.getState();
      if (!state.document) return;
      const command = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();

      if (command && (key === "z" || key === "y")) {
        event.preventDefault();
        if (key === "y" || event.shiftKey) state.redo();
        else state.undo();
        return;
      }
      // Arrows still belong to a focused slider, checkbox or colour input.
      if (state.mode !== "design" || target.closest("input")) return;

      if (command && key === "k") {
        event.preventDefault();
        state.setRibbon("insert");
        state.setActiveTool({ id: "link", type: "link", label: "Hyperlink" });
      } else if (key === "escape") {
        state.setActiveTool(null);
      } else if ((key === "delete" || key === "backspace") && state.selectedIds.length) {
        event.preventDefault();
        state.deleteSelected();
      } else if (command && key === "d") {
        event.preventDefault();
        state.duplicateSelected();
      } else if (command && key === "c") {
        state.copySelected();
      } else if (command && key === "v") {
        event.preventDefault();
        state.paste(state.currentPage);
      } else if (command && key === "a") {
        event.preventDefault();
        state.select(state.fields.filter((f) => f.page === state.currentPage).map((f) => f.id));
      } else if (ARROWS[event.key] && state.selectedIds.length) {
        event.preventDefault();
        const step = event.shiftKey ? 10 : 1;
        const [dx, dy] = ARROWS[event.key];
        const pages = state.document.pages;
        const moved = state.fields
          .filter((f) => state.selectedIds.includes(f.id))
          .map((f) => {
            const rect = { x: f.x + dx * step, y: f.y + dy * step, width: f.width, height: f.height };
            return [f.id, clampRect(rect, pages[f.page])] as const;
          });
        state.setRects(new Map(moved), `nudge:${state.selectedIds.join()}`);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
