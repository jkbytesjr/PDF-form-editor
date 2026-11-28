import { PDFDocument, PDFName } from "@cantoo/pdf-lib";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { blankGeometry, createBlankPdf } from "@/lib/blank";
import { exportFlattened, exportInteractive } from "@/lib/export";
import { applyValue, makeField } from "@/lib/fields";
import { ingestPdf } from "@/lib/ingest";
import { parseProject, serializeProject } from "@/lib/project";
import type { FormField, PageGeometry } from "@/lib/types";

// 1x1 PNG with transparency.
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

const sample = (): FormField[] => [
  makeField("text", { name: "full.name", x: 50, y: 50, value: "Ada Lovelace", required: true, fontFamily: "Times", fontSize: 14, textColor: "#1d4ed8", placeholder: "Your name", maxLength: 40 }),
  makeField("textarea", { name: "notes", x: 50, y: 90, defaultValue: "line one\nline two", fontFamily: "Courier" }),
  makeField("checkbox", { name: "agree", x: 50, y: 180, value: "on" }),
  makeField("radio", { name: "plan", x: 50, y: 210, exportValue: "Basic" }),
  makeField("radio", { name: "plan", x: 50, y: 235, exportValue: "Pro", value: "on" }),
  makeField("dropdown", { name: "country", x: 50, y: 260, options: ["ZA", "NZ"], value: "NZ" }),
  makeField("date", { name: "dob", x: 50, y: 300, value: "1815-12-10" }),
  makeField("signature", { name: "sig", x: 50, y: 340, value: PNG }),
  makeField("signature", { name: "sig_empty", x: 250, y: 340, required: true }),
  makeField("label", { name: "title", x: 50, y: 20, defaultValue: "Application" }),
];

const loadFont = async (file: string) => new Uint8Array(await readFile(`public/fonts/${file}`));

async function textOf(bytes: Uint8Array, pageNumber = 1) {
  const standardFontDataUrl = new URL("../node_modules/pdfjs-dist/standard_fonts/", import.meta.url).pathname;
  const task = pdfjs.getDocument({ data: bytes.slice(), standardFontDataUrl: decodeURI(standardFontDataUrl) });
  const page = await (await task.promise).getPage(pageNumber);
  const items = (await page.getTextContent()).items.map((i) => ("str" in i ? i.str : ""));
  const widgets = (await page.getAnnotations()).filter((a) => a.subtype === "Widget");
  await task.destroy();
  return { text: items.join(" ").replace(/\s+/g, " "), widgets };
}

async function setup(pages: PageGeometry[] = blankGeometry("A4", 2)) {
  const bytes = await createBlankPdf(pages);
  return { pages, bytes, input: { source: bytes, bytes, pages, imported: [], signed: false } };
}

const strip = (f: FormField) => ({
  type: f.type,
  name: f.name,
  value: f.value ?? f.defaultValue,
  rect: [f.x, f.y, f.width, f.height].map(Math.round),
});

