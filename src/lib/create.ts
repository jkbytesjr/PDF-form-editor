// Adding new AcroForm fields (or new widgets of existing ones).
import {
  PDFArray,
  PDFButton,
  PDFCheckBox,
  PDFDict,
  PDFDocument,
  PDFDropdown,
  PDFField,
  PDFFont,
  PDFHexString,
  PDFName,
  PDFOptionList,
  PDFPage,
  PDFRadioGroup,
  PDFString,
  PDFTextField,
  PDFWidgetAnnotation,
  TextAlignment,
  degrees,
} from "@cantoo/pdf-lib";
import { imageAppearance, mixedAppearance } from "./appearance";
import { calculationScript } from "./calc";
import { screenToPdfCoords } from "./coords";
import { color, hexComponents } from "./draw";
import { effectiveValue, selectedOptions } from "./fields";
import type { Fonts } from "./fonts";
import { formatDate, formatError, formatScripts } from "./formats";
import type { FormField, PageGeometry, Rect } from "./types";
import { name as key, setChoiceOptions, setChoiceValue, writeSignatureMemo } from "./widgets";

export interface Target {
  doc: PDFDocument;
  fonts: Fonts;
  pages: PageGeometry[];
  /** Returns a free field name based on the wanted one. */
  allocate: (wanted: string) => string;
}

export function widgetPlace(target: Target, f: FormField) {
  const geometry = target.pages[f.page];
  return { geometry, rect: screenToPdfCoords(f, geometry), page: target.doc.getPages()[f.page] };
}

export function setAppearanceString(dict: PDFDict, field: FormField, font: PDFFont) {
  const [r, g, b] = hexComponents(field.textColor).map((n) => +n.toFixed(4));
  const fontName = PDFName.of(font.name).toString();
  dict.set(key("DA"), PDFString.of(`${fontName} ${field.fontSize} Tf ${r} ${g} ${b} rg`));
}

export const alignment = (f: FormField) =>
  f.align === "center" ? TextAlignment.Center : f.align === "right" ? TextAlignment.Right : TextAlignment.Left;

/** Attaches (or removes) the calculation script and its calculation-order entry. */
export function setCalculation(doc: PDFDocument, field: PDFField, f: FormField) {
  const acroForm = doc.getForm().acroForm.dict;
  const dict = field.acroField.dict;
  let actions = dict.lookup(key("AA"));
  if (!(actions instanceof PDFDict)) actions = doc.context.obj({});
  let order = acroForm.lookup(key("CO"));
  if (!(order instanceof PDFArray)) order = doc.context.obj([]);
  const list = order as PDFArray;
  for (let i = list.size() - 1; i >= 0; i--) if (list.get(i) === field.ref) list.remove(i);
  if (f.calculation) {
    (actions as PDFDict).set(
      key("C"),
      doc.context.obj({ S: "JavaScript", JS: PDFHexString.fromText(calculationScript(f.calculation)) }),
    );
    dict.set(key("AA"), actions as PDFDict);
    list.push(field.ref);
  } else {
    (actions as PDFDict).delete(key("C"));
  }
  if (list.size()) acroForm.set(key("CO"), list);
  else acroForm.delete(key("CO"));
}

/** Repaints text widgets whose content spans fonts that one field cannot name. */
export async function paintMixed(target: Target, widgets: [PDFWidgetAnnotation, FormField][]) {
  for (const [widget, f] of widgets) {
    const value = storedText(f);
    if (needsOwnAppearance(f) || (await target.fonts.needsRuns(value, f.fontFamily))) {
      await mixedAppearance(target.doc, target.fonts, widget, f, target.pages[f.page], value);
    }
  }
}

/** The value as stored in the PDF (dates are written in their pattern). */
export function storedText(f: FormField): string {
  const value = effectiveValue(f);
  return f.type === "date" ? formatDate(value, f.format?.pattern) : value;
}

/** All the text a field may have to display, to pick its font. */
export function displayText(f: FormField): string {
  if (f.type === "dropdown" || f.type === "listbox") return [...f.options, effectiveValue(f)].join(" ");
  return storedText(f);
}

