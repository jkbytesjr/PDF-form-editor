// Painting fields directly into page content (flattened export and static text).
import {
  PDFDocument,
  PDFPage,
  clip,
  concatTransformationMatrix,
  endPath,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  rgb,
} from "@cantoo/pdf-lib";
import { displaySize, viewToPdfMatrix } from "./coords";
import { effectiveValue, selectedOptions } from "./fields";
import type { Fonts, Run } from "./fonts";
import type { FormField, PageGeometry, Rect } from "./types";

const PADDING = 2;
const LINE_HEIGHT = 1.2;

export function hexComponents(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
export const color = (hex: string) => rgb(...hexComponents(hex));

/** Runs `draw` with a coordinate system matching the on-screen page, y pointing up. */
function inViewSpace(page: PDFPage, geometry: PageGeometry, field: FormField, draw: (box: Rect) => void) {
  const box = {
    x: field.x,
    y: displaySize(geometry).height - field.y - field.height,
    width: field.width,
    height: field.height,
  };
  page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...viewToPdfMatrix(geometry)));
  draw(box);
  page.pushOperators(popGraphicsState());
}

function drawFrame(page: PDFPage, field: FormField, box: Rect, round: boolean) {
  const fill = field.backgroundColor ? color(field.backgroundColor) : undefined;
  const stroke = field.borderColor ? color(field.borderColor) : undefined;
  if (!fill && !stroke) return;
  const style = { color: fill, borderColor: stroke, borderWidth: stroke ? 1 : 0 };
  const inset = stroke ? 0.5 : 0;
  if (round) {
    page.drawEllipse({
      x: box.x + box.width / 2,
      y: box.y + box.height / 2,
      xScale: box.width / 2 - inset,
      yScale: box.height / 2 - inset,
      ...style,
    });
  } else {
    page.drawRectangle({
      x: box.x + inset,
      y: box.y + inset,
      width: box.width - inset * 2,
      height: box.height - inset * 2,
      ...style,
    });
  }
}

const runsWidth = (runs: Run[], size: number) =>
  runs.reduce((sum, run) => sum + run.font.widthOfTextAtSize(run.text, size), 0);

/** Greedy wrapping on spaces, breaking inside words only when unavoidable (as for CJK). */
async function wrap(text: string, size: number, maxWidth: number, measure: (s: string) => Promise<number>) {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(/(\s+)/)) {
      if ((await measure(line + word)) <= maxWidth) {
        line += word;
        continue;
      }
      if (line.trim()) lines.push(line.trimEnd());
      line = word.trimStart();
      while ([...line].length > 1 && (await measure(line)) > maxWidth) {
        const chars = [...line];
        let cut = chars.length - 1;
        while (cut > 1 && (await measure(chars.slice(0, cut).join(""))) > maxWidth) cut--;
        lines.push(chars.slice(0, cut).join(""));
        line = chars.slice(cut).join("");
      }
    }
    lines.push(line.trimEnd());
  }
  return lines;
}

interface Placed {
  runs: Run[];
  /** Offsets from the box's left and bottom edges. */
  x: number;
  y: number;
}

export async function layoutText(fonts: Fonts, field: FormField, value: string): Promise<Placed[]> {
  const size = field.fontSize;
  const runsFor = (text: string) => fonts.runs(text, field.fontFamily, field.name);
  const text = value.replace(/\r\n?/g, "\n").replace(/\t/g, "    ");
  const maxWidth = Math.max(1, field.width - PADDING * 2);
  const centred = field.height / 2 - size * 0.34;
  const aligned = (runs: Run[]) => {
    const free = maxWidth - runsWidth(runs, size);
    const shift = field.align === "center" ? free / 2 : field.align === "right" ? free : 0;
    return PADDING + Math.max(0, shift);
  };

  if (field.comb && field.maxLength) {
    const cell = field.width / field.maxLength;
    const chars = [...text.replace(/\n/g, " ")].slice(0, field.maxLength);
    return Promise.all(
      chars.map(async (ch, i) => {
        const runs = await runsFor(ch);
        return { runs, x: i * cell + (cell - runsWidth(runs, size)) / 2, y: centred };
      }),
    );
  }

  const multiline = field.type === "textarea" || field.type === "label";
  const lines = multiline
    ? await wrap(text, size, maxWidth, async (s) => runsWidth(await runsFor(s), size))
    : [text.replace(/\n/g, " ")];
  // Baseline of the first line: top aligned for paragraphs, centred otherwise.
  const top = multiline ? field.height - PADDING - size * 0.85 : centred;
  return Promise.all(
    lines.map(async (line, i) => {
      const runs = await runsFor(line);
      return { runs, x: aligned(runs), y: top - i * size * LINE_HEIGHT };
    }),
  );
}

