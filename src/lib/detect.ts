// Suggests fields for "flat" forms from what is drawn on the page: answer lines,
// boxes, underscore blanks and tick-box glyphs. A heuristic, not a promise.
import type { Rect } from "./types";

export interface TextItem extends Rect {
  text: string;
}

export interface PageDrawing {
  size: { width: number; height: number };
  /** Rectangles and horizontal lines, in page space (top-left origin). */
  shapes: Rect[];
  texts: TextItem[];
}

export type SuggestedType = "text" | "textarea" | "checkbox" | "date" | "signature";

export interface Suggestion extends Rect {
  type: SuggestedType;
  label: string;
}

const LINE_HEIGHT = 16;
const MAX_SUGGESTIONS = 400;

const overlap = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));

/** How much of `box` has writing on it, ignoring underscore blanks. */
function covered(box: Rect, texts: TextItem[]): number {
  const writing = texts.filter((t) => !/^[_\s.…]*$/.test(t.text));
  return writing.reduce((sum, t) => sum + overlap(box, t), 0) / (box.width * box.height);
}

/** The caption: to the left on the same line, else just above; right of tick boxes. */
function labelFor(box: Rect, texts: TextItem[], tick: boolean): string {
  const middle = box.y + box.height / 2;
  // Beside a tall box the caption may sit anywhere along its side.
  const reach = Math.max(10, box.height / 2);
  const level = texts.filter((t) => Math.abs(t.y + t.height / 2 - middle) < Math.max(reach, t.height));
  const right = level
    .filter((t) => t.x >= box.x + box.width - 2 && t.x - (box.x + box.width) < 40)
    .sort((a, b) => a.x - b.x)[0];
  if (tick && right) return right.text;
  const left = level
    .filter((t) => t.x + t.width <= box.x + 4 && box.x - (t.x + t.width) < 220)
    .sort((a, b) => b.x + b.width - (a.x + a.width))[0];
  if (left) return left.text;
  const above = texts
    .filter((t) => t.y + t.height <= box.y + 3 && box.y - (t.y + t.height) < 18 && t.x < box.x + box.width && t.x + t.width > box.x)
    .sort((a, b) => b.y - a.y)[0];
  return above?.text ?? right?.text ?? "";
}

function typeFor(label: string, fallback: SuggestedType): SuggestedType {
  if (fallback === "checkbox") return fallback;
  if (/\b(date|dob|birth)\b/i.test(label)) return "date";
  if (/\b(signature|sign here|signed( by)?)\b/i.test(label)) return "signature";
  return fallback;
}

/** Parts of a text item, assuming roughly even character widths. */
function slice(item: TextItem, start: number, length: number): Rect {
  const unit = item.width / item.text.length;
  return { x: item.x + start * unit, y: item.y, width: length * unit, height: item.height };
}

export function detectFields({ size, shapes, texts }: PageDrawing, taken: Rect[] = []): Suggestion[] {
  const found: Suggestion[] = [];
  const add = (box: Rect, type: SuggestedType, label?: string) => {
    if (found.length >= MAX_SUGGESTIONS) return;
    const x = Math.max(0, box.x);
    const y = Math.max(0, box.y);
    const rect = {
      x,
      y,
      width: Math.min(box.width, size.width - x),
      height: Math.min(box.height, size.height - y),
    };
    if (rect.width < 5 || rect.height < 5) return;
    const clash = [...taken, ...found].some((o) => overlap(rect, o) > 0.3 * Math.min(rect.width * rect.height, o.width * o.height));
    if (clash) return;
    const caption = (label ?? labelFor(rect, texts, type === "checkbox")).replace(/[_:.…\s]+$/g, "").trim();
    found.push({ ...rect, type: typeFor(caption, type), label: caption });
  };

  // Typed blanks and tick glyphs come first: they are the clearest signals.
  for (const item of texts) {
    for (const match of item.text.matchAll(/_{4,}|\[ {0,3}\]|[☐□❏❑▢]/g)) {
      const part = slice(item, match.index, match[0].length);
      const before = item.text.slice(0, match.index).replace(/.*(_{4,}|[☐□❏❑▢]|\[ {0,3}\])/, "").trim();
      if (match[0].startsWith("_")) {
        add({ x: part.x, y: item.y + item.height - LINE_HEIGHT + 2, width: part.width, height: LINE_HEIGHT }, "text", before || undefined);
      } else {
        const side = Math.min(14, Math.max(8, item.height));
        const after = item.text.slice(match.index + match[0].length).split(/[☐□❏❑▢]|\[ {0,3}\]/)[0].trim();
        add({ x: part.x, y: item.y + (item.height - side) / 2, width: side, height: side }, "checkbox", after || undefined);
      }
    }
  }

  // Smallest first, so a box inside a frame wins over the frame.
  for (const shape of [...shapes].sort((a, b) => a.width * a.height - b.width * b.height)) {
    const { width, height } = shape;
    if (width >= 6 && width <= 22 && height >= 6 && height <= 22 && Math.abs(width - height) <= 2) {
      if (covered(shape, texts) < 0.2) add(shape, "checkbox");
    } else if (height <= 2 && width >= 40) {
      // Start below any caption that hangs into the space above the line.
      const captionEnd = texts
        .filter((t) => t.x < shape.x + width && t.x + t.width > shape.x)
        .map((t) => t.y + t.height)
        .filter((bottom) => bottom > shape.y - LINE_HEIGHT && bottom < shape.y - 8);
      const top = Math.max(shape.y - LINE_HEIGHT, ...captionEnd);
      const box = { x: shape.x, y: top, width, height: shape.y - top };
      // A full-width rule is a separator; a line with words on it is an underline.
      if (width < size.width * 0.9 && covered(box, texts) < 0.1) add(box, "text");
    } else if (width >= 40 && height >= 12 && height <= 200 && width < size.width * 0.95) {
      const inner = { x: shape.x + 1, y: shape.y + 1, width: width - 2, height: height - 2 };
      if (covered(inner, texts) < 0.03) {
        if (height <= 40) add(inner, "text");
        else if (width >= 100) add(inner, "textarea");
      }
    }
  }
  return found.sort((a, b) => a.y - b.y || a.x - b.x);
}

/** A field name made from a caption, e.g. "Date of birth" → "date_of_birth". */
export function nameFrom(label: string, fallback: string): string {
  const slug = label
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 32)
    .replace(/_+$/, "");
  return slug || fallback;
}