/** Attaches or removes the Format and Keystroke actions of a text field. */
export function setFormat(doc: PDFDocument, field: PDFField, f: FormField) {
  const dict = field.acroField.dict;
  let actions = dict.lookup(key("AA"));
  if (!(actions instanceof PDFDict)) actions = doc.context.obj({});
  const scripts: { F?: string; K?: string } = f.format ? formatScripts(f.format) : {};
  for (const entry of ["F", "K"] as const) {
    const js = scripts[entry];
    if (js) (actions as PDFDict).set(key(entry), doc.context.obj({ S: "JavaScript", JS: PDFHexString.fromText(js) }));
    else (actions as PDFDict).delete(key(entry));
  }
  if ((actions as PDFDict).keys().length) dict.set(key("AA"), actions as PDFDict);
  else dict.delete(key("AA"));
}

/** Border weight and style, as viewers use them when they redraw a widget. */
export function setBorder(doc: PDFDocument, widget: PDFWidgetAnnotation, f: FormField) {
  const style = { solid: "S", dashed: "D", beveled: "B", inset: "I", underline: "U" }[f.borderStyle ?? "solid"];
  const bs = doc.context.obj({ W: f.borderColor ? (f.borderWidth ?? 1) : 0, S: style });
  if (f.borderStyle === "dashed") bs.set(key("D"), doc.context.obj([3, 2]));
  widget.dict.set(key("BS"), bs);
}

/** pdf-lib only draws plain solid borders and single fonts; paint the rest ourselves. */
export const needsOwnAppearance = (f: FormField) =>
  !!f.borderColor && ((f.borderStyle ?? "solid") !== "solid" || (f.borderWidth ?? 1) !== 1);

function widgetOptions(f: FormField, rect: Rect, geometry: PageGeometry, font?: PDFFont) {
  // Keys are always present: pdf-lib treats a missing colour as "use a default".
  return {
    ...rect,
    ...(font && { font }),
    rotate: degrees(geometry.rotation),
    textColor: color(f.textColor),
    borderColor: f.borderColor ? color(f.borderColor) : undefined,
    backgroundColor: f.backgroundColor ? color(f.backgroundColor) : undefined,
    borderWidth: f.borderColor ? (f.borderWidth ?? 1) : 0,
  };
}

/** Sets the exact rectangle (pdf-lib's addToPage pads it by the border) and tooltip. */
function settle(field: PDFField, f: FormField, rect: Rect): PDFWidgetAnnotation {
  const widgets = field.acroField.getWidgets();
  const widget = widgets[widgets.length - 1];
  widget.setRectangle(rect);
  const tip = f.tip || f.placeholder;
  if (tip) widget.dict.set(key("TU"), PDFHexString.fromText(tip));
  return widget;
}

function applyFlags(field: PDFField, f: FormField) {
  if (f.required) field.enableRequired();
  if (f.readOnly) field.enableReadOnly();
  const tip = f.tip || f.placeholder;
  if (tip) field.acroField.dict.set(key("TU"), PDFHexString.fromText(tip));
}

/** pdf-lib has no API for creating signature fields, so build the dictionary. */
function addSignatureField(target: Target, page: PDFPage, fieldName: string, rect: Rect, f: FormField) {
  const { doc } = target;
  const dict = doc.context.obj({
    Type: "Annot",
    Subtype: "Widget",
    FT: "Sig",
    Rect: [rect.x, rect.y, rect.x + rect.width, rect.y + rect.height],
    F: 4,
    P: page.ref,
    Ff: (f.readOnly ? 1 : 0) | (f.required ? 2 : 0),
  });
  dict.set(key("T"), PDFHexString.fromText(fieldName));
  if (f.placeholder) dict.set(key("TU"), PDFHexString.fromText(f.placeholder));
  const mk = doc.context.obj({});
  if (f.borderColor) mk.set(key("BC"), doc.context.obj(hexComponents(f.borderColor)));
  if (f.backgroundColor) mk.set(key("BG"), doc.context.obj(hexComponents(f.backgroundColor)));
  dict.set(key("MK"), mk);
  const ref = doc.context.register(dict);
  page.node.addAnnot(ref);
  const acroForm = doc.getForm().acroForm.dict;
  let fields = acroForm.lookup(key("Fields"));
  if (!(fields instanceof PDFArray)) {
    fields = doc.context.obj([]);
    acroForm.set(key("Fields"), fields);
  }
  (fields as PDFArray).push(ref);
}

