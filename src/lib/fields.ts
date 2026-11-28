import { DEFAULT_DATE_PATTERN } from "./formats";
import type { FieldType, FormField } from "./types";

export const FIELD_LABELS: Record<FieldType, string> = {
  text: "Text field",
  textarea: "Multi-line text field",
  checkbox: "Checkbox",
  radio: "Radio button",
  dropdown: "Dropdown",
  listbox: "List box",
  signature: "Signature",
  date: "Date and time",
  image: "Image field",
  label: "Text box",
  picture: "Image",
  shape: "Shape",
  link: "Hyperlink",
  table: "Table",
};

export const DEFAULT_SIZES: Record<FieldType, { width: number; height: number }> = {
  text: { width: 180, height: 24 },
  textarea: { width: 240, height: 72 },
  checkbox: { width: 16, height: 16 },
  radio: { width: 16, height: 16 },
  dropdown: { width: 160, height: 24 },
  listbox: { width: 160, height: 64 },
  signature: { width: 180, height: 56 },
  date: { width: 120, height: 24 },
  image: { width: 140, height: 110 },
  label: { width: 140, height: 20 },
  picture: { width: 160, height: 120 },
  shape: { width: 120, height: 80 },
  link: { width: 140, height: 18 },
  table: { width: 360, height: 90 },
};

const STATIC: ReadonlySet<FieldType> = new Set(["label", "picture", "shape", "link", "table"]);

/** Page content (text, pictures, shapes...) as opposed to a fillable field. */
export const isStatic = (field: { type: FieldType }) => STATIC.has(field.type);

export function createId(): string {
  return `f_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function uniqueName(base: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  const stem = base.replace(/_\d+$/, "");
  let n = 1;
  while (used.has(`${stem}_${n}`)) n++;
  return `${stem}_${n}`;
}

export function makeField(type: FieldType, patch: Partial<FormField> = {}): FormField {
  const plain = isStatic({ type }) && type !== "shape" && type !== "table";
  return {
    id: createId(),
    type,
    page: 0,
    x: 0,
    y: 0,
    ...DEFAULT_SIZES[type],
    name: `${type}_1`,
    defaultValue: type === "label" ? "Text" : type === "link" ? "Link" : "",
    placeholder: "",
    required: false,
    readOnly: false,
    fontFamily: "Helvetica",
    fontSize: type === "table" ? 10 : 12,
    textColor: type === "link" ? "#1d4ed8" : "#111111",
    borderColor: plain ? null : "#6b7280",
    backgroundColor: plain || type === "shape" || type === "table" ? null : "#ffffff",
    align: "left",
    options: type === "dropdown" || type === "listbox" ? ["Option 1", "Option 2", "Option 3"] : [],
    exportValue: type === "radio" ? "Choice 1" : "Yes",
    ...(type === "date" && { format: { kind: "date" as const, pattern: DEFAULT_DATE_PATTERN } }),
    ...(type === "shape" && { shape: "rectangle" as const }),
    ...(type === "link" && { url: "https://" }),
    ...(type === "table" && { rows: 3, columns: 3, cells: Array<string>(9).fill("") }),
    ...patch,
  };
}

/** A multi-select value holds one chosen option per line. */
export function selectedOptions(value: string): string[] {
  return value ? value.split("\n") : [];
}

/** The submitted value for an option label. */
export function exportValueOf(field: FormField, label: string): string {
  return field.optionValues?.[field.options.indexOf(label)] ?? label;
}

export function effectiveValue(field: FormField): string {
  return field.value ?? field.defaultValue;
}

/** Fields that are widgets of the same AcroForm field. */
export function sameField(a: FormField, b: FormField): boolean {
  return a.name === b.name && a.type === b.type;
}

/**
 * Writes a value (or default value) and keeps linked widgets consistent:
 * radio buttons in a group are exclusive, other same-named fields mirror.
 */
export function applyValue(
  fields: FormField[],
  id: string,
  key: "value" | "defaultValue",
  next: string,
): FormField[] {
  const source = fields.find((f) => f.id === id);
  if (!source) return fields;
  const write = (f: FormField, text: string) => {
    const copy = { ...f, [key]: text };
    // A new default replaces whatever was typed, so Design mode shows the truth.
    if (key === "defaultValue") delete copy.value;
    return copy;
  };
  return fields.map((f) => {
    if (f.id === id) return write(f, next);
    if (!sameField(f, source) || isStatic(f)) return f;
    if (f.type === "radio") return next === "on" ? write(f, "") : f;
    return write(f, next);
  });
}
