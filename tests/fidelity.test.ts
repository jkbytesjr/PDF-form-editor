// Editing a form made elsewhere must not throw away what we do not understand.
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFString,
  StandardFonts,
} from "@cantoo/pdf-lib";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import { exportInteractive } from "@/lib/export";
import { makeField } from "@/lib/fields";
import { ingestPdf, PasswordError } from "@/lib/ingest";
import type { FormField } from "@/lib/types";

const N = (k: string) => PDFName.of(k);

async function sourceForm({ signed = false } = {}) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([500, 600]);
  doc.addPage([500, 600]);
  await doc.embedFont(StandardFonts.Helvetica);
  const form = doc.getForm();
  const at = (y: number) => ({ x: 40, y, width: 180, height: 22 });

  const total = form.createTextField("order.total");
  total.addToPage(page, at(500));
  total.acroField.dict.set(
    N("AA"),
    doc.context.obj({ C: { S: "JavaScript", JS: PDFString.of('event.value = 1 + 1;') } }),
  );
  doc.getForm().acroForm.dict.set(N("CO"), doc.context.obj([total.ref]));

  const code = form.createTextField("order.code");
  code.setMaxLength(6);
  code.enableCombing();
  code.addToPage(page, at(460));

  const country = form.createDropdown("country");
  country.addToPage(page, at(420));
  country.acroField.setOptions([
    { value: PDFHexString.fromText("ZA"), display: PDFHexString.fromText("South Africa") },
    { value: PDFHexString.fromText("NZ"), display: PDFHexString.fromText("New Zealand") },
  ]);

  const extras = form.createOptionList("extras");
  extras.setOptions(["Gift wrap", "Receipt", "Insurance"]);
  extras.enableMultiselect();
  extras.addToPage(page, { x: 40, y: 330, width: 180, height: 60 });

  const agree = form.createCheckBox("agree");
  agree.addToPage(page, { x: 40, y: 300, width: 16, height: 16 });

  if (signed) {
    const dict = doc.context.obj({ FT: "Sig", T: PDFString.of("seal"), V: { Type: "Sig" } });
    form.acroForm.addField(doc.context.register(dict));
  }
  return doc.save();
}

const edit = (fields: FormField[], name: string, patch: Partial<FormField>) =>
  fields.map((f) => (f.name === name ? { ...f, ...patch } : f));

async function reload(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes);
  return { doc, form: doc.getForm() };
}

const appearances = (doc: PDFDocument) =>
  doc
    .getForm()
    .getFields()
    .map((f) => f.acroField.getWidgets().map((w) => String(w.dict.get(N("AP")))).join());

