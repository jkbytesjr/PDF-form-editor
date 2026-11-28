export type FieldType =
  | "text"
  | "textarea"
  | "checkbox"
  | "radio"
  | "dropdown"
  | "listbox"
  | "signature"
  | "date"
  | "label";

export type FontFamily = "Helvetica" | "Times" | "Courier";
export type TextAlign = "left" | "center" | "right";
export type Rotation = 0 | 90 | 180 | 270;
export type EditorMode = "design" | "fill";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PageGeometry {
  /** Visible box in PDF user space: [x0, y0, x1, y1]. */
  viewBox: [number, number, number, number];
  /** Clockwise display rotation of the page. */
  rotation: Rotation;
}

export type CalculationOp = "SUM" | "PRD" | "AVG" | "MIN" | "MAX";

export interface Calculation {
  op: CalculationOp;
  /** Names of the fields that feed the result. */
  sources: string[];
}

/**
 * x/y/width/height are in "page space": PDF points (72 DPI), top-left origin,
 * relative to the page as displayed (cropped and rotated) at 100% zoom.
 */
export interface FormField extends Rect {
  id: string;
  type: FieldType;
  page: number;
  /** AcroForm field name. Same name + same type means one shared field. */
  name: string;
  /** Text, ISO date, selected option, "on" (checkbox/radio) or PNG data URL. */
  defaultValue: string;
  /** What was entered in Fill mode; undefined means "use the default". */
  value?: string;
  placeholder: string;
  required: boolean;
  readOnly: boolean;
  fontFamily: FontFamily;
  fontSize: number;
  textColor: string;
  borderColor: string | null;
  backgroundColor: string | null;
  align: TextAlign;
  options: string[];
  /** Value submitted by a radio button or checkbox when selected. */
  exportValue: string;
  maxLength?: number;
  /** One character per cell; needs maxLength. */
  comb?: boolean;
  /** List boxes only; the value is then newline separated. */
  multiSelect?: boolean;
  /** Export values parallel to `options`, when they differ from the labels. */
  optionValues?: string[];
  /** The value is computed from other fields. */
  calculation?: Calculation;
  /** Widget reference in the source PDF, for fields that came from it. */
  origin?: string;
}

export interface PdfSource {
  /** The opened PDF (decrypted), still containing its form fields. */
  source: Uint8Array;
  /** The same PDF with the editable fields stripped; used to render and flatten. */
  bytes: Uint8Array;
  pages: PageGeometry[];
  /** The fields exactly as detected, to know what the user changed. */
  imported: FormField[];
  /** Digitally signed: exports append to the file instead of rewriting it. */
  signed: boolean;
}

export interface LoadedDocument extends PdfSource {
  /** Changes every time a document is opened. */
  key: string;
  fileName: string;
  /** Was password protected; such documents are never autosaved. */
  encrypted: boolean;
}
