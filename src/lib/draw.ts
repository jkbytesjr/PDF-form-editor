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
  LineCapStyle,
} from "@cantoo/pdf-lib";
import { displaySize, viewToPdfMatrix } from "./coords";
import { effectiveValue, selectedOptions } from "./fields";
import type { Fonts, Run } from "./fonts";
import { formatDate } from "./formats";
import { fitImage, shapePath } from "./shapes";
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
  const weight = field.borderWidth ?? 1;
  const kind = field.borderStyle ?? "solid";
  const underline = kind === "underline" && !round;
  const style = {
    color: fill,
    borderColor: underline ? undefined : stroke,
    borderWidth: stroke && !underline ? weight : 0,
    borderDashArray: kind === "dashed" ? [3, 2] : undefined,
  };
  const inset = stroke && !underline ? weight / 2 : 0;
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
    if (underline && stroke) {
      const y = box.y + weight / 2;
      page.drawLine({ start: { x: box.x, y }, end: { x: box.x + box.width, y }, thickness: weight, color: stroke });
    }
    if (kind === "beveled" || kind === "inset") {
      // A second, shaded line inside the border gives the raised or sunken look.
      const [light, dark] = [rgb(1, 1, 1), rgb(0.5, 0.5, 0.5)];
      const [upper, lower] = kind === "beveled" ? [light, dark] : [dark, light];
      const [l, r] = [box.x + weight + 0.5, box.x + box.width - weight - 0.5];
      const [b, t] = [box.y + weight + 0.5, box.y + box.height - weight - 0.5];
      const edge = (x1: number, y1: number, x2: number, y2: number, shade: typeof light) =>
        page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 1, color: shade });
      edge(l, b, l, t, upper);
      edge(l, t, r, t, upper);
      edge(l, b, r, b, lower);
      edge(r, b, r, t, lower);
    }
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
  size?: number;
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

  if (field.autoFit && field.type !== "label") {
    // Shrink until the single line fits (paragraphs keep their size).
    if (field.type !== "textarea") {
      const width = runsWidth(await runsFor(text), size);
      const fitted = Math.min(size, field.height * 0.7, width > maxWidth ? (size * maxWidth) / width : size);
      if (fitted < size - 0.01) {
        const smaller = Math.max(4, fitted);
        const lines = await layoutText(fonts, { ...field, autoFit: false, fontSize: smaller }, value);
        return lines.map((line) => ({ ...line, size: smaller }));
      }
    }
  }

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

  const multiline = field.type === "textarea" || field.type === "label" || field.type === "table";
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

/** Draws an SVG shape path whose origin is the box's top-left corner. */
function drawShape(page: PDFPage, field: FormField, box: Rect) {
  const kind = field.shape ?? "rectangle";
  const width = field.borderColor || kind === "line" ? (field.borderWidth ?? 1) : 0;
  const opacity = field.opacity ?? 1;
  page.drawSvgPath(shapePath(kind, box.width, box.height, width / 2), {
    x: box.x,
    y: box.y + box.height,
    color: kind !== "line" && field.backgroundColor ? color(field.backgroundColor) : undefined,
    borderColor: width ? color(field.borderColor ?? "#111111") : undefined,
    borderWidth: width,
    borderLineCap: LineCapStyle.Round,
    borderDashArray: field.borderStyle === "dashed" ? [width * 3, width * 2] : undefined,
    opacity,
    borderOpacity: opacity,
  });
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
          const options = { x, y: box.y + line.y, size: line.size ?? field.fontSize, font: run.font, color: color(field.textColor) };
          page.drawText(run.text, options);
          x += run.font.widthOfTextAtSize(run.text, line.size ?? field.fontSize);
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
    case "image":
    case "picture": {
      // Frame and fill are design aids for the empty box; once filled only the picture is baked.
      if (!value) {
        if (field.type !== "picture") frame();
        break;
      }
      const image = await doc.embedPng(value);
      inViewSpace(page, geometry, field, (box) => {
        const at = fitImage(box, image, field.type === "signature" ? {} : field);
        clipped(box, () =>
          page.drawImage(image, {
            x: box.x + at.x,
            y: box.y + at.y,
            width: at.width,
            height: at.height,
            opacity: field.opacity ?? 1,
          }),
        );
      });
      break;
    }
    case "shape":
      inViewSpace(page, geometry, field, (box) => drawShape(page, field, box));
      break;
    case "table": {
      const rows = field.rows ?? 1;
      const columns = field.columns ?? 1;
      const width = field.width / columns;
      const height = field.height / rows;
      const cells = await Promise.all(
        Array.from({ length: rows * columns }, async (_, i) => {
          const text = field.cells?.[i] ?? "";
          const cell: FormField = {
            ...field,
            x: field.x + (i % columns) * width,
            y: field.y + Math.floor(i / columns) * height,
            width,
            height,
          };
          return { cell, placed: text ? await layoutText(fonts, cell, text) : [] };
        }),
      );
      inViewSpace(page, geometry, field, (box) => drawFrame(page, { ...field, borderColor: null }, box, false));
      for (const { cell, placed } of cells) {
        inViewSpace(page, geometry, cell, (box) => {
          if (field.borderColor) {
            page.drawRectangle({ ...box, borderColor: color(field.borderColor), borderWidth: field.borderWidth ?? 1 });
          }
          write(box, placed);
        });
      }
      break;
    }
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
      const text = field.type === "date" ? formatDate(value, field.format?.pattern) : value;
      const placed = await layoutText(fonts, field, text);
      inViewSpace(page, geometry, field, (box) => {
        write(box, placed);
        if (field.type !== "link") return;
        for (const line of placed) {
          page.drawLine({
            start: { x: box.x + line.x, y: box.y + line.y - 1.5 },
            end: { x: box.x + line.x + runsWidth(line.runs, field.fontSize), y: box.y + line.y - 1.5 },
            thickness: 0.7,
            color: color(field.textColor),
          });
        }
      });
    }
  }
}
