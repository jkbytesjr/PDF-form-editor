// A field appearance that mixes fonts. Form fields name a single font, so text
// spanning several scripts is painted into the widget's appearance directly.
import {
  PDFImage,
  concatTransformationMatrix,
  drawObject,
  PDFDocument,
  PDFName,
  PDFOperator,
  PDFWidgetAnnotation,
  beginText,
  clip,
  endPath,
  endText,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  setFillingRgbColor,
  setFontAndSize,
  setLineWidth,
  setStrokingRgbColor,
  setTextMatrix,
  showText,
  fill,
  stroke,
  lineTo,
  moveTo,
  setDashPattern,
} from "@cantoo/pdf-lib";
import { hexComponents, layoutText } from "./draw";
import type { Fonts } from "./fonts";
import { fitImage } from "./shapes";
import type { FormField, PageGeometry } from "./types";

export async function mixedAppearance(
  doc: PDFDocument,
  fonts: Fonts,
  widget: PDFWidgetAnnotation,
  field: FormField,
  geometry: PageGeometry,
  value: string,
) {
  const { width, height } = field;
  const lines = await layoutText(fonts, field, value);
  const resources: Record<string, unknown> = {};
  const keys = new Map<unknown, string>();
  const operators: PDFOperator[] = [pushGraphicsState()];
  if (field.backgroundColor) {
    operators.push(setFillingRgbColor(...hexComponents(field.backgroundColor)), rectangle(0, 0, width, height), fill());
  }
  if (field.borderColor) {
    const w = field.borderWidth ?? 1;
    const kind = field.borderStyle ?? "solid";
    operators.push(setStrokingRgbColor(...hexComponents(field.borderColor)), setLineWidth(w));
    if (kind === "underline") operators.push(moveTo(0, w / 2), lineTo(width, w / 2), stroke());
    else {
      if (kind === "dashed") operators.push(setDashPattern([3, 2], 0));
      operators.push(rectangle(w / 2, w / 2, width - w, height - w), stroke(), setDashPattern([], 0));
    }
    if (kind === "beveled" || kind === "inset") {
      const [upper, lower] = kind === "beveled" ? [1, 0.5] : [0.5, 1];
      const [a, b, c] = [w + 0.5, width - w - 0.5, height - w - 0.5];
      operators.push(setLineWidth(1));
      operators.push(setStrokingRgbColor(upper, upper, upper), moveTo(a, a), lineTo(a, c), lineTo(b, c), stroke());
      operators.push(setStrokingRgbColor(lower, lower, lower), moveTo(a, a), lineTo(b, a), lineTo(b, c), stroke());
    }
  }
  operators.push(rectangle(1, 1, width - 2, height - 2), clip(), endPath());
  operators.push(setFillingRgbColor(...hexComponents(field.textColor)));
  for (const line of lines) {
    const size = line.size ?? field.fontSize;
    let x = line.x;
    for (const run of line.runs) {
      let key = keys.get(run.font);
      if (!key) {
        key = `M${keys.size}`;
        keys.set(run.font, key);
        resources[key] = run.font.ref;
      }
      operators.push(
        beginText(),
        setFontAndSize(key, size),
        setTextMatrix(1, 0, 0, 1, x, line.y),
        showText(run.font.encodeText(run.text)),
        endText(),
      );
      x += run.font.widthOfTextAtSize(run.text, size);
    }
  }
  operators.push(popGraphicsState());
  setAppearance(doc, widget, field, geometry, operators, { Font: resources });
}

/** An image field's picture, fitted the way its settings ask. */
export function imageAppearance(
  doc: PDFDocument,
  widget: PDFWidgetAnnotation,
  field: FormField,
  geometry: PageGeometry,
  image: PDFImage,
) {
  const at = fitImage(field, image, field);
  const operators = [
    pushGraphicsState(),
    rectangle(0, 0, field.width, field.height),
    clip(),
    endPath(),
    concatTransformationMatrix(at.width, 0, 0, at.height, at.x, at.y),
    drawObject("Im0"),
    popGraphicsState(),
  ];
  setAppearance(doc, widget, field, geometry, operators, { XObject: { Im0: image.ref } });
}

function setAppearance(
  doc: PDFDocument,
  widget: PDFWidgetAnnotation,
  field: FormField,
  geometry: PageGeometry,
  operators: PDFOperator[],
  resources: Record<string, Record<string, unknown>>,
) {
  const { width, height } = field;
  // Turn the upright content to match a rotated page; viewers fit it to Rect.
  const turn = (geometry.rotation * Math.PI) / 180;
  const [cos, sin] = [Math.round(Math.cos(turn)), Math.round(Math.sin(turn))];
  const stream = doc.context.formXObject(operators, {
    BBox: doc.context.obj([0, 0, width, height]),
    Matrix: doc.context.obj([cos, sin, -sin, cos, 0, 0]),
    Resources: doc.context.obj(resources as Record<string, never>),
  });
  widget.dict.set(PDFName.of("AP"), doc.context.obj({ N: doc.context.register(stream) }));
}
