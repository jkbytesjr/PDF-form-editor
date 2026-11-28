// What the toolbar can place. Several tools are presets of the same field type.
import { CARD_MASK, PHONE_MASK } from "./formats";
import type { FieldType, FormField } from "./types";

export interface Tool {
  /** Identifies the toolbar button and seeds the field name. */
  id: string;
  type: FieldType;
  label: string;
  patch?: Partial<FormField>;
}

export const FORM_TOOLS: Tool[] = [
  { id: "text", type: "text", label: "Text field", patch: { placeholder: "Your text here" } },
  { id: "combo", type: "dropdown", label: "Combo box", patch: { editable: true } },
  { id: "dropdown", type: "dropdown", label: "Dropdown" },
  { id: "listbox", type: "listbox", label: "List box" },
  { id: "checkbox", type: "checkbox", label: "Checkbox" },
  { id: "radio", type: "radio", label: "Radio button" },
  { id: "image", type: "image", label: "Image field", patch: { placeholder: "Click to load image" } },
  { id: "signature", type: "signature", label: "Signature" },
  {
    id: "email",
    type: "text",
    label: "Email address",
    patch: { format: { kind: "email" }, placeholder: "user_name@email.com" },
  },
  {
    id: "phone",
    type: "text",
    label: "Phone number",
    patch: { format: { kind: "mask", pattern: PHONE_MASK }, placeholder: PHONE_MASK },
  },
  { id: "date", type: "date", label: "Date and time" },
  { id: "zip", type: "text", label: "ZIP code", patch: { format: { kind: "zip" }, placeholder: "99999" } },
  {
    id: "card",
    type: "text",
    label: "Credit card",
    patch: { format: { kind: "mask", pattern: CARD_MASK }, placeholder: CARD_MASK },
  },
];

export const SYMBOLS = [..."©®™§¶†‡•…€£¥¢°±×÷≠≤≥≈∞√∑πµ½¼¾←→↑↓✓✔✗✘★☆●○■□▲"];
