import type { FormField, Rect } from "./types";

export type Arrangement =
  | "left" | "center" | "right" | "top" | "middle" | "bottom" | "distributeX" | "distributeY";

/** New rectangles for the selection, computed separately for each page. */
export function arrange(selection: FormField[], how: Arrangement): Map<string, Rect> {
  const result = new Map<string, Rect>();
  const horizontal = how === "left" || how === "center" || how === "right" || how === "distributeX";
  const pos = horizontal ? "x" : "y";
  const size = horizontal ? "width" : "height";

  for (const page of new Set(selection.map((f) => f.page))) {
    const group = selection.filter((f) => f.page === page);
    if (group.length < 2) continue;
    const min = Math.min(...group.map((f) => f[pos]));
    const max = Math.max(...group.map((f) => f[pos] + f[size]));
    const place = (f: FormField, value: number) =>
      result.set(f.id, { x: f.x, y: f.y, width: f.width, height: f.height, [pos]: value });

    if (how === "distributeX" || how === "distributeY") {
      // Equal gaps between neighbours, keeping the outermost two where they are.
      const sorted = [...group].sort((a, b) => a[pos] - b[pos]);
      const gap = (max - min - sorted.reduce((sum, f) => sum + f[size], 0)) / (sorted.length - 1);
      let next = min;
      for (const f of sorted) {
        place(f, next);
        next += f[size] + gap;
      }
    } else {
      for (const f of group) {
        if (how === "left" || how === "top") place(f, min);
        else if (how === "right" || how === "bottom") place(f, max - f[size]);
        else place(f, (min + max - f[size]) / 2);
      }
    }
  }
  return result;
}
