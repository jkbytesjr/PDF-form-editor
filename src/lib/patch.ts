// Applies edits to fields that came from the source PDF *in place*, so their
// scripts, formatting, export values and other settings survive an export.
import {
  PDFArray,
  PDFCheckBox,
  PDFDict,
  PDFDropdown,
  PDFField,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFOptionList,
  PDFPage,
  PDFRadioGroup,
  PDFRef,
  PDFTextField,
  PDFWidgetAnnotation,
} from "@cantoo/pdf-lib";
import {
  alignment,
  displayText,
  paintMixed,
  restoreAutoSize,
  setAppearanceString,
  needsOwnAppearance,
  setBorder,
  setCalculation,
  setFormat,
  storedText,
  widgetPlace,
  type Target,
} from "./create";
import { hexComponents } from "./draw";
import { effectiveValue, selectedOptions } from "./fields";
import type { FormField } from "./types";
import { deleteField, name as key, refKey, removeAnnot, setChoiceOptions, setChoiceValue } from "./widgets";

interface Located {
  field: PDFField;
  widget: PDFWidgetAnnotation;
  ref: PDFRef;
  page?: PDFPage;
}

interface Pair {
  before: FormField;
  now: FormField;
  at: Located;
}

function locate(target: Target): Map<string, Located> {
  const { doc } = target;
  const onPage = new Map<PDFRef, PDFPage>();
  for (const page of doc.getPages()) {
    const annots = page.node.Annots();
    for (let i = 0; i < (annots?.size() ?? 0); i++) {
      const ref = annots!.get(i);
      if (ref instanceof PDFRef) onPage.set(ref, page);
    }
  }
  const found = new Map<string, Located>();
  for (const field of doc.getForm().getFields()) {
    for (const widget of field.acroField.getWidgets()) {
      const ref = doc.context.getObjectRef(widget.dict);
      if (ref) found.set(refKey(ref), { field, widget, ref, page: onPage.get(ref) });
    }
  }
  return found;
}

const differs = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);
const moved = (a: FormField, b: FormField) =>
  a.page !== b.page || Math.abs(a.x - b.x) > 0.01 || Math.abs(a.y - b.y) > 0.01;
const resized = (a: FormField, b: FormField) =>
  Math.abs(a.width - b.width) > 0.01 || Math.abs(a.height - b.height) > 0.01;
const STYLE = [
  "fontFamily",
  "fontSize",
  "textColor",
  "borderColor",
  "backgroundColor",
  "align",
  "comb",
  "autoFit",
  "borderWidth",
  "borderStyle",
] as const;
const restyled = (a: FormField, b: FormField) => STYLE.some((k) => a[k] !== b[k]);
const hasScripts = (field: PDFField) =>
  field.acroField.dict.has(key("AA")) ||
  field.acroField.getWidgets().some((w) => w.dict.has(key("AA")) || w.dict.has(key("A")));

/** Some edits change a field's identity; those are rebuilt rather than patched. */
function mustRebuild(pairs: Pair[], additions: FormField[]): boolean {
  const { before, at } = pairs[0];
  if (new Set(pairs.map((p) => p.now.name)).size > 1) return true;
  if (before.type === "radio" || before.type === "checkbox") {
    if (pairs.some((p) => p.now.exportValue !== p.before.exportValue)) return true;
    // Adding a radio button needs the Opt array to line up with the widgets.
    if (before.type === "radio" && additions.length && !at.field.acroField.dict.has(key("Opt"))) return true;
  }
  if (before.type === "signature" || before.type === "image") {
    // Anything but a move changes how a signature has to be written.
    return pairs.some((p) => differs({ ...p.before, x: 0, y: 0, page: 0 }, { ...p.now, x: 0, y: 0, page: 0 }));
  }
  return false;
}