/**
 * Signature and image fields are buttons carrying a picture. Each remembers
 * what it was, so this editor can reopen it. An empty signature is a real
 * signature field; an empty image field lets viewers pick a file on click.
 */
async function createPictureFields(target: Target, group: FormField[], fieldName: string) {
  const { doc } = target;
  for (const [i, f] of group.entries()) {
    const { page, rect, geometry } = widgetPlace(target, f);
    const value = effectiveValue(f);
    const isImage = f.type === "image";
    const widgetName = i === 0 ? fieldName : target.allocate(fieldName);
    if (!value && !isImage) {
      addSignatureField(target, page, widgetName, rect, f);
      continue;
    }
    const button: PDFButton = doc.getForm().createButton(widgetName);
    const font = await target.fonts.forField("", "Helvetica", f.name);
    const frame = widgetOptions(f, rect, geometry, font);
    button.addToPage("", page, value ? { ...frame, borderColor: undefined, backgroundColor: undefined, borderWidth: 0 } : frame);
    const widget = settle(button, f, rect);
    if (value) {
      const image = await doc.embedPng(value);
      await button.setImage(image);
      if (isImage) imageAppearance(doc, widget, f, geometry, image);
    } else {
      button.updateAppearances(font);
    }
    if (isImage && !f.readOnly) {
      widget.dict.set(key("A"), doc.context.obj({ S: "JavaScript", JS: PDFString.of("event.target.buttonImportIcon();") }));
      if (f.required) button.enableRequired();
    } else {
      button.enableReadOnly();
    }
    const { required, readOnly, borderColor, backgroundColor, textColor, placeholder, name, scaleWhen, lockAspect } = f;
    writeSignatureMemo(doc, widget.dict, {
      kind: isImage ? "image" : "signature",
      defaultValue: value, required, readOnly, borderColor, backgroundColor, textColor, placeholder, name, scaleWhen, lockAspect,
    });
  }
}

/** pdf-lib writes the size it chose; put back 0 so viewers keep auto-fitting. */
export function restoreAutoSize(field: PDFField, pairs: [PDFWidgetAnnotation, FormField][], font: PDFFont) {
  for (const [widget, f] of pairs) {
    if (!f.autoFit) continue;
    setAppearanceString(field.acroField.dict, { ...f, fontSize: 0 }, font);
    setAppearanceString(widget.dict, { ...f, fontSize: 0 }, font);
  }
}

/**
 * Writes one field made of `group`'s widgets. With `existing`, the widgets are
 * added to that field and its value and settings are left alone.
 */
