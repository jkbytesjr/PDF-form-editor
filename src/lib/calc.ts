// The common Acrobat calculations (sum, product, average, min, max), evaluated
// without running any script from the PDF.
import { effectiveValue } from "./fields";
import type { Calculation, CalculationOp, FormField } from "./types";

const OPS: CalculationOp[] = ["SUM", "PRD", "AVG", "MIN", "MAX"];

export const CALCULATION_LABELS: Record<CalculationOp, string> = {
  SUM: "Sum",
  PRD: "Product",
  AVG: "Average",
  MIN: "Minimum",
  MAX: "Maximum",
};

const STRING = /"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'/g;

/** Reads an `AFSimple_Calculate("SUM", [...])` script; anything else is ignored. */
export function parseCalculation(script: string): Calculation | undefined {
  const match = /^\s*AFSimple_Calculate\s*\(\s*["'](\w+)["']\s*,\s*(?:new\s+Array\s*\(([^)]*)\)|\[([^\]]*)\]|("[^"]*"|'[^']*'))\s*\)\s*;?\s*$/.exec(
    script,
  );
  if (!match) return undefined;
  const op = match[1].toUpperCase() as CalculationOp;
  if (!OPS.includes(op)) return undefined;
  const list = match[2] ?? match[3] ?? match[4] ?? "";
  let sources = [...list.matchAll(STRING)].map((m) => (m[1] ?? m[2]).replace(/\\(.)/g, "$1"));
  // The one-string form is a comma separated list.
  if (match[4]) sources = sources.flatMap((s) => s.split(","));
  sources = sources.map((s) => s.trim()).filter(Boolean);
  return sources.length ? { op, sources } : undefined;
}

export function calculationScript({ op, sources }: Calculation): string {
  return `AFSimple_Calculate("${op}", new Array(${sources.map((s) => JSON.stringify(s)).join(", ")}));`;
}

function toNumber(text: string): number {
  const n = Number(text.replace(/[^0-9.eE+-]/g, ""));
  return Number.isFinite(n) ? n : 0;
}

function evaluate(calc: Calculation, fields: FormField[]): string {
  // One value per source field name; a name also covers its children ("a" → "a.b").
  const values = new Map<string, string>();
  for (const f of fields) {
    if (f.type === "label" || !calc.sources.some((s) => f.name === s || f.name.startsWith(`${s}.`))) continue;
    const value = effectiveValue(f);
    const text = f.type === "checkbox" || f.type === "radio" ? (value === "on" ? f.exportValue : "") : value;
    if (!values.has(f.name) || text) values.set(f.name, text);
  }
  const texts = [...values.values()];
  if (!texts.some((t) => t !== "")) return "";
  const numbers = texts.map(toNumber);
  const sum = numbers.reduce((a, b) => a + b, 0);
  const result =
    calc.op === "SUM"
      ? sum
      : calc.op === "PRD"
        ? numbers.reduce((a, b) => a * b, 1)
        : calc.op === "AVG"
          ? sum / numbers.length
          : calc.op === "MIN"
            ? Math.min(...numbers)
            : Math.max(...numbers);
  return String(Number(result.toFixed(10)));
}

/**
 * Updates every calculated field whose inputs changed between `before` and
 * `after`. Repeats so that totals of totals settle, with a cap against cycles.
 */
export function recalculate(before: FormField[], after: FormField[]): FormField[] {
  if (!after.some((f) => f.calculation)) return after;
  const old = new Map(before.map((f) => [f.id, f]));
  let fields = after;
  for (let pass = 0; pass < 5; pass++) {
    let changed = false;
    const next = fields.map((f) => {
      const calc = f.calculation;
      if (!calc) return f;
      const result = evaluate(calc, fields);
      // Leave a stored value alone until one of its inputs is actually edited.
      const untouched = old.get(f.id)?.calculation === calc && evaluate(calc, before) === result;
      if (untouched || effectiveValue(f) === result) return f;
      changed = true;
      return { ...f, value: result };
    });
    if (!changed) break;
    fields = next;
  }
  return fields;
}
