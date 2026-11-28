import { createId, makeField } from "./fields";
import type { CalculationOp, FieldType, FontFamily, FormField, PageGeometry, TextAlign } from "./types";

const FORMAT = "pdf-form-editor";
const VERSION = 1;

export interface Project {
  pages: PageGeometry[];
  fields: FormField[];
}

/** Stores layout and defaults; what was typed in Fill mode only on request. */
export function serializeProject(pages: PageGeometry[], fields: FormField[], { answers = false } = {}): string {
  const clean = fields.map((f) => {
    const copy: Partial<FormField> = { ...f };
    if (!answers) delete copy.value;
    delete copy.id;
    // Ties to one particular source PDF mean nothing in a template.
    delete copy.origin;
    return copy;
  });
  return JSON.stringify({ format: FORMAT, version: VERSION, pages, fields: clean }, null, 2);
}

const TYPES: FieldType[] = ["text", "textarea", "checkbox", "radio", "dropdown", "listbox", "signature", "date", "label"];
const FONTS: FontFamily[] = ["Helvetica", "Times", "Courier"];
const ALIGNS: TextAlign[] = ["left", "center", "right"];
const HEX = /^#[0-9a-f]{6}$/i;
const MAX_PAGES = 500;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
const num = (v: unknown, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
const str = (v: unknown, fallback: string) => (typeof v === "string" ? v : fallback);
const color = <T>(v: unknown, fallback: T): string | T => (typeof v === "string" && HEX.test(v) ? v : fallback);

function parsePage(raw: unknown): PageGeometry {
  if (!isRecord(raw) || !Array.isArray(raw.viewBox) || raw.viewBox.length !== 4) {
    throw new Error("The project file has an invalid page entry.");
  }
  const [x0, y0, x1, y1] = raw.viewBox.map((n) => num(n, NaN));
  if (!(x1 - x0 > 0 && y1 - y0 > 0 && x1 - x0 <= 14400 && y1 - y0 <= 14400)) {
    throw new Error("The project file has an invalid page size.");
  }
  const rotation = raw.rotation === 90 || raw.rotation === 180 || raw.rotation === 270 ? raw.rotation : 0;
  return { viewBox: [x0, y0, x1, y1], rotation };
}

function parseField(raw: unknown): FormField {
  if (!isRecord(raw) || !TYPES.includes(raw.type as FieldType)) {
    throw new Error("The project file contains an unknown field type.");
  }
  const type = raw.type as FieldType;
  const base = makeField(type);
  let defaultValue = str(raw.defaultValue, base.defaultValue);
  let value = typeof raw.value === "string" ? raw.value : undefined;
  // Only inline PNGs, so a template can never make the page load a remote URL.
  if (type === "signature") {
    const inline = (v: string) => v.startsWith("data:image/png;base64,");
    if (!inline(defaultValue)) defaultValue = "";
    if (value !== undefined && !inline(value)) value = "";
  }
  const calc = isRecord(raw.calculation) ? raw.calculation : null;
  const strings = (v: unknown) => (Array.isArray(v) ? v.filter((o): o is string => typeof o === "string") : undefined);
  return {
    ...base,
    id: createId(),
    page: Math.max(0, Math.floor(num(raw.page, 0))),
    x: num(raw.x, 0),
    y: num(raw.y, 0),
    width: Math.max(4, num(raw.width, base.width)),
    height: Math.max(4, num(raw.height, base.height)),
    name: str(raw.name, base.name) || base.name,
    defaultValue,
    placeholder: str(raw.placeholder, ""),
    required: raw.required === true,
    readOnly: raw.readOnly === true,
    fontFamily: FONTS.includes(raw.fontFamily as FontFamily) ? (raw.fontFamily as FontFamily) : "Helvetica",
    fontSize: Math.min(144, Math.max(4, num(raw.fontSize, base.fontSize))),
    textColor: color(raw.textColor, base.textColor),
    borderColor: raw.borderColor === null ? null : color(raw.borderColor, base.borderColor),
    backgroundColor: raw.backgroundColor === null ? null : color(raw.backgroundColor, base.backgroundColor),
    align: ALIGNS.includes(raw.align as TextAlign) ? (raw.align as TextAlign) : "left",
    options: strings(raw.options) ?? base.options,
    optionValues: strings(raw.optionValues),
    ...(value !== undefined && { value }),
    comb: raw.comb === true || undefined,
    multiSelect: raw.multiSelect === true || undefined,
    ...(calc &&
      ["SUM", "PRD", "AVG", "MIN", "MAX"].includes(calc.op as string) && {
        calculation: { op: calc.op as CalculationOp, sources: strings(calc.sources) ?? [] },
      }),
    exportValue: str(raw.exportValue, base.exportValue),
    maxLength: num(raw.maxLength, 0) > 0 ? Math.floor(num(raw.maxLength, 0)) : undefined,
  };
}

export function parseProject(json: string): Project {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw new Error("That file is not valid JSON.");
  }
  if (!isRecord(data) || data.format !== FORMAT || !Array.isArray(data.fields) || !Array.isArray(data.pages)) {
    throw new Error("That JSON file is not a form editor project.");
  }
  if (data.version !== VERSION) throw new Error("This project was saved by an unsupported version.");
  if (data.pages.length < 1 || data.pages.length > MAX_PAGES) {
    throw new Error("The project file has an unsupported number of pages.");
  }
  return { pages: data.pages.map(parsePage), fields: data.fields.map(parseField) };
}