export async function createField(target: Target, group: FormField[], existing?: PDFField) {
  const { doc, fonts } = target;
  const form = doc.getForm();
  const first = group[0];
  const fieldName = existing?.getName() ?? target.allocate(first.name);
  if (!existing && fieldName !== first.name) {
    fonts.warnings.add(`Field "${first.name}" was exported as "${fieldName}" to keep names unique.`);
  }
  if (first.type === "signature" || first.type === "image") return createPictureFields(target, group, fieldName);

  const value = storedText(first);
  const font = await fonts.forField(group.map(displayText).join(" "), first.fontFamily, first.name);

  /** Size 0 asks viewers to fit the text to the box. */
  const sized = (f: FormField) => (f.autoFit ? { ...f, fontSize: 0 } : f);
  if (first.format && formatError(effectiveValue(first), first.type === "date" ? undefined : first.format)) {
    fonts.warnings.add(`"${first.name}" holds a value that does not match its format.`);
  }

  const addWidgets = (field: PDFTextField | PDFDropdown | PDFOptionList) => {
    for (const f of group) {
      const { page, rect, geometry } = widgetPlace(target, f);
      field.addToPage(page, widgetOptions(f, rect, geometry, font));
      const widget = settle(field, f, rect);
      setAppearanceString(widget.dict, sized(f), font);
      setBorder(doc, widget, f);
    }
  };

  switch (first.type) {
    case "text":
    case "textarea":
    case "date": {
      const painted = (field: PDFTextField): [PDFWidgetAnnotation, FormField][] =>
        field.acroField.getWidgets().slice(-group.length).map((w, i) => [w, group[i]]);
      if (existing instanceof PDFTextField) {
        addWidgets(existing);
        existing.updateAppearances(font);
        await paintMixed(target, painted(existing));
        break;
      }
      const input = form.createTextField(fieldName);
      if (first.type === "textarea") input.enableMultiline();
      let text = value.replace(/\r\n?/g, "\n");
      if (first.type !== "textarea") text = text.replace(/\n/g, " ");
      if (first.maxLength) {
        input.setMaxLength(first.maxLength);
        text = text.slice(0, first.maxLength);
        if (first.comb && first.type === "text") input.enableCombing();
      }
      input.setText(text || undefined);
      input.setAlignment(alignment(first));
      addWidgets(input);
      setAppearanceString(input.acroField.dict, sized(first), font);
      applyFlags(input, first);
      if (first.scroll === false) input.disableScrolling();
      if (first.format) setFormat(doc, input, first);
      if (first.calculation) setCalculation(doc, input, first);
      input.updateAppearances(font);
      restoreAutoSize(input, painted(input), font);
      await paintMixed(target, painted(input));
      break;
    }
    case "dropdown":
    case "listbox": {
      if (existing instanceof PDFDropdown || existing instanceof PDFOptionList) {
        addWidgets(existing);
        existing.updateAppearances(font);
        break;
      }
      const choice = first.type === "dropdown" ? form.createDropdown(fieldName) : form.createOptionList(fieldName);
      if (choice instanceof PDFOptionList && first.multiSelect) choice.enableMultiselect();
      choice.setOptions(first.options);
      if (choice instanceof PDFDropdown) {
        if (first.editable) choice.enableEditing();
        if (first.commitOnSelect) choice.enableSelectOnClick();
      }
      addWidgets(choice);
      setAppearanceString(choice.acroField.dict, sized(first), font);
      applyFlags(choice, first);
      const chosen = selectedOptions(value).filter((v) => first.options.includes(v) || !!first.editable);
      // Draw with labels selected, then store the export values.
      if (chosen.length) {
        const labels = chosen.map((c) => PDFHexString.fromText(c));
        choice.acroField.dict.set(key("V"), labels.length === 1 ? labels[0] : doc.context.obj(labels));
      }
      choice.updateAppearances(font);
      setChoiceOptions(doc, choice.acroField.dict, first);
      setChoiceValue(doc, choice.acroField.dict, first, chosen);
      if (choice instanceof PDFDropdown) {
        for (const [i, widget] of choice.acroField.getWidgets().slice(-group.length).entries()) {
          if (needsOwnAppearance(group[i])) {
            await mixedAppearance(doc, fonts, widget, group[i], target.pages[group[i].page], chosen[0] ?? "");
          }
        }
      }
      break;
    }
    case "checkbox": {
      const box = existing instanceof PDFCheckBox ? existing : form.createCheckBox(fieldName);
      for (const f of group) {
        const { page, rect, geometry } = widgetPlace(target, f);
        box.addToPage(page, widgetOptions(f, rect, geometry));
        settle(box, f, rect);
      }
      if (!existing) {
        if (group.some((f) => effectiveValue(f) === "on")) box.check();
        else box.uncheck();
        applyFlags(box, first);
      }
      box.updateAppearances();
      break;
    }
    case "radio": {
      const radio = existing instanceof PDFRadioGroup ? existing : form.createRadioGroup(fieldName);
      const values: string[] = [];
      for (const [i, f] of group.entries()) {
        const option = f.exportValue || `Choice ${i + 1}`;
        values.push(option);
        const { page, rect, geometry } = widgetPlace(target, f);
        radio.addOptionToPage(option, page, widgetOptions(f, rect, geometry));
        settle(radio, f, rect);
      }
      const checked = group.findIndex((f) => effectiveValue(f) === "on");
      if (checked >= 0) radio.select(values[checked]);
      if (!existing) applyFlags(radio, first);
      radio.updateAppearances();
      break;
    }
  }
}

export type { PDFField };
