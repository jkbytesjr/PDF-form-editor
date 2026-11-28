import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFFont,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFPage,
  PDFString,
  PDFWidgetAnnotation,
  StandardFonts,
  TextAlignment,
  clip,
  concatTransformationMatrix,
  degrees,
  drawObject as drawObjectOperator,
  endPath,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  rgb,
} from "pdf-lib";
import { displaySize, screenToPdfCoords, viewToPdfMatrix } from "./coords";
import { effectiveValue } from "./fields";
import type { FontFamily, FormField, PageGeometry, Rect } from "./types";

export interface ExportResult {
  bytes: Uint8Array;
  warnings: string[];
}

const FONT_NAMES: Record<FontFamily, StandardFonts> = {
  Helvetica: StandardFonts.Helvetica,
  Times: StandardFonts.TimesRoman,
  Courier: StandardFonts.Courier,
};

const PADDING = 2;
const LINE_HEIGHT = 1.2;

function hexComponents(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
const color = (hex: string) => rgb(...hexComponents(hex));

class Context {
  warnings = new Set<string>();
  private fonts = new Map<FontFamily, { font: PDFFont; chars: Set<number> }>();

  constructor(readonly doc: PDFDocument) {}

  async font(family: FontFamily) {
    let entry = this.fonts.get(family);
    if (!entry) {
      const font = await this.doc.embedFont(FONT_NAMES[family]);
      entry = { font, chars: new Set(font.getCharacterSet()) };
      this.fonts.set(family, entry);
    }
    return entry;
  }

  /** The standard PDF fonts only cover WinAnsi; other characters would throw. */
  async encodable(text: string, family: FontFamily, fieldName: string): Promise<string> {
    const { chars } = await this.font(family);
    let replaced = false;
    const out = Array.from(text.replace(/\r\n?/g, "\n").replace(/\t/g, "    "), (ch) => {
      if (ch === "\n" || chars.has(ch.codePointAt(0)!)) return ch;
      replaced = true;
      return "?";
    }).join("");
    if (replaced) {
      this.warnings.add(`"${fieldName}": some characters are not supported by ${family} and became "?".`);
    }
    return out;
  }

  usedFonts() {
    return [...this.fonts.values()].map((e) => e.font);
  }
}

function wrapLines(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(/(\s+)/)) {
      if (font.widthOfTextAtSize(line + word, size) <= maxWidth) {
        line += word;
        continue;
      }
      if (line.trim()) lines.push(line.trimEnd());
      line = word.trimStart();
      // Break words that are wider than the box on their own.
      while (line.length > 1 && font.widthOfTextAtSize(line, size) > maxWidth) {
        let cut = line.length - 1;
        while (cut > 1 && font.widthOfTextAtSize(line.slice(0, cut), size) > maxWidth) cut--;
        lines.push(line.slice(0, cut));
        line = line.slice(cut);
      }
    }
    lines.push(line.trimEnd());
  }
  return lines;
}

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

async function drawText(
  ctx: Context,
  page: PDFPage,
  geometry: PageGeometry,
  field: FormField,
  text: string,
  multiline: boolean,
) {
  const { font } = await ctx.font(field.fontFamily);
  const safe = await ctx.encodable(text, field.fontFamily, field.name);
  const size = field.fontSize;
  inViewSpace(page, geometry, field, (box) => {
    const maxWidth = Math.max(1, box.width - PADDING * 2);
    const lines = multiline ? wrapLines(safe, font, size, maxWidth) : [safe.replace(/\n/g, " ")];
    page.pushOperators(pushGraphicsState(), rectangle(box.x, box.y, box.width, box.height), clip(), endPath());
    // Baseline of the first line: top-aligned for paragraphs, centred otherwise.
    let y = multiline
      ? box.y + box.height - PADDING - size * 0.85
      : box.y + box.height / 2 - size * 0.34;
    for (const line of lines) {
      const free = maxWidth - font.widthOfTextAtSize(line, size);
      const shift = field.align === "center" ? free / 2 : field.align === "right" ? free : 0;
      page.drawText(line, {
        x: box.x + PADDING + Math.max(0, shift),
        y,
        size,
        font,
        color: color(field.textColor),
      });
      y -= size * LINE_HEIGHT;
    }
    page.pushOperators(popGraphicsState());
  });
}

