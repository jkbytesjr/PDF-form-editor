// Extracts shapes and text from a PDF.js page for field detection.
import type { PDFPageProxy } from "pdfjs-dist";
import { displaySize, pdfToScreenCoords } from "./coords";
import type { PageDrawing, TextItem } from "./detect";
import type { PageGeometry, Rect } from "./types";

type Matrix = [number, number, number, number, number, number];
type PdfJs = typeof import("pdfjs-dist");

const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

function bounds(m: Matrix, points: [number, number][]): Rect {
  const xs = points.map(([x, y]) => m[0] * x + m[2] * y + m[4]);
  const ys = points.map(([x, y]) => m[1] * x + m[3] * y + m[5]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** Splits PDF.js path data into subpaths: 0 move, 1 line, 2 curve, 3 quad, 4 close. */
function subpaths(data: ArrayLike<number>) {
  const paths: { points: [number, number][]; curved: boolean }[] = [];
  let current: (typeof paths)[number] | undefined;
  for (let i = 0; i < data.length; ) {
    const op = data[i++];
    if (op === 4) continue;
    if (op === 0) paths.push((current = { points: [], curved: false }));
    const count = op === 2 ? 3 : op === 3 ? 2 : 1;
    if (op >= 2 && current) current.curved = true;
    for (let p = 0; p < count; p++, i += 2) current?.points.push([data[i], data[i + 1]]);
  }
  return paths;
}

export async function pageDrawing(pdfjs: PdfJs, page: PDFPageProxy, geometry: PageGeometry): Promise<PageDrawing> {
  const { OPS } = pdfjs;
  const { fnArray, argsArray } = await page.getOperatorList({ annotationMode: pdfjs.AnnotationMode.DISABLE });
  const shapes: Rect[] = [];
  let matrix: Matrix = [1, 0, 0, 1, 0, 0];
  const stack: Matrix[] = [];

  for (let i = 0; i < fnArray.length; i++) {
    const op = fnArray[i];
    const args = argsArray[i];
    if (op === OPS.save) stack.push(matrix);
    else if (op === OPS.restore) matrix = stack.pop() ?? matrix;
    else if (op === OPS.transform) matrix = multiply(matrix, args as Matrix);
    else if (op === OPS.paintFormXObjectBegin) {
      stack.push(matrix);
      if (args[0]) matrix = multiply(matrix, Array.from(args[0] as ArrayLike<number>) as Matrix);
    } else if (op === OPS.paintFormXObjectEnd) matrix = stack.pop() ?? matrix;
    else if (op === OPS.constructPath && args[0] !== OPS.endPath) {
      const data = args[1]?.[0] as ArrayLike<number> | undefined;
      if (!data || shapes.length > 5000) continue;
      for (const { points, curved } of subpaths(data)) {
        if (curved || points.length < 2) continue;
        const box = bounds(matrix, points);
        // Rectangles (four corners) and straight segments only.
        const rectangular = points.every(([x, y], p) => {
          const [nx, ny] = points[(p + 1) % points.length];
          return Math.abs(x - nx) < 0.5 || Math.abs(y - ny) < 0.5;
        });
        if (rectangular) shapes.push(pdfToScreenCoords(box, geometry));
      }
    }
  }

  const texts: TextItem[] = [];
  for (const item of (await page.getTextContent()).items) {
    if (!("str" in item) || !item.str.trim()) continue;
    const [a, b, , , x, y] = item.transform as number[];
    const height = item.height || Math.hypot(a, b);
    // Text running up or down the page makes no sense as a caption.
    const upright = geometry.rotation % 180 === 0 ? Math.abs(b) < Math.abs(a) : Math.abs(a) < Math.abs(b);
    if (!upright) continue;
    const box =
      geometry.rotation % 180 === 0
        ? { x, y: y - height * 0.2, width: item.width, height }
        : { x: x - height, y, width: height, height: item.width };
    texts.push({ ...pdfToScreenCoords(box, geometry), text: item.str });
  }
  return { size: displaySize(geometry), shapes, texts };
}