describe("export pipelines", () => {
  it("creates real AcroForm fields that can be detected again", async () => {
    const { input } = await setup();
    const out = await exportInteractive(input, sample());
    expect(out.warnings).toEqual([]);

    const form = (await PDFDocument.load(out.bytes)).getForm();
    expect(form.getTextField("full.name").getText()).toBe("Ada Lovelace");
    expect(form.getTextField("full.name").isRequired()).toBe(true);
    expect(form.getTextField("notes").isMultiline()).toBe(true);
    expect(form.getCheckBox("agree").isChecked()).toBe(true);
    expect(form.getRadioGroup("plan").getSelected()).toBe("Pro");
    expect(form.getDropdown("country").getSelected()).toEqual(["NZ"]);
    expect(form.getTextField("full.name").acroField.getDefaultAppearance()).toContain("/Times-Roman 14 Tf");

    const again = await ingestPdf(pdfjs, out.bytes);
    const found = Object.fromEntries(again.fields.map((f) => [`${f.name}:${f.exportValue}`, f]));
    const text = found["full.name:Yes"];
    expect(strip(text)).toEqual({ type: "text", name: "full.name", value: "Ada Lovelace", rect: [50, 50, 180, 24] });
    expect(text).toMatchObject({ fontFamily: "Times", fontSize: 14, textColor: "#1d4ed8", maxLength: 40, placeholder: "Your name", required: true });
    expect(found["plan:Pro"].defaultValue).toBe("on");
    expect(found["plan:Basic"].defaultValue).toBe("");
    expect(found["agree:Yes"].defaultValue).toBe("on");
    expect(found["country:Yes"]).toMatchObject({ type: "dropdown", defaultValue: "NZ", options: ["ZA", "NZ"] });
    expect(found["dob:Yes"].type).toBe("date");
    expect(found["sig_empty:Yes"]).toMatchObject({ type: "signature", required: true });
    // Our signature button is recognised again, picture and all.
    expect(found["sig:Yes"]).toMatchObject({ type: "signature", defaultValue: PNG });
    expect((await textOf(again.bytes)).widgets).toEqual([]);

    // Re-exporting an imported document must not collide or duplicate fields.
    const second = await exportInteractive(again, again.fields);
    expect(second.warnings).toEqual([]);
    const names = (await PDFDocument.load(second.bytes)).getForm().getFields().map((f) => f.getName());
    expect(names.sort()).toEqual(["agree", "country", "dob", "full.name", "notes", "plan", "sig", "sig_empty"]);
  });

  it("flattens everything into page content", async () => {
    const { input } = await setup();
    const out = await exportFlattened(input, sample());
    const { text, widgets } = await textOf(out.bytes);
    expect(widgets).toEqual([]);
    for (const expected of ["Application", "Ada Lovelace", "line one", "line two", "NZ", "1815-12-10"]) {
      expect(text).toContain(expected);
    }
    expect((await PDFDocument.load(out.bytes)).catalog.has(PDFName.of("AcroForm"))).toBe(false);
  });

  it("bakes form elements it does not convert when flattening", async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([300, 300]);
    doc.getForm().createButton("push").addToPage("Press", page, { x: 20, y: 20, width: 80, height: 30 });
    const again = await ingestPdf(pdfjs, await doc.save());
    const out = await exportFlattened(again, again.fields);
    expect(out.warnings).toEqual([]);
    expect((await textOf(out.bytes)).widgets).toEqual([]);
    const flat = (await PDFDocument.load(out.bytes)).getPage(0);
    expect(flat.node.Resources()?.toString()).toContain("Baked");
  });

  it.each([90, 180, 270] as const)("places widgets correctly on a %i degree page", async (rotation) => {
    const { input } = await setup([{ viewBox: [0, 0, 595, 842], rotation }]);
    const fields = [makeField("text", { name: "a", x: 40, y: 70, value: "hello" })];
    const out = await exportInteractive(input, fields);
    const again = await ingestPdf(pdfjs, out.bytes);
    expect(again.fields.map(strip)).toEqual(fields.map(strip));
  });

  it("merges same-named fields and renames clashes between types", async () => {
    const { input } = await setup();
    const out = await exportInteractive(input, [
      makeField("text", { name: "x", y: 10 }),
      makeField("text", { name: "x", y: 50, page: 1 }),
      makeField("checkbox", { name: "x", y: 90 }),
    ]);
    const fields = (await PDFDocument.load(out.bytes)).getForm().getFields();
    expect(fields.map((f) => [f.getName(), f.acroField.getWidgets().length])).toEqual([["x", 2], ["x_2", 1]]);
    expect(out.warnings).toHaveLength(1);
  });

  it("embeds fallback fonts for text the standard fonts cannot encode", async () => {
    const { input } = await setup();
    const value = "Zoë Ωλ Привет 漢字 한국 ✅";
    const fields = [makeField("text", { name: "u", value, width: 400 })];

    const flat = await exportFlattened(input, fields, { loadFont });
    expect(flat.warnings).toEqual([]);
    const { text } = await textOf(flat.bytes);
    for (const word of ["Zoë", "Ωλ", "Привет", "漢字", "한국"]) expect(text).toContain(word);

    const fill = await exportInteractive(input, fields, { loadFont });
    // The value is stored verbatim even though one field can only use one font.
    expect((await PDFDocument.load(fill.bytes)).getForm().getTextField("u").getText()).toBe(value);
  }, 60_000);

  it("draws shaped and right-to-left scripts without failing", async () => {
    const { input } = await setup();
    const fields = ["مرحبا 123", "שלום", "สวัสดี", "नमस्ते", "😀"].map((value, i) =>
      makeField("text", { name: `s${i}`, y: 40 * i, value }),
    );
    for (const run of [exportInteractive, exportFlattened]) {
      const out = await run(input, fields, { loadFont });
      expect(out.bytes.length).toBeGreaterThan(1000);
      expect(out.warnings.join()).not.toContain('became "?"');
    }
  }, 60_000);

  it("rejects files that are not PDFs", async () => {
    await expect(ingestPdf(pdfjs, new TextEncoder().encode("nope"))).rejects.toThrow(/could not be read/);
  });
});

describe("project JSON", () => {
  it("round-trips the layout without filled values", () => {
    const pages = blankGeometry("Letter", 1);
    const parsed = parseProject(serializeProject(pages, sample()));
    expect(parsed.pages).toEqual(pages);
    expect(parsed.fields.map((f) => f.name)).toEqual(sample().map((f) => f.name));
    expect(parsed.fields[0].value).toBeUndefined();
    expect(parsed.fields[0].fontFamily).toBe("Times");
  });

  it("rejects foreign JSON and remote signature images", () => {
    expect(() => parseProject("{}")).toThrow();
    expect(() => parseProject("nope")).toThrow();
    const json = serializeProject(blankGeometry("A4", 1), [
      makeField("signature", { defaultValue: "https://example.com/pixel.png" }),
    ]);
    expect(parseProject(json).fields[0].defaultValue).toBe("");
  });
});

describe("values", () => {
  it("lets a new default replace a filled value and keeps radios exclusive", () => {
    const [a, b] = [1, 2].map(() => makeField("radio", { name: "r", value: "" }));
    const filled = applyValue([a, b], a.id, "value", "on");
    const next = applyValue(filled, b.id, "defaultValue", "on");
    expect(next.map((f) => f.value ?? f.defaultValue)).toEqual(["", "on"]);
  });
});