function containRect(box: Rect, width: number, height: number): Rect {
  const scale = Math.min(box.width / width, box.height / height);
  const w = width * scale;
  const h = height * scale;
  return { x: box.x + (box.width - w) / 2, y: box.y + (box.height - h) / 2, width: w, height: h };
}

async function drawFlat(ctx: Context, page: PDFPage, geometry: PageGeometry, field: FormField) {
  const value = effectiveValue(field);
  if (field.type !== "signature") {
    inViewSpace(page, geometry, field, (box) => drawFrame(page, field, box, field.type === "radio"));
  }
  switch (field.type) {
    case "checkbox":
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
      if (value === "on") {
        inViewSpace(page, geometry, field, (box) => {
          const radius = Math.min(box.width, box.height) * 0.26;
          page.drawCircle({
            x: box.x + box.width / 2,
            y: box.y + box.height / 2,
            size: radius,
            color: color(field.textColor),
          });
        });
      }
      break;
    case "signature":
      // Frame and fill are design aids for the empty box; once signed only the ink is baked.
      if (value) {
        const image = await ctx.doc.embedPng(value);
        inViewSpace(page, geometry, field, (box) => {
          page.drawImage(image, containRect(box, image.width, image.height));
        });
      } else {
        inViewSpace(page, geometry, field, (box) => drawFrame(page, field, box, false));
      }
      break;
    default:
      if (value) await drawText(ctx, page, geometry, field, value, field.type === "textarea" || field.type === "label");
  }
}

/** Finds names that collide with each other or with fields kept from the source. */
function nameAllocator(existing: string[]) {
  const taken = new Set(existing);
  const clashes = (name: string) =>
    [...taken].some((t) => t === name || t.startsWith(`${name}.`) || name.startsWith(`${t}.`));
  return (wanted: string) => {
    const clean = wanted.split(".").map((p) => p.trim()).filter(Boolean).join(".") || "field";
    let name = clean;
    for (let n = 2; clashes(name); n++) name = `${clean.replace(/\./g, "_")}_${n}`;
    taken.add(name);
    return name;
  };
}

function widgetOptions(field: FormField, rect: Rect, geometry: PageGeometry, font: PDFFont) {
  // Keys are always present: pdf-lib treats a missing colour as "use a default".
  return {
    ...rect,
    font,
    rotate: degrees(geometry.rotation),
    textColor: color(field.textColor),
    borderColor: field.borderColor ? color(field.borderColor) : undefined,
    backgroundColor: field.backgroundColor ? color(field.backgroundColor) : undefined,
    borderWidth: field.borderColor ? 1 : 0,
  };
}

function setAppearanceString(dict: PDFDict, field: FormField, font: PDFFont) {
  const [r, g, b] = hexComponents(field.textColor).map((n) => +n.toFixed(4));
  dict.set(PDFName.of("DA"), PDFString.of(`/${font.name} ${field.fontSize} Tf ${r} ${g} ${b} rg`));
}

/** Registers the fonts in the form's resources so viewers can redraw edited values. */
function registerFormFonts(doc: PDFDocument, fonts: PDFFont[]) {
  const acroForm = doc.getForm().acroForm.dict;
  const child = (parent: PDFDict, key: string) => {
    const existing = parent.lookup(PDFName.of(key));
    if (existing instanceof PDFDict) return existing;
    const created = doc.context.obj({});
    parent.set(PDFName.of(key), created);
    return created;
  };
  const dict = child(child(acroForm, "DR"), "Font");
  for (const font of fonts) dict.set(PDFName.of(font.name), font.ref);
}

