// Input formats for text and date fields: validation here, and the matching
// Acrobat actions for export. Scripts from PDFs are only parsed, never run.
import type { FieldFormat, FormatKind } from "./types";

export const FORMAT_LABELS: Record<Exclude<FormatKind, "date">, string> = {
  number: "Number",
  percent: "Percentage",
  time: "Time",
  email: "Email address",
  zip: "ZIP code",
  zip4: "ZIP+4",
  ssn: "Social security number",
  mask: "Mask",
  regex: "Regular expression",
};

export const DATE_PATTERNS = ["dd/mm/yyyy", "mm/dd/yyyy", "yyyy-mm-dd", "dd.mm.yyyy", "d mmm yyyy"];
export const DEFAULT_DATE_PATTERN = DATE_PATTERNS[0];

export const PHONE_MASK = "(999)999-9999";
export const CARD_MASK = "9999-9999-9999-9999";

const EMAIL = String.raw`^\S+@\S+\.\S+$`;
const MAX_CHECKED = 500;

const FIXED: Partial<Record<FormatKind, { test: RegExp; hint: string }>> = {
  number: { test: /^-?(\d{1,3}(,\d{3})*|\d+)(\.\d+)?$/, hint: "a number" },
  percent: { test: /^-?\d+(\.\d+)?%?$/, hint: "a percentage" },
  time: { test: /^([01]?\d|2[0-3]):[0-5]\d$/, hint: "a time such as 14:30" },
  email: { test: new RegExp(EMAIL), hint: "an email address" },
  zip: { test: /^\d{5}$/, hint: "5 digits" },
  zip4: { test: /^\d{5}-?\d{4}$/, hint: "a ZIP+4 code" },
  ssn: { test: /^\d{3}-?\d{2}-?\d{4}$/, hint: "9 digits" },
};

/** Acrobat mask characters: 9 digit, A letter, O letter or digit, X anything. */
export function matchesMask(value: string, mask: string): boolean {
  const classes: Record<string, RegExp> = { "9": /\d/, A: /\p{L}/u, O: /[\p{L}\d]/u, X: /./ };
  const chars = [...value];
  const wanted = [...mask];
  return chars.length === wanted.length && wanted.every((m, i) => (classes[m] ? classes[m].test(chars[i]) : m === chars[i]));
}

