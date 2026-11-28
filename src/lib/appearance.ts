// A field appearance that mixes fonts. Form fields name a single font, so text
// spanning several scripts is painted into the widget's appearance directly.
import {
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
} from "@cantoo/pdf-lib";
import { hexComponents, layoutText } from "./draw";
import type { Fonts } from "./fonts";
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
    operators.push(
      setStrokingRgbColor(...hexComponents(field.borderColor)),
      setLineWidth(1),
      rectangle(0.5, 0.5, width - 1, height - 1),
      stroke(),
    );
  }
  operators.push(rectangle(1, 1, width - 2, height - 2), clip(), endPath());
  operators.push(setFillingRgbColor(...hexComponents(field.textColor)));
  for (const line of lines) {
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
        setFontAndSize(key, field.fontSize),
        setTextMatrix(1, 0, 0, 1, x, line.y),
        showText(run.font.encodeText(run.text)),
        endText(),
      );
      x += run.font.widthOfTextAtSize(run.text, field.fontSize);
    }
  }
  operators.push(popGraphicsState());

  // Turn the upright content to match a rotated page; viewers fit it to Rect.
  const turn = (geometry.rotation * Math.PI) / 180;
  const [cos, sin] = [Math.round(Math.cos(turn)), Math.round(Math.sin(turn))];
  const stream = doc.context.formXObject(operators, {
    BBox: doc.context.obj([0, 0, width, height]),
    Matrix: doc.context.obj([cos, sin, -sin, cos, 0, 0]),
    Resources: doc.context.obj({ Font: resources as Record<string, never> }),
  });
  widget.dict.set(PDFName.of("AP"), doc.context.obj({ N: doc.context.register(stream) }));
}