/** pdf-lib has no API for creating signature fields, so build the dictionary. */
function addSignatureField(doc: PDFDocument, page: PDFPage, name: string, rect: Rect, field: FormField) {
  const dict = doc.context.obj({
    Type: "Annot",
    Subtype: "Widget",
    FT: "Sig",
    Rect: [rect.x, rect.y, rect.x + rect.width, rect.y + rect.height],
    F: 4,
    P: page.ref,
    Ff: (field.readOnly ? 1 : 0) | (field.required ? 2 : 0),
  });
  dict.set(PDFName.of("T"), PDFHexString.fromText(name));
  if (field.placeholder) dict.set(PDFName.of("TU"), PDFHexString.fromText(field.placeholder));
  const mk = doc.context.obj({});
  if (field.borderColor) mk.set(PDFName.of("BC"), doc.context.obj(hexComponents(field.borderColor)));
  if (field.backgroundColor) mk.set(PDFName.of("BG"), doc.context.obj(hexComponents(field.backgroundColor)));
  dict.set(PDFName.of("MK"), mk);
  const ref = doc.context.register(dict);
  page.node.addAnnot(ref);
  const acroForm = doc.getForm().acroForm.dict;
  let fields = acroForm.lookup(PDFName.of("Fields"));
  if (!(fields instanceof PDFArray)) {
    fields = doc.context.obj([]);
    acroForm.set(PDFName.of("Fields"), fields);
  }
  (fields as PDFArray).push(ref);
}

async function load(bytes: Uint8Array) {
  return PDFDocument.load(bytes, { updateMetadata: false });
}

