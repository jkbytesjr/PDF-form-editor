"use client";

import type { FormField } from "@/lib/types";
import { useFormStore } from "@/store/useFormStore";
import { FONT_STACKS } from "./ui";

/** Typing straight into a text box or table on the page (after a double click). */
export default function InlineEditor({ field, zoom }: { field: FormField; zoom: number }) {
  const style = {
    color: field.textColor,
    fontFamily: FONT_STACKS[field.fontFamily],
    fontSize: field.fontSize * zoom,
    lineHeight: 1.2,
    textAlign: field.align,
  };
  const stop = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") (e.target as HTMLElement).blur();
  };

  if (field.type === "label") {
    return (
      <textarea
        autoFocus
        aria-label="Text box content"
        className="h-full w-full resize-none bg-white/90 outline-none"
        style={{ ...style, padding: `0 ${2 * zoom}px` }}
        value={field.defaultValue}
        onKeyDown={stop}
        onChange={(e) => useFormStore.getState().setDefaultValue(field.id, e.target.value, `text:${field.id}`)}
      />
    );
  }

  const columns = field.columns ?? 1;
  const count = (field.rows ?? 1) * columns;
  return (
    <div className="grid h-full w-full bg-white" style={{ gridTemplateColumns: `repeat(${columns}, 1fr)`, gridAutoRows: "1fr" }}>
      {Array.from({ length: count }, (_, i) => (
        <input
          key={i}
          autoFocus={i === 0}
          aria-label={`Cell ${Math.floor(i / columns) + 1}, ${(i % columns) + 1}`}
          className="min-h-0 min-w-0 border border-zinc-400 px-0.5 outline-none focus:bg-indigo-50"
          style={style}
          value={field.cells?.[i] ?? ""}
          onKeyDown={stop}
          onChange={(e) => {
            const cells = Array.from({ length: count }, (_, k) => field.cells?.[k] ?? "");
            cells[i] = e.target.value;
            useFormStore.getState().updateFields([field.id], { cells }, `cell:${field.id}:${i}`);
          }}
        />
      ))}
    </div>
  );
}
