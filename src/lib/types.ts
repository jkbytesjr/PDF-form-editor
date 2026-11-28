export type FieldType =
  | "text"
  | "textarea"
  | "checkbox"
  | "radio"
  | "dropdown"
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
}

export interface LoadedDocument {
  /** Changes every time a document is opened. */
  key: string;
  fileName: string;
  /** The PDF with all editable fields stripped out; used to render and export. */
  bytes: Uint8Array;
  pages: PageGeometry[];
}
