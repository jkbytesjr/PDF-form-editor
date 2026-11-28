import { PDFDict, PDFDocument, PDFName } from "@cantoo/pdf-lib";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { blankGeometry, createBlankPdf } from "@/lib/blank";
import { exportFlattened, exportInteractive } from "@/lib/export";
import { makeField } from "@/lib/fields";
import { formatDate, formatError, formatScripts, parseDate, parseFormat, DATE_PATTERNS } from "@/lib/formats";
import { ingestPdf } from "@/lib/ingest";
import { safeUrl } from "@/lib/links";
import { insertBlankPage } from "@/lib/pages";
import { parseProject, serializeProject } from "@/lib/project";
import { SHAPE_LABELS } from "@/lib/shapes";
import { FORM_TOOLS, SYMBOLS } from "@/lib/tools";
import type { FieldFormat, FormField, ShapeKind } from "@/lib/types";

const loadFont = async (file: string) => new Uint8Array(await readFile(`public/fonts/${file}`));
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

async function blank(count = 1) {
  const pages = blankGeometry("A4", count);
  const bytes = await createBlankPdf(pages);
  return { source: bytes, bytes, pages, imported: [] as FormField[], signed: false };
}

async function contents(bytes: Uint8Array) {
  const task = pdfjs.getDocument({ data: bytes.slice() });
  const page = await (await task.promise).getPage(1);
  const text = (await page.getTextContent()).items.map((i) => ("str" in i ? i.str : "")).join(" ");
  const annotations = await page.getAnnotations();
  await task.destroy();
  return { text, annotations };
}

const FORMATS: FieldFormat[] = [
  { kind: "number", decimals: 3 },
  { kind: "percent", decimals: 1 },
  { kind: "time" },
  { kind: "zip" },
  { kind: "zip4" },
  { kind: "ssn" },
  { kind: "email" },
  { kind: "mask", pattern: "(999)999-9999" },
  { kind: "regex", pattern: '^a\\d+"$' },
  { kind: "date", pattern: "d mmm yyyy" },
];

describe("input formats", () => {
  it("validates values", () => {
    expect(formatError("user@example.com", { kind: "email" })).toBeNull();
    expect(formatError("user@", { kind: "email" })).toContain("email");
    expect(formatError("(012)345-6789", { kind: "mask", pattern: "(999)999-9999" })).toBeNull();
    expect(formatError("012-345", { kind: "mask", pattern: "(999)999-9999" })).not.toBeNull();
    expect(formatError("1,234.5", { kind: "number" })).toBeNull();
    expect(formatError("12a", { kind: "number" })).not.toBeNull();
    expect(formatError("25:00", { kind: "time" })).not.toBeNull();
    expect(formatError("anything", { kind: "regex", pattern: "(" })).toBeNull();
    expect(formatError("", { kind: "zip" })).toBeNull();
  });

  it("round-trips dates in every pattern", () => {
    for (const pattern of DATE_PATTERNS) {
      expect(parseDate(formatDate("2026-03-04", pattern), pattern)).toBe("2026-03-04");
    }
    expect(parseDate("not a date", "dd/mm/yyyy")).toBe("not a date");
  });

  it.each(FORMATS)("reads back its own $kind actions", (format) => {
    const { F = "", K } = formatScripts(format);
    expect(parseFormat(F, K)).toEqual(format);
  });

  it("cannot be broken out of by a pattern", () => {
    const { K } = formatScripts({ kind: "regex", pattern: '"); app.alert(1); ("' });
    // The whole pattern stays inside one string literal.
    expect(K).toContain(JSON.stringify('"); app.alert(1); ("'));
  });
});

describe("form tools", () => {
  it("exports every toolbar field and detects it again", async () => {
    const fields = FORM_TOOLS.map((tool, i) =>
      makeField(tool.type, { ...tool.patch, name: tool.id, y: 20 + i * 55, ...(tool.type === "image" && { height: 40 }) }),
    );
    const out = await exportInteractive(await blank(), fields, { loadFont });
    expect(out.warnings).toEqual([]);
    const again = await ingestPdf(pdfjs, out.bytes);
    const by = new Map(again.fields.map((f) => [f.name, f]));
    expect(by.get("email")?.format).toEqual({ kind: "email" });
    expect(by.get("phone")?.format).toEqual({ kind: "mask", pattern: "(999)999-9999" });
    expect(by.get("zip")?.format).toEqual({ kind: "zip" });
    expect(by.get("card")?.format).toEqual({ kind: "mask", pattern: "9999-9999-9999-9999" });
    expect(by.get("date")).toMatchObject({ type: "date", format: { kind: "date", pattern: "dd/mm/yyyy" } });
    expect(by.get("combo")).toMatchObject({ type: "dropdown", editable: true });
    expect(by.get("dropdown")?.editable).toBeUndefined();
    expect(by.get("image")).toMatchObject({ type: "image", defaultValue: "" });
  });

  it("keeps field settings, custom combo text and filled pictures", async () => {
    const fields = [
      makeField("text", { name: "t", autoFit: true, scroll: false, borderStyle: "dashed", borderWidth: 3, tip: "Help", value: "x" }),
      makeField("dropdown", { name: "c", y: 40, editable: true, commitOnSelect: true, value: "My own answer" }),
      makeField("image", { name: "i", y: 80, value: PNG, scaleWhen: "never", lockAspect: false }),
      makeField("date", { name: "d", y: 220, value: "2026-03-04" }),
    ];
    const out = await exportInteractive(await blank(), fields);
    const form = (await PDFDocument.load(out.bytes)).getForm();
    expect(form.getTextField("d").getText()).toBe("04/03/2026");
    expect(form.getTextField("t").isScrollable()).toBe(false);
    const border = form.getTextField("t").acroField.getWidgets()[0].dict.lookup(PDFName.of("BS")) as PDFDict;
    expect(String(border.get(PDFName.of("S")))).toBe("/D");

    const by = new Map((await ingestPdf(pdfjs, out.bytes)).fields.map((f) => [f.name, f]));
    expect(by.get("t")).toMatchObject({ autoFit: true, scroll: false, borderStyle: "dashed", borderWidth: 3, placeholder: "Help" });
    expect(by.get("c")).toMatchObject({ editable: true, commitOnSelect: true, defaultValue: "My own answer" });
    expect(by.get("i")).toMatchObject({ type: "image", defaultValue: PNG, scaleWhen: "never", lockAspect: false });
    expect(by.get("d")?.defaultValue).toBe("2026-03-04");
  });

  it("changes the format of an imported field in place", async () => {
    const first = await exportInteractive(await blank(), [makeField("text", { name: "n", format: { kind: "zip" } })]);
    const input = await ingestPdf(pdfjs, first.bytes);
    const next = input.fields.map((f) => ({ ...f, format: { kind: "number" as const, decimals: 2 } }));
    const second = await ingestPdf(pdfjs, (await exportInteractive(input, next)).bytes);
    expect(second.fields[0].format).toEqual({ kind: "number", decimals: 2 });
  });
});