/** Renames a field; a hierarchical one is lifted to the root when its parent changes. */
function rename(target: Target, field: PDFField, wanted: string): void {
  const { doc } = target;
  const dict = field.acroField.dict;
  const full = field.getName();
  const prefix = full.slice(0, full.lastIndexOf(".") + 1);
  if (prefix && wanted.startsWith(prefix) && !wanted.slice(prefix.length).includes(".")) {
    dict.set(key("T"), PDFHexString.fromText(wanted.slice(prefix.length)));
    return;
  }
  if (dict.has(key("Parent"))) {
    // Copy what was inherited before cutting the link.
    for (const inherited of ["FT", "Ff", "V", "DV", "DA", "Q", "MaxLen", "Opt"]) {
      let node = dict.lookup(key("Parent"));
      while (!dict.has(key(inherited)) && node instanceof PDFDict) {
        const value = node.get(key(inherited));
        if (value) dict.set(key(inherited), value);
        node = node.lookup(key("Parent"));
      }
    }
    doc.getForm().acroForm.removeField(field.acroField);
    dict.delete(key("Parent"));
    doc.getForm().acroForm.addField(field.ref);
  }
  dict.set(key("T"), PDFHexString.fromText(wanted.replace(/\./g, "_")));
}

function setColors(target: Target, widget: PDFWidgetAnnotation, f: FormField) {
  const { context } = target.doc;
  let mk = widget.dict.lookup(key("MK"));
  if (!(mk instanceof PDFDict)) {
    mk = context.obj({});
    widget.dict.set(key("MK"), mk);
  }
  const dict = mk as PDFDict;
  for (const [entry, value] of [["BC", f.borderColor], ["BG", f.backgroundColor]] as const) {
    if (value) dict.set(key(entry), context.obj(hexComponents(value)));
    else dict.delete(key(entry));
  }
  widget.getOrCreateBorderStyle().setWidth(f.borderColor ? 1 : 0);
}

/** Ticks or unticks without regenerating the original appearance. */
function setToggle(field: PDFCheckBox | PDFRadioGroup, pairs: Pair[]) {
  const on = pairs.find((p) => effectiveValue(p.now) === "on");
  const value = on?.at.widget.getOnValue() ?? PDFName.of("Off");
  field.acroField.dict.set(key("V"), value);
  for (const widget of field.acroField.getWidgets()) {
    widget.setAppearanceState(widget.getOnValue() === value ? value : PDFName.of("Off"));
  }
}

