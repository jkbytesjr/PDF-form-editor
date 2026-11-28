import { PDFDocument } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";
import { displaySize, pdfToScreenCoords, screenToPdfCoords, viewToPdfMatrix } from "@/lib/coords";
import type { PageGeometry, Rotation } from "@/lib/types";

const rotations: Rotation[] = [0, 90, 180, 270];
const page = (rotation: Rotation): PageGeometry => ({ viewBox: [10, 20, 610, 820], rotation });
const rect = { x: 40, y: 60, width: 100, height: 30 };

describe("coordinate conversion", () => {
  it("flips the origin and undoes zoom on an upright page", () => {
    const a4: PageGeometry = { viewBox: [0, 0, 595, 842], rotation: 0 };
    expect(screenToPdfCoords({ x: 100, y: 200, width: 300, height: 40 }, a4, 2)).toEqual({
      x: 50,
      y: 722,
      width: 150,
      height: 20,
    });
  });

  it.each(rotations)("round-trips at rotation %i", (rotation) => {
    for (const zoom of [0.5, 1, 1.37, 2]) {
      const back = pdfToScreenCoords(screenToPdfCoords(rect, page(rotation), zoom), page(rotation), zoom);
      for (const key of ["x", "y", "width", "height"] as const) expect(back[key]).toBeCloseTo(rect[key], 6);
    }
  });

  // PDF.js is what draws the page, so our mapping must agree with its viewport.
  it.each(rotations)("matches the PDF.js viewport at rotation %i", async (rotation) => {
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const doc = await PDFDocument.create();
    const p = doc.addPage([600, 800]);
    p.setMediaBox(10, 20, 600, 800);
    p.node.set(doc.context.obj("Rotate"), doc.context.obj(rotation));
    const task = pdfjs.getDocument({ data: await doc.save() });
    const loaded = await (await task.promise).getPage(1);
    const viewport = loaded.getViewport({ scale: 1.5 });
    const geometry = page(rotation);
    expect(displaySize(geometry).width * 1.5).toBeCloseTo(viewport.width);

    const pdfRect = screenToPdfCoords(rect, geometry, 1.5);
    const [ax, ay] = viewport.convertToViewportPoint(pdfRect.x, pdfRect.y);
    const [bx, by] = viewport.convertToViewportPoint(pdfRect.x + pdfRect.width, pdfRect.y + pdfRect.height);
    expect(Math.min(ax, bx)).toBeCloseTo(rect.x);
    expect(Math.min(ay, by)).toBeCloseTo(rect.y);
    expect(Math.abs(bx - ax)).toBeCloseTo(rect.width);

    // The drawing matrix maps view space (bottom-left origin) the same way.
    const [a, b, c, d, e, f] = viewToPdfMatrix(geometry);
    const [vx, vy] = [30, 40];
    const [sx, sy] = viewport.convertToViewportPoint(a * vx + c * vy + e, b * vx + d * vy + f);
    expect(sx / 1.5).toBeCloseTo(vx);
    expect(sy / 1.5).toBeCloseTo(displaySize(geometry).height - vy);
    await task.destroy();
  });
});
