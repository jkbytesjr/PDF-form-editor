import { PDFArray, PDFDocument, PDFName, StandardFonts, rgb } from "@cantoo/pdf-lib";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { levelsOf, visualOrder } from "@/lib/bidi";
import { blankGeometry, createBlankPdf } from "@/lib/blank";
import { calculationScript, parseCalculation, recalculate } from "@/lib/calc";
import { detectFields, nameFrom } from "@/lib/detect";
import { exportFlattened, exportInteractive } from "@/lib/export";
import { applyValue, makeField } from "@/lib/fields";
import { ingestPdf } from "@/lib/ingest";
import { pageDrawing } from "@/lib/pageDrawing";
import type { FormField, PageGeometry } from "@/lib/types";

const loadFont = async (file: string) => new Uint8Array(await readFile(`public/fonts/${file}`));

async function blank(pages: PageGeometry[] = blankGeometry("A4", 1)) {
  const bytes = await createBlankPdf(pages);
  return { source: bytes, bytes, pages, imported: [], signed: false };
}

describe("calculations", () => {
  it("reads only the standard Acrobat calculation", () => {
    expect(parseCalculation('AFSimple_Calculate("SUM", new Array ("a", "b.c"));')).toEqual({ op: "SUM", sources: ["a", "b.c"] });
    expect(parseCalculation('AFSimple_Calculate("prd", ["x"])')).toEqual({ op: "PRD", sources: ["x"] });
    expect(parseCalculation('event.value = app.alert("no")')).toBeUndefined();
    expect(parseCalculation('AFSimple_Calculate("SUM", ["a"]); app.alert(1)')).toBeUndefined();
    const calc = { op: "AVG" as const, sources: ['odd "name"', "b"] };
    expect(parseCalculation(calculationScript(calc))).toEqual(calc);
  });

  it("updates totals, including totals of totals, only when inputs change", () => {
    const a = makeField("text", { name: "line.a" });
    const b = makeField("text", { name: "line.b" });
    const sum = makeField("text", { name: "sum", calculation: { op: "SUM", sources: ["line"] } });
    const grand = makeField("text", { name: "grand", calculation: { op: "PRD", sources: ["sum", "tax"] } });
    const tax = makeField("text", { name: "tax", defaultValue: "2" });
    const stale = makeField("text", { name: "stale", defaultValue: "99", calculation: { op: "SUM", sources: ["tax"] } });
    let fields: FormField[] = [grand, a, b, sum, tax, stale];
    const type = (f: FormField, value: string) => (fields = recalculate(fields, applyValue(fields, f.id, "value", value)));
    type(a, "1.1");
    type(b, "$2,000.2");
    const value = (name: string) => fields.find((f) => f.name === name)!.value;
    expect(value("sum")).toBe("2001.3");
    expect(value("grand")).toBe("4002.6");
    expect(value("stale")).toBeUndefined();
  });

  it("writes new calculations as Acrobat scripts that are read back", async () => {
    const fields = [
      makeField("text", { name: "a", value: "2" }),
      makeField("text", { name: "total", y: 40, value: "2", calculation: { op: "SUM", sources: ["a"] } }),
    ];
    const out = await exportInteractive(await blank(), fields);
    const doc = await PDFDocument.load(out.bytes);
    expect((doc.getForm().acroForm.dict.lookup(PDFName.of("CO")) as PDFArray).size()).toBe(1);
    const again = await ingestPdf(pdfjs, out.bytes);
    expect(again.fields.find((f) => f.name === "total")?.calculation).toEqual({ op: "SUM", sources: ["a"] });

    // Turning it off removes both the script and the order entry.
    const cleared = again.fields.map((f) => ({ ...f, calculation: undefined }));
    const plain = await PDFDocument.load((await exportInteractive(again, cleared)).bytes);
    expect(plain.getForm().acroForm.dict.has(PDFName.of("CO"))).toBe(false);
  });
});