export async function exportInteractive(
  bytes: Uint8Array,
  pages: PageGeometry[],
  fields: FormField[],
): Promise<ExportResult> {
  const doc = await load(bytes);
  const ctx = new Context(doc);
  const form = doc.getForm();
  const allocate = nameAllocator(form.getFields().map((f) => f.getName()));
  const pdfPages = doc.getPages();

  // Tab order follows reading order. Same type + name become widgets of one field.
  const groups = new Map<string, FormField[]>();
  for (const f of [...fields].sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x)) {
    if (!pages[f.page] || !pdfPages[f.page]) continue;
    if (f.type === "label") {
      await drawFlat(ctx, pdfPages[f.page], pages[f.page], f);
      continue;
    }
    const key = JSON.stringify([f.type, f.name]);
    const group = groups.get(key);
    if (group) group.push(f);
    else groups.set(key, [f]);
  }

  for (const group of groups.values()) {
    const first = group[0];
    const name = allocate(first.name);
    if (name !== first.name) ctx.warnings.add(`Field "${first.name}" was exported as "${name}" to keep names unique.`);
    const { font } = await ctx.font(first.fontFamily);
    const place = (f: FormField) => {
      const geometry = pages[f.page];
      const rect = screenToPdfCoords(f, geometry);
      return { geometry, rect, page: pdfPages[f.page] };
    };
    /** Sets the exact rectangle; pdf-lib's addToPage pads it by the border. */
    const settle = (widgets: PDFWidgetAnnotation[], f: FormField, rect: Rect) => {
      const widget = widgets[widgets.length - 1];
      widget.setRectangle(rect);
      if (f.placeholder) widget.dict.set(PDFName.of("TU"), PDFHexString.fromText(f.placeholder));
      return widget;
    };
    const flags = (target: { enableRequired(): void; enableReadOnly(): void; acroField: { dict: PDFDict } }) => {
      if (first.required) target.enableRequired();
      if (first.readOnly) target.enableReadOnly();
      if (first.placeholder) target.acroField.dict.set(PDFName.of("TU"), PDFHexString.fromText(first.placeholder));
    };

    switch (first.type) {
      case "text":
      case "textarea":
      case "date": {
        const input = form.createTextField(name);
        if (first.type === "textarea") input.enableMultiline();
        let value = await ctx.encodable(effectiveValue(first), first.fontFamily, first.name);
        if (first.type !== "textarea") value = value.replace(/\n/g, " ");
        if (first.maxLength) {
          input.setMaxLength(first.maxLength);
          value = value.slice(0, first.maxLength);
        }
        input.setText(value || undefined);
        input.setAlignment(
          first.align === "center" ? TextAlignment.Center : first.align === "right" ? TextAlignment.Right : TextAlignment.Left,
        );
        for (const f of group) {
          const { page, rect, geometry } = place(f);
          input.addToPage(page, widgetOptions(f, rect, geometry, font));
          setAppearanceString(settle(input.acroField.getWidgets(), f, rect).dict, f, font);
        }
        setAppearanceString(input.acroField.dict, first, font);
        flags(input);
        if (first.type === "date") {
          // Makes Acrobat-compatible viewers treat the field as a date.
          const script = (js: string) => doc.context.obj({ S: "JavaScript", JS: PDFString.of(js) });
          input.acroField.dict.set(
            PDFName.of("AA"),
            doc.context.obj({
              F: script('AFDate_FormatEx("yyyy-mm-dd");'),
              K: script('AFDate_KeystrokeEx("yyyy-mm-dd");'),
            }),
          );
        }
        input.updateAppearances(font);
        break;
      }
      case "dropdown": {
        const dropdown = form.createDropdown(name);
        const options: string[] = [];
        for (const o of first.options) options.push(await ctx.encodable(o, first.fontFamily, first.name));
        dropdown.setOptions(options);
        const selected = await ctx.encodable(effectiveValue(first), first.fontFamily, first.name);
        if (selected && options.includes(selected)) dropdown.select(selected);
        for (const f of group) {
          const { page, rect, geometry } = place(f);
          dropdown.addToPage(page, widgetOptions(f, rect, geometry, font));
          setAppearanceString(settle(dropdown.acroField.getWidgets(), f, rect).dict, f, font);
        }
        setAppearanceString(dropdown.acroField.dict, first, font);
        flags(dropdown);
        dropdown.updateAppearances(font);
        break;
      }
      case "checkbox": {
        const box = form.createCheckBox(name);
        for (const f of group) {
          const { page, rect, geometry } = place(f);
          box.addToPage(page, widgetOptions(f, rect, geometry, font));
          settle(box.acroField.getWidgets(), f, rect);
        }
        if (group.some((f) => effectiveValue(f) === "on")) box.check();
        else box.uncheck();
        flags(box);
        box.updateAppearances();
        break;
      }
      case "radio": {
        const radio = form.createRadioGroup(name);
        const values: string[] = [];
        for (const [i, f] of group.entries()) {
          const option = f.exportValue || `Choice ${i + 1}`;
          values.push(option);
          const { page, rect, geometry } = place(f);
          radio.addOptionToPage(option, page, widgetOptions(f, rect, geometry, font));
          settle(radio.acroField.getWidgets(), f, rect);
        }
        const checked = group.findIndex((f) => effectiveValue(f) === "on");
        if (checked >= 0) radio.select(values[checked]);
        flags(radio);
        radio.updateAppearances();
        break;
      }
      case "signature": {
        // A drawn signature becomes an image button; an empty one a real signature field.
        for (const [i, f] of group.entries()) {
          const { page, rect, geometry } = place(f);
          const value = effectiveValue(f);
          const widgetName = i === 0 ? name : allocate(name);
          if (!value) {
            addSignatureField(doc, page, widgetName, rect, f);
            continue;
          }
          const button = form.createButton(widgetName);
          button.addToPage("", page, {
            ...widgetOptions(f, rect, geometry, font),
            borderColor: undefined,
            backgroundColor: undefined,
            borderWidth: 0,
          });
          settle(button.acroField.getWidgets(), f, rect);
          button.setImage(await doc.embedPng(value));
          button.enableReadOnly();
        }
        break;
      }
    }
  }

  const fonts = ctx.usedFonts();
  if (fonts.length) registerFormFonts(doc, fonts);
  // Appearances are already generated; letting save() redo them would reset fonts.
  return { bytes: await doc.save({ updateFieldAppearances: false }), warnings: [...ctx.warnings] };
}