async function update(target: Target, field: PDFField, pairs: Pair[]) {
  const { doc, fonts } = target;
  const dict = field.acroField.dict;
  const first = pairs[0];
  /** The widget the user touched, since linked widgets share field settings. */
  const edited = (test: (p: Pair) => boolean) => pairs.find(test);
  const changed = (k: keyof FormField) => edited((p) => differs(p.before[k], p.now[k]));
  let redraw = false;

  for (const pair of pairs) {
    const { before, now, at } = pair;
    if (moved(before, now) || resized(before, now)) {
      const { rect, page } = widgetPlace(target, now);
      at.widget.setRectangle(rect);
      if (before.page !== now.page) {
        if (at.page) removeAnnot(at.page, at.ref);
        page.node.addAnnot(at.ref);
        at.widget.dict.set(key("P"), page.ref);
      }
    }
    if (resized(before, now) || restyled(before, now)) redraw = true;
    if (before.borderColor !== now.borderColor || before.backgroundColor !== now.backgroundColor) {
      setColors(target, at.widget, now);
    }
    if ((["borderColor", "borderWidth", "borderStyle"] as const).some((k) => before[k] !== now[k])) {
      setBorder(doc, at.widget, now);
    }
  }

  const required = changed("required");
  if (required) field[required.now.required ? "enableRequired" : "disableRequired"]();
  const readOnly = changed("readOnly");
  if (readOnly) field[readOnly.now.readOnly ? "enableReadOnly" : "disableReadOnly"]();
  const tooltip = changed("placeholder") ?? changed("tip");
  if (tooltip) {
    const text = tooltip.now.tip || tooltip.now.placeholder;
    for (const node of [dict, ...pairs.map((p) => p.at.widget.dict)]) {
      if (text) node.set(key("TU"), PDFHexString.fromText(text));
      else node.delete(key("TU"));
    }
  }

  const calculation = changed("calculation");
  if (calculation) setCalculation(doc, field, calculation.now);

  const format = field instanceof PDFTextField ? changed("format") : undefined;
  if (format) setFormat(doc, field, format.now);
  const scroll = field instanceof PDFTextField ? changed("scroll") : undefined;
  if (scroll) (field as PDFTextField)[scroll.now.scroll === false ? "disableScrolling" : "enableScrolling"]();
  const editable = field instanceof PDFDropdown ? changed("editable") : undefined;
  if (editable) (field as PDFDropdown)[editable.now.editable ? "enableEditing" : "disableEditing"]();
  const commit = field instanceof PDFDropdown ? changed("commitOnSelect") : undefined;
  if (commit) (field as PDFDropdown)[commit.now.commitOnSelect ? "enableSelectOnClick" : "disableSelectOnClick"]();

  // A new date pattern rewrites the stored text even if the date is the same.
  const value = edited((p) => storedText(p.before) !== storedText(p.now));
  const fallback = edited((p) => p.before.defaultValue !== p.now.defaultValue);

  if (field instanceof PDFCheckBox || field instanceof PDFRadioGroup) {
    if (value) setToggle(field, pairs);
    if (fallback) {
      const on = pairs.find((p) => p.now.defaultValue === "on");
      dict.set(key("DV"), on?.at.widget.getOnValue() ?? PDFName.of("Off"));
    }
    if (redraw) field.updateAppearances();
    return;
  }

  if (field instanceof PDFTextField) {
    const limit = changed("maxLength");
    if (limit) {
      if (limit.now.maxLength) dict.set(key("MaxLen"), PDFNumber.of(limit.now.maxLength));
      else dict.delete(key("MaxLen"));
      redraw = true;
    }
    const comb = changed("comb");
    if (comb) {
      if (comb.now.comb && comb.now.maxLength) field.enableCombing();
      else field.disableCombing();
    }
    const aligned = changed("align");
    if (aligned) field.setAlignment(alignment(aligned.now));
    if (value) {
      let text = storedText(value.now);
      if (value.now.maxLength) text = text.slice(0, value.now.maxLength);
      // Rich text would override the plain value in some viewers.
      dict.delete(key("RV"));
      if (text) dict.set(key("V"), PDFHexString.fromText(text));
      else dict.delete(key("V"));
      redraw = true;
    }
    if (fallback) dict.set(key("DV"), PDFHexString.fromText(storedText({ ...fallback.now, value: undefined })));
  }

  const isChoice = field instanceof PDFDropdown || field instanceof PDFOptionList;
  const options = changed("options") ?? changed("optionValues");
  if (isChoice) {
    const source = (options ?? first).now;
    const multi = changed("multiSelect");
    if (multi && field instanceof PDFOptionList) {
      field[multi.now.multiSelect ? "enableMultiselect" : "disableMultiselect"]();
    }
    if (options) {
      setChoiceOptions(doc, dict, source);
      redraw = true;
    }
    if (value || options) {
      const chosen = selectedOptions(effectiveValue((value ?? first).now)).filter(
        (v) => source.options.includes(v) || !!source.editable,
      );
      setChoiceValue(doc, dict, source, chosen);
      redraw = true;
    }
    if (fallback) {
      setChoiceValue(doc, dict, source, selectedOptions(fallback.now.defaultValue), "DV");
    }
  }

  if (!redraw || !(field instanceof PDFTextField || isChoice)) return;

  const style = edited((p) => restyled(p.before, p.now))?.now ?? first.now;
  const font = await fonts.forField(pairs.map((p) => displayText(p.now)).join(" "), style.fontFamily, style.name);
  const fontChanged = edited((p) =>
    (["fontFamily", "fontSize", "textColor", "autoFit"] as const).some((k) => p.before[k] !== p.now[k]),
  );
  if (fontChanged) {
    const sized = (f: FormField) => (f.autoFit ? { ...f, fontSize: 0 } : f);
    setAppearanceString(dict, sized(fontChanged.now), font);
    for (const { at, now } of pairs) setAppearanceString(at.widget.dict, sized(now), font);
  }
  const typed = field as PDFTextField | PDFDropdown | PDFOptionList;
  const stored = dict.get(key("V"));
  if (isChoice && stored) {
    // Appearances show V verbatim, so draw with the labels selected.
    const labels = selectedOptions(effectiveValue((value ?? first).now)).map((v) => PDFHexString.fromText(v));
    dict.set(key("V"), labels.length === 1 ? labels[0] : doc.context.obj(labels));
    typed.updateAppearances(font);
    dict.set(key("V"), stored);
  } else {
    typed.updateAppearances(font);
  }
  restoreAutoSize(field, pairs.map(({ at, now }) => [at.widget, now]), font);
  if (field instanceof PDFTextField) {
    // Linked widgets share the value that was just written.
    const text = effectiveValue((value ?? first).now);
    await paintMixed(target, pairs.map(({ at, now }) => [at.widget, { ...now, value: text }]));
  } else if (field instanceof PDFDropdown) {
    for (const { at, now } of pairs) {
      if (needsOwnAppearance(now)) await paintMixed(target, [[at.widget, now]]);
    }
  }
}