/** A hint describing what is expected, or null when the value is acceptable. */
export function formatError(value: string, format: FieldFormat | undefined): string | null {
  if (!value || !format) return null;
  if (format.kind === "mask") {
    const mask = format.pattern ?? "";
    return !mask || matchesMask(value, mask) ? null : `Expected the pattern ${mask}`;
  }
  if (format.kind === "regex") {
    if (!format.pattern || value.length > MAX_CHECKED) return null;
    try {
      return new RegExp(format.pattern).test(value) ? null : "Does not match the required pattern";
    } catch {
      return null; // an unfinished or invalid expression accepts everything
    }
  }
  const rule = FIXED[format.kind];
  return !rule || rule.test.test(value) ? null : `Expected ${rule.hint}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Writes an ISO date (yyyy-mm-dd) in the field's pattern. */
export function formatDate(iso: string, pattern = DEFAULT_DATE_PATTERN): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return iso;
  const [, y, m, d] = match;
  const parts: Record<string, string> = {
    yyyy: y,
    mmm: MONTHS[Number(m) - 1] ?? m,
    mm: m,
    m: String(Number(m)),
    dd: d,
    d: String(Number(d)),
  };
  return pattern.replace(/yyyy|mmm|mm|m|dd|d/g, (token) => parts[token]);
}

/** The reverse of formatDate; returns the text unchanged if it does not fit. */
export function parseDate(text: string, pattern = DEFAULT_DATE_PATTERN): string {
  const tokens: string[] = [];
  const source = pattern
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    .replace(/yyyy|mmm|mm|m|dd|d/g, (token) => {
      tokens.push(token);
      return token === "yyyy" ? "(\\d{4})" : token === "mmm" ? "([A-Za-z]{3})" : "(\\d{1,2})";
    });
  const match = new RegExp(`^${source}$`).exec(text.trim());
  if (!match) return text;
  let y = "";
  let m = 0;
  let d = 0;
  tokens.forEach((token, i) => {
    const part = match[i + 1];
    if (token === "yyyy") y = part;
    else if (token === "mmm") m = MONTHS.findIndex((x) => x.toLowerCase() === part.toLowerCase()) + 1;
    else if (token.startsWith("m")) m = Number(part);
    else d = Number(part);
  });
  if (!y || m < 1 || m > 12 || d < 1 || d > 31) return text;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

const SPECIAL: Partial<Record<FormatKind, number>> = { zip: 0, zip4: 1, ssn: 3 };
const quote = (s: string) => JSON.stringify(s);

/** The Format (F) and Keystroke (K) actions that give viewers the same rules. */
export function formatScripts(format: FieldFormat): { F?: string; K: string } {
  const decimals = format.decimals ?? 2;
  switch (format.kind) {
    case "number":
      return {
        F: `AFNumber_Format(${decimals}, 0, 0, 0, "", true);`,
        K: `AFNumber_Keystroke(${decimals}, 0, 0, 0, "", true);`,
      };
    case "percent":
      return { F: `AFPercent_Format(${decimals}, 0);`, K: `AFPercent_Keystroke(${decimals}, 0);` };
    case "time":
      return { F: "AFTime_Format(0);", K: "AFTime_Keystroke(0);" };
    case "date": {
      const pattern = quote(format.pattern ?? DEFAULT_DATE_PATTERN);
      return { F: `AFDate_FormatEx(${pattern});`, K: `AFDate_KeystrokeEx(${pattern});` };
    }
    case "zip":
    case "zip4":
    case "ssn":
      return { F: `AFSpecial_Format(${SPECIAL[format.kind]});`, K: `AFSpecial_Keystroke(${SPECIAL[format.kind]});` };
    case "mask":
      return { K: `AFSpecial_KeystrokeEx(${quote(format.pattern ?? "")});` };
    case "email":
    case "regex": {
      const pattern = format.kind === "email" ? EMAIL : (format.pattern ?? "");
      // The pattern is embedded as a string literal, so it cannot break out.
      return {
        K: `/*format:${format.kind}*/ if (event.willCommit && event.value && !new RegExp(${quote(pattern)}).test(event.value)) { event.rc = false; }`,
      };
    }
  }
}

const unquote = (literal: string): string => {
  try {
    return JSON.parse(literal.startsWith("'") ? `"${literal.slice(1, -1).replace(/"/g, '\\"')}"` : literal) as string;
  } catch {
    return literal.slice(1, -1);
  }
};
const LITERAL = String.raw`("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')`;

/** Recognises the actions above (and Acrobat's own) in an imported field. */
export function parseFormat(format: string, keystroke: string): FieldFormat | undefined {
  const script = `${format}\n${keystroke}`;
  let match: RegExpExecArray | null;
  if ((match = /AFNumber_(?:Format|Keystroke)\s*\(\s*(\d+)/.exec(script))) return { kind: "number", decimals: Number(match[1]) };
  if ((match = /AFPercent_(?:Format|Keystroke)\s*\(\s*(\d+)/.exec(script))) return { kind: "percent", decimals: Number(match[1]) };
  if (/AFTime_/.test(script)) return { kind: "time" };
  if ((match = new RegExp(String.raw`AFDate_(?:Format|Keystroke)Ex\s*\(\s*${LITERAL}`).exec(script))) {
    return { kind: "date", pattern: unquote(match[1]) };
  }
  if (/AFDate_/.test(script)) return { kind: "date", pattern: "mm/dd/yyyy" };
  if ((match = /AFSpecial_(?:Format|Keystroke)\s*\(\s*([0-3])/.exec(script))) {
    const n = Number(match[1]);
    return n === 2 ? { kind: "mask", pattern: PHONE_MASK } : { kind: n === 0 ? "zip" : n === 1 ? "zip4" : "ssn" };
  }
  if ((match = new RegExp(String.raw`AFSpecial_KeystrokeEx\s*\(\s*${LITERAL}`).exec(script))) {
    return { kind: "mask", pattern: unquote(match[1]) };
  }
  if ((match = new RegExp(String.raw`\/\*format:(email|regex)\*\/.*new RegExp\(\s*${LITERAL}`).exec(script))) {
    return match[1] === "email" ? { kind: "email" } : { kind: "regex", pattern: unquote(match[2]) };
  }
  return undefined;
}
