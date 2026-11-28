import type { FieldType, FormField } from "./types";

export const FIELD_LABELS: Record<FieldType, string> = {
  text: "Text input",
  textarea: "Multi-line text",
  checkbox: "Checkbox",
  radio: "Radio group",
  dropdown: "Dropdown",
  listbox: "List box",
  signature: "Signature",
  date: "Date",
  label: "Static text",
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
  label: { width: 140, height: 20 },
};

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
  const isLabel = type === "label";
  return {
    id: createId(),
    type,
    page: 0,
    x: 0,
    y: 0,
    ...DEFAULT_SIZES[type],
    name: `${type}_1`,
    defaultValue: isLabel ? "Label" : "",
    placeholder: "",
    required: false,
    readOnly: false,
    fontFamily: "Helvetica",
    fontSize: 12,
    textColor: "#111111",
    borderColor: isLabel ? null : "#6b7280",
    backgroundColor: isLabel ? null : "#ffffff",
    align: "left",
    options: type === "dropdown" || type === "listbox" ? ["Option 1", "Option 2", "Option 3"] : [],
    exportValue: type === "radio" ? "Choice 1" : "Yes",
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
    if (!sameField(f, source) || f.type === "label") return f;
    if (f.type === "radio") return next === "on" ? write(f, "") : f;
    return write(f, next);
  });
}