describe("field detection", () => {
  async function flatForm() {
    const doc = await PDFDocument.create();
    const page = doc.addPage([500, 600]);
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const write = (text: string, x: number, y: number) => page.drawText(text, { x, y, size: 11, font });
    const line = (y: number, from = 150, to = 350) =>
      page.drawLine({ start: { x: from, y }, end: { x: to, y }, thickness: 0.7 });
    const box = (x: number, y: number, width: number, height: number) =>
      page.drawRectangle({ x, y, width, height, borderWidth: 0.7, borderColor: rgb(0, 0, 0) });
    write("APPLICATION FORM", 150, 560);
    line(557, 150, 262); // an underlined heading, not a blank
    line(540, 10, 490); // a separator
    write("Full name:", 60, 500);
    line(498);
    write("Date of birth", 60, 470);
    line(468);
    box(150, 430, 12, 12);
    write("Subscribe", 168, 432);
    write("Comments", 60, 390);
    box(150, 320, 250, 80);
    write("City ______________ Zip ________", 60, 280);
    write("Signature", 60, 240);
    box(150, 225, 200, 32);
    return doc.save();
  }

  it("finds lines, boxes and typed blanks and names them from captions", async () => {
    const task = pdfjs.getDocument({ data: await flatForm() });
    const page = await (await task.promise).getPage(1);
    const drawing = await pageDrawing(pdfjs, page, { viewBox: [0, 0, 500, 600], rotation: 0 });
    const found = detectFields(drawing);
    await task.destroy();
    expect(found.map((f) => [f.type, nameFrom(f.label, f.type)])).toEqual([
      ["text", "full_name"],
      ["date", "date_of_birth"],
      ["checkbox", "subscribe"],
      ["textarea", "comments"],
      ["text", "city"],
      ["text", "zip"],
      ["signature", "signature"],
    ]);
    expect(found[0].x).toBeCloseTo(150, 0);
    expect(found[0].y + found[0].height).toBeCloseTo(600 - 498, 0);
    // Places that already have a field are not suggested again.
    expect(detectFields(drawing, found)).toEqual([]);
  });
});

describe("mixed scripts", () => {
  it("orders runs visually", () => {
    const order = (text: string) => {
      const levels = levelsOf(text);
      const runs: { text: string; level: number; key: null }[] = [];
      [...text].forEach((ch, i) => {
        const last = runs[runs.length - 1];
        if (last?.level === levels[i]) last.text += ch;
        else runs.push({ text: ch, level: levels[i], key: null });
      });
      return visualOrder(runs).map((r) => r.text);
    };
    expect(order("abc שלום def")).toEqual(["abc ", "שלום", " def"]);
    // In a right-to-left line the number sits left of the words that precede it.
    expect(order("שלום 12")).toEqual(["12", "שלום "]);
  });

  it("paints one field with several fonts and keeps the value", async () => {
    const value = "한국어 مرحبا abc";
    const field = makeField("text", { name: "m", width: 300, value });
    for (const rotation of [0, 90] as const) {
      const input = await blank([{ viewBox: [0, 0, 595, 842], rotation }]);
      const out = await exportInteractive(input, [field], { loadFont });
      const doc = await PDFDocument.load(out.bytes);
      const text = doc.getForm().getTextField("m");
      expect(text.getText()).toBe(value);
      const appearance = text.acroField.getWidgets()[0].getNormalAppearance();
      expect(String(doc.context.lookup(appearance as never))).toContain("/M2");
    }
  }, 60_000);
});

describe("password protected export", () => {
  it.each([exportInteractive, exportFlattened])("needs the password to reopen", async (run) => {
    const out = await run(await blank(), [makeField("text", { name: "a", value: "x" })], { password: "s3cret" });
    await expect(ingestPdf(pdfjs, out.bytes)).rejects.toMatchObject({ name: "PasswordError" });
    expect((await ingestPdf(pdfjs, out.bytes, {}, "s3cret")).pages).toHaveLength(1);
  });
});