describe("editing an existing form", () => {
  it("detects list boxes, comb fields and export values", async () => {
    const input = await ingestPdf(pdfjs, await sourceForm());
    const by = Object.fromEntries(input.fields.map((f) => [f.name, f]));
    expect(by["order.code"]).toMatchObject({ comb: true, maxLength: 6 });
    expect(by.country).toMatchObject({
      type: "dropdown",
      options: ["South Africa", "New Zealand"],
      optionValues: ["ZA", "NZ"],
    });
    expect(by.extras).toMatchObject({ type: "listbox", multiSelect: true });
  });

  it("leaves untouched fields exactly as they were", async () => {
    const source = await sourceForm();
    const input = await ingestPdf(pdfjs, source);
    const out = await exportInteractive(input, input.fields);
    const before = await reload(source);
    const after = await reload(out.bytes);
    expect(after.form.getFields().map((f) => f.getName())).toEqual(before.form.getFields().map((f) => f.getName()));
    expect(appearances(after.doc)).toEqual(appearances(before.doc));
  });

  it("keeps scripts, calculation order, comb and export values after edits", async () => {
    const input = await ingestPdf(pdfjs, await sourceForm());
    let fields = edit(input.fields, "order.total", { value: "42", x: 100, required: true });
    fields = edit(fields, "order.code", { value: "AB12" });
    fields = edit(fields, "country", { value: "New Zealand" });
    fields = edit(fields, "extras", { value: "Gift wrap\nInsurance" });
    fields = edit(fields, "agree", { value: "on" });
    const out = await exportInteractive(input, fields);
    const { form, doc } = await reload(out.bytes);

    const total = form.getTextField("order.total");
    expect(total.getText()).toBe("42");
    expect(total.isRequired()).toBe(true);
    expect(total.acroField.dict.has(N("AA"))).toBe(true);
    expect(total.acroField.getWidgets()[0].getRectangle().x).toBeCloseTo(100);
    expect((form.acroForm.dict.lookup(N("CO")) as PDFArray).get(0)).toBe(total.ref);
    expect(form.getTextField("order.code").isCombed()).toBe(true);
    expect(String(form.getDropdown("country").acroField.dict.get(N("V")))).toBe(String(PDFHexString.fromText("NZ")));
    expect(form.getOptionList("extras").getSelected()).toEqual(["Gift wrap", "Insurance"]);
    expect(form.getCheckBox("agree").isChecked()).toBe(true);
    expect(doc.getPageCount()).toBe(2);

    const again = await ingestPdf(pdfjs, out.bytes);
    expect(again.fields.find((f) => f.name === "country")?.defaultValue).toBe("New Zealand");
    expect(again.fields.find((f) => f.name === "extras")?.defaultValue).toBe("Gift wrap\nInsurance");
  });

  it("renames, moves between pages, deletes and adds", async () => {
    const input = await ingestPdf(pdfjs, await sourceForm());
    let fields = edit(input.fields, "order.code", { name: "order.zip" });
    fields = edit(fields, "country", { name: "land", page: 1 });
    fields = edit(fields, "order.total", { name: "grand" });
    fields = fields.filter((f) => f.name !== "agree");
    fields.push(makeField("text", { name: "extra_note", x: 10, y: 10 }));
    const out = await exportInteractive(input, fields);
    const { form, doc } = await reload(out.bytes);
    expect(form.getFields().map((f) => f.getName()).sort()).toEqual(
      ["extra_note", "extras", "grand", "land", "order.zip"].sort(),
    );
    expect(doc.getPage(1).node.Annots()?.size()).toBe(1);
    expect(form.getTextField("grand").acroField.dict.has(N("AA"))).toBe(true);
    expect(out.warnings.join()).toContain("by name");
  });

  it("appends to a signed file instead of rewriting it", async () => {
    const source = await sourceForm({ signed: true });
    const input = await ingestPdf(pdfjs, source);
    expect(input.signed).toBe(true);
    let fields = edit(input.fields, "order.total", { value: "7", name: "sum", x: 200, required: true });
    fields = edit(fields, "agree", { value: "on" });
    fields.push(makeField("text", { name: "late", x: 10, y: 10, value: "added" }));
    const out = await exportInteractive(input, fields.filter((f) => f.name !== "country"));
    expect(Buffer.from(out.bytes.subarray(0, source.length)).equals(Buffer.from(source))).toBe(true);

    // Every kind of change must have made it into the appended section.
    const { form } = await reload(out.bytes);
    expect(form.getTextField("sum").getText()).toBe("7");
    expect(form.getTextField("sum").isRequired()).toBe(true);
    expect(form.getTextField("sum").acroField.getWidgets()[0].getRectangle().x).toBeCloseTo(200);
    expect(form.getCheckBox("agree").isChecked()).toBe(true);
    expect(form.getTextField("late").getText()).toBe("added");
    expect(form.getFieldMaybe("country")).toBeUndefined();
    expect((form.getField("seal").acroField.dict.lookup(N("V")) as PDFDict).has(N("Type"))).toBe(true);
  });

  it("asks for a password and exports an unprotected copy", async () => {
    const doc = await PDFDocument.load(await sourceForm());
    doc.encrypt({ userPassword: "open sesame", ownerPassword: "owner" });
    const locked = await doc.save();
    await expect(ingestPdf(pdfjs, locked)).rejects.toMatchObject({ name: "PasswordError", wrong: false });
    await expect(ingestPdf(pdfjs, locked, {}, "nope")).rejects.toBeInstanceOf(PasswordError);
    const input = await ingestPdf(pdfjs, locked, {}, "open sesame");
    expect(input.encrypted).toBe(true);
    expect(input.fields).toHaveLength(5);
    expect(Buffer.from(input.source).includes("/Encrypt")).toBe(false);
    expect(Buffer.from(input.source).includes("/Standard")).toBe(false);
    const out = await exportInteractive(input, edit(input.fields, "order.total", { value: "9" }));
    expect((await reload(out.bytes)).form.getTextField("order.total").getText()).toBe("9");
  });
});