describe("inserted objects", () => {
  const objects = () => [
    makeField("label", { name: "l", x: 40, y: 30, defaultValue: "Heading" }),
    makeField("table", { name: "tb", x: 40, y: 70, rows: 2, columns: 2, cells: ["Item", "Qty", "Pens", "4"] }),
    ...(Object.keys(SHAPE_LABELS) as ShapeKind[]).map((shape, i) =>
      makeField("shape", { name: shape, shape, x: 40 + (i % 4) * 130, y: 200 + Math.floor(i / 4) * 110, backgroundColor: "#fde68a" }),
    ),
    makeField("picture", { name: "p", x: 40, y: 450, defaultValue: PNG }),
    makeField("link", { name: "a", x: 40, y: 600, defaultValue: "Visit", url: "https://example.com/a b" }),
  ];

  it.each([exportInteractive, exportFlattened])("become page content with a working link", async (run) => {
    const out = await run(await blank(), objects(), { loadFont });
    expect(out.warnings).toEqual([]);
    const { text, annotations } = await contents(out.bytes);
    for (const word of ["Heading", "Item", "Qty", "Pens", "Visit"]) expect(text).toContain(word);
    expect(annotations.map((a) => [a.subtype, a.url])).toEqual([["Link", "https://example.com/a%20b"]]);
  });

  it("refuses unsafe link addresses", async () => {
    for (const url of ["javascript:alert(1)", "file:///etc/passwd", "data:text/html,x", "https://"]) {
      expect(safeUrl(url)).toBeNull();
    }
    expect(safeUrl("mailto:a@b.co")).toBe("mailto:a@b.co");
    const out = await exportInteractive(await blank(), [makeField("link", { url: "javascript:alert(1)" })]);
    expect((await contents(out.bytes)).annotations).toEqual([]);
    expect(out.warnings[0]).toContain("not clickable");
  });

  it("draws every toolbar symbol", async () => {
    const out = await exportFlattened(await blank(), [makeField("label", { width: 500, defaultValue: SYMBOLS.join("") })], { loadFont });
    expect(out.warnings).toEqual([]);
  }, 60_000);

  it("survive a template round trip with unsafe values rejected", () => {
    const parsed = parseProject(serializeProject(blankGeometry("A4", 1), objects()));
    expect(parsed.fields.find((f) => f.type === "table")).toMatchObject({ rows: 2, columns: 2, cells: ["Item", "Qty", "Pens", "4"] });
    expect(parsed.fields.find((f) => f.name === "star")?.shape).toBe("star");
    const bad = parseProject(
      serializeProject(blankGeometry("A4", 1), [
        makeField("picture", { defaultValue: "https://example.com/pixel.png" }),
        makeField("table", { rows: 1e9, columns: 1e9 }),
      ]),
    );
    expect(bad.fields[0].defaultValue).toBe("");
    expect(bad.fields[1]).toMatchObject({ rows: 50, columns: 20 });
  });
});

describe("blank pages", () => {
  it("inserts a page and keeps imported fields with their page", async () => {
    const first = await exportInteractive(await blank(2), [
      makeField("text", { name: "one", page: 0, value: "1" }),
      makeField("text", { name: "two", page: 1, value: "2" }),
    ]);
    const input = await ingestPdf(pdfjs, first.bytes);
    const document = { ...input, key: "k", fileName: "f.pdf" };
    const next = await insertBlankPage(document, input.fields, 1, 0);
    expect(next.document.pages).toHaveLength(3);
    expect(next.fields.map((f) => [f.name, f.page])).toEqual([["one", 0], ["two", 2]]);

    // Editing after the insert must still patch the original fields.
    const edited = next.fields.map((f) => (f.name === "two" ? { ...f, value: "changed" } : f));
    const out = await exportInteractive(next.document, edited);
    const again = await ingestPdf(pdfjs, out.bytes);
    expect(again.pages).toHaveLength(3);
    expect(again.fields.map((f) => [f.name, f.page, f.defaultValue])).toEqual([["one", 0, "1"], ["two", 2, "changed"]]);
    expect((await PDFDocument.load(out.bytes)).getForm().getFields()).toHaveLength(2);
  });

  it("refuses to add pages to a signed document", async () => {
    const input = await blank();
    await expect(insertBlankPage({ ...input, signed: true, key: "k", fileName: "f", encrypted: false }, [], 0, 0)).rejects.toThrow(/signed/);
  });
});