/** Removes every widget annotation and the form itself. */
function stripForm(doc: PDFDocument) {
  for (const page of doc.getPages()) {
    const annots = page.node.Annots();
    if (!annots) continue;
    for (let i = annots.size() - 1; i >= 0; i--) {
      const annot = annots.lookup(i);
      if (annot instanceof PDFDict && annot.lookup(PDFName.of("Subtype")) === PDFName.of("Widget")) annots.remove(i);
    }
  }
  doc.catalog.delete(PDFName.of("AcroForm"));
}

/** Paints the visible appearance of widgets we did not convert (e.g. old signatures). */
function bakeRemainingWidgets(ctx: Context) {
  const { doc } = ctx;
  for (const page of doc.getPages()) {
    const annots = page.node.Annots();
    if (!annots) continue;
    for (let i = 0; i < annots.size(); i++) {
      const annot = annots.lookup(i);
      if (!(annot instanceof PDFDict) || annot.lookup(PDFName.of("Subtype")) !== PDFName.of("Widget")) continue;
      try {
        const flags = annot.lookup(PDFName.of("F"));
        if (flags instanceof PDFNumber && flags.asNumber() & (2 | 32)) continue; // hidden / no view
        const widget = PDFWidgetAnnotation.fromDict(annot);
        const normal = widget.getNormalAppearance();
        const state = annot.lookup(PDFName.of("AS"));
        const ref = normal instanceof PDFDict ? (state instanceof PDFName ? normal.get(state) : undefined) : normal;
        if (!ref) continue;
        const stream = doc.context.lookup(ref as Parameters<typeof doc.context.lookup>[0]) as unknown as {
          dict: PDFDict;
        };
        const numbers = (key: string, fallback: number[]) => {
          const value = stream.dict.lookup(PDFName.of(key));
          return value instanceof PDFArray
            ? value.asArray().map((n) => (n as PDFNumber).asNumber())
            : fallback;
        };
        // Map the appearance's transformed bounding box onto the widget rectangle.
        const [bx0, by0, bx1, by1] = numbers("BBox", [0, 0, 1, 1]);
        const [a, b, c, d, e, f] = numbers("Matrix", [1, 0, 0, 1, 0, 0]);
        const corners = [[bx0, by0], [bx1, by0], [bx0, by1], [bx1, by1]];
        const xs = corners.map(([x, y]) => a * x + c * y + e);
        const ys = corners.map(([x, y]) => b * x + d * y + f);
        const w = Math.max(...xs) - Math.min(...xs);
        const h = Math.max(...ys) - Math.min(...ys);
        if (!w || !h) continue;
        const rect = widget.getRectangle();
        const sx = rect.width / w;
        const sy = rect.height / h;
        stream.dict.set(PDFName.of("Subtype"), PDFName.of("Form"));
        const name = page.node.newXObject("Baked", ref as Parameters<typeof page.node.newXObject>[1]);
        page.pushOperators(
          pushGraphicsState(),
          concatTransformationMatrix(sx, 0, 0, sy, rect.x - Math.min(...xs) * sx, rect.y - Math.min(...ys) * sy),
          drawObjectOperator(name),
          popGraphicsState(),
        );
      } catch {
        ctx.warnings.add("An original form element could not be flattened and was left out.");
      }
    }
  }
}

export async function exportFlattened(
  bytes: Uint8Array,
  pages: PageGeometry[],
  fields: FormField[],
): Promise<ExportResult> {
  const doc = await load(bytes);
  const ctx = new Context(doc);
  const pdfPages = doc.getPages();
  bakeRemainingWidgets(ctx);
  stripForm(doc);
  for (const field of fields) {
    if (pdfPages[field.page] && pages[field.page]) {
      await drawFlat(ctx, pdfPages[field.page], pages[field.page], field);
    }
  }
  return { bytes: await doc.save({ updateFieldAppearances: false }), warnings: [...ctx.warnings] };
}