function containRect(box: Rect, width: number, height: number): Rect {
  const scale = Math.min(box.width / width, box.height / height);
  const w = width * scale;
  const h = height * scale;
  return { x: box.x + (box.width - w) / 2, y: box.y + (box.height - h) / 2, width: w, height: h };
}

export async function drawFlat(
  doc: PDFDocument,
  fonts: Fonts,
  page: PDFPage,
  geometry: PageGeometry,
  field: FormField,
) {
  const value = effectiveValue(field);
  const frame = () => inViewSpace(page, geometry, field, (box) => drawFrame(page, field, box, field.type === "radio"));
  const clipped = (box: Rect, draw: () => void) => {
    page.pushOperators(pushGraphicsState(), rectangle(box.x, box.y, box.width, box.height), clip(), endPath());
    draw();
    page.pushOperators(popGraphicsState());
  };
  const write = (box: Rect, placed: Placed[]) =>
    clipped(box, () => {
      for (const line of placed) {
        let x = box.x + line.x;
        for (const run of line.runs) {
          const options = { x, y: box.y + line.y, size: field.fontSize, font: run.font, color: color(field.textColor) };
          page.drawText(run.text, options);
          x += run.font.widthOfTextAtSize(run.text, field.fontSize);
        }
      }
    });

  switch (field.type) {
    case "checkbox":
      frame();
      if (value === "on") {
        inViewSpace(page, geometry, field, ({ x, y, width: w, height: h }) => {
          const line = { thickness: Math.max(1, Math.min(w, h) * 0.12), color: color(field.textColor) };
          const mid = { x: x + w * 0.42, y: y + h * 0.25 };
          page.drawLine({ start: { x: x + w * 0.2, y: y + h * 0.52 }, end: mid, ...line });
          page.drawLine({ start: mid, end: { x: x + w * 0.82, y: y + h * 0.76 }, ...line });
        });
      }
      break;
    case "radio":
      frame();
      if (value === "on") {
        inViewSpace(page, geometry, field, (box) => {
          page.drawCircle({
            x: box.x + box.width / 2,
            y: box.y + box.height / 2,
            size: Math.min(box.width, box.height) * 0.26,
            color: color(field.textColor),
          });
        });
      }
      break;
    case "signature":
      // Frame and fill are design aids for the empty box; once signed only the ink is baked.
      if (value) {
        const image = await doc.embedPng(value);
        inViewSpace(page, geometry, field, (box) => {
          page.drawImage(image, containRect(box, image.width, image.height));
        });
      } else {
        frame();
      }
      break;
    case "listbox": {
      frame();
      const chosen = new Set(selectedOptions(value));
      const row = field.fontSize * LINE_HEIGHT;
      const placed = await Promise.all(
        field.options.map(async (option, i) => ({
          option,
          runs: await fonts.runs(option, field.fontFamily, field.name),
          x: PADDING,
          y: field.height - PADDING - field.fontSize * 0.85 - i * row,
        })),
      );
      inViewSpace(page, geometry, field, (box) => {
        clipped(box, () => {
          placed.forEach(({ option }, i) => {
            if (!chosen.has(option)) return;
            page.drawRectangle({
              x: box.x + 1,
              y: box.y + box.height - PADDING - (i + 1) * row,
              width: box.width - 2,
              height: row,
              color: rgb(0.75, 0.83, 0.98),
            });
          });
        });
        write(box, placed);
      });
      break;
    }
    default: {
      frame();
      if (!value) break;
      const placed = await layoutText(fonts, field, value);
      inViewSpace(page, geometry, field, (box) => write(box, placed));
    }
  }
}
