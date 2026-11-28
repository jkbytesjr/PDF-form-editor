import { PDFDocument } from "@cantoo/pdf-lib";
import type { PageGeometry } from "./types";

export const PAGE_SIZES = {
  A4: [595.28, 841.89],
  Letter: [612, 792],
} as const;

export type PageSizeName = keyof typeof PAGE_SIZES;

export function blankGeometry(size: PageSizeName, count: number): PageGeometry[] {
  const [width, height] = PAGE_SIZES[size];
  return Array.from({ length: count }, () => ({ viewBox: [0, 0, width, height], rotation: 0 }));
}

export async function createBlankPdf(pages: PageGeometry[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (const { viewBox, rotation } of pages) {
    const [x0, y0, x1, y1] = viewBox;
    const page = doc.addPage([x1 - x0, y1 - y0]);
    page.setMediaBox(x0, y0, x1 - x0, y1 - y0);
    if (rotation) page.node.set(doc.context.obj("Rotate"), doc.context.obj(rotation));
  }
  return doc.save();
}