export interface PatchResult {
  /** Fields still to be created from scratch. */
  pending: FormField[];
  /** Source fields that stayed, keyed by type and name, to attach new widgets. */
  kept: Map<string, PDFField>;
}

export const groupKey = (f: FormField) => JSON.stringify([f.type, f.name]);

export async function patchSourceFields(
  target: Target,
  imported: FormField[],
  fields: FormField[],
): Promise<PatchResult> {
  const { doc, fonts } = target;
  const located = locate(target);
  const current = new Map<string, FormField>();
  for (const f of fields) if (f.origin && !current.has(f.origin)) current.set(f.origin, f);

  const originals = new Map<PDFField, FormField[]>();
  for (const before of imported) {
    const at = located.get(before.origin!);
    if (at) originals.set(at.field, [...(originals.get(at.field) ?? []), before]);
  }

  const handled = new Set<string>();
  const kept = new Map<string, PDFField>();
  const patches: [PDFField, Pair[]][] = [];

  for (const [field, snapshots] of originals) {
    const pairs: Pair[] = [];
    const removed: Located[] = [];
    for (const before of snapshots) {
      const now = current.get(before.origin!);
      const at = located.get(before.origin!)!;
      if (now && target.pages[now.page] && now.type === before.type) pairs.push({ before, now, at });
      else removed.push(at);
    }
    if (!pairs.length) {
      deleteField(doc, field);
      continue;
    }
    const wanted = pairs[0].now;
    const additions = fields.filter((f) => !f.origin && groupKey(f) === groupKey(wanted));
    if (mustRebuild(pairs, additions)) {
      if (hasScripts(field)) {
        fonts.warnings.add(`"${pairs[0].before.name}" had to be rebuilt, so its scripts were dropped.`);
      }
      deleteField(doc, field);
      continue;
    }
    // Remove deleted buttons from a group, keeping Opt aligned with the widgets.
    for (const at of removed) {
      const index = field.acroField.getWidgets().findIndex((w) => w.dict === at.widget.dict);
      if (index < 0) continue;
      const opt = field.acroField.dict.lookup(key("Opt"));
      if (field instanceof PDFRadioGroup && opt instanceof PDFArray) opt.remove(index);
      field.acroField.removeWidget(index);
      if (at.page) removeAnnot(at.page, at.ref);
      doc.context.delete(at.ref);
    }
    patches.push([field, pairs]);
    for (const pair of pairs) handled.add(pair.now.id);
  }

  // Renames run after deletions, so freed names can be reused.
  for (const [field, pairs] of patches) {
    const { before, now } = pairs[0];
    if (now.name !== before.name) {
      const free = target.allocate(now.name);
      rename(target, field, free);
      if (free !== now.name) fonts.warnings.add(`Field "${now.name}" was exported as "${free}".`);
      if (doc.getForm().acroForm.dict.has(key("CO")) || hasScripts(field)) {
        fonts.warnings.add(`Scripts that refer to "${before.name}" by name may stop working after the rename.`);
      }
    }
    await update(target, field, pairs);
    kept.set(groupKey(now), field);
  }

  return { pending: fields.filter((f) => !handled.has(f.id)), kept };
}
