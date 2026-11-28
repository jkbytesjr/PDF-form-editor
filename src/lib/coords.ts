import type { PageGeometry, Rect } from "./types";

/** Size of the page as displayed at 100% zoom (rotation applied). */
export function displaySize(page: PageGeometry): { width: number; height: number } {
  const [x0, y0, x1, y1] = page.viewBox;
  const w = x1 - x0;
  const h = y1 - y0;
  return page.rotation % 180 === 0 ? { width: w, height: h } : { width: h, height: w };
}

/** Screen point (top-left origin, zoomed) to PDF user space (bottom-left origin). */
function screenPointToPdf(sx: number, sy: number, page: PageGeometry, zoom: number): [number, number] {
  const [x0, y0, x1, y1] = page.viewBox;
  const u = sx / zoom;
  const v = sy / zoom;
  switch (page.rotation) {
    case 90:
      return [x0 + v, y0 + u];
    case 180:
      return [x1 - u, y0 + v];
    case 270:
      return [x1 - v, y1 - u];
    default:
      return [x0 + u, y1 - v];
  }
}

function pdfPointToScreen(px: number, py: number, page: PageGeometry, zoom: number): [number, number] {
  const [x0, y0, x1, y1] = page.viewBox;
  switch (page.rotation) {
    case 90:
      return [(py - y0) * zoom, (px - x0) * zoom];
    case 180:
      return [(x1 - px) * zoom, (py - y0) * zoom];
    case 270:
      return [(y1 - py) * zoom, (x1 - px) * zoom];
    default:
      return [(px - x0) * zoom, (y1 - py) * zoom];
  }
}

function boundingRect([ax, ay]: [number, number], [bx, by]: [number, number]): Rect {
  return { x: Math.min(ax, bx), y: Math.min(ay, by), width: Math.abs(bx - ax), height: Math.abs(by - ay) };
}

/** Screen rect to PDF rect, where x/y is the rect's lower-left corner. */
export function screenToPdfCoords(rect: Rect, page: PageGeometry, zoom = 1): Rect {
  return boundingRect(
    screenPointToPdf(rect.x, rect.y, page, zoom),
    screenPointToPdf(rect.x + rect.width, rect.y + rect.height, page, zoom),
  );
}

/** PDF rect (lower-left x/y) to a screen rect (top-left x/y). */
export function pdfToScreenCoords(rect: Rect, page: PageGeometry, zoom = 1): Rect {
  return boundingRect(
    pdfPointToScreen(rect.x, rect.y, page, zoom),
    pdfPointToScreen(rect.x + rect.width, rect.y + rect.height, page, zoom),
  );
}

/**
 * Transformation matrix [a b c d e f] from "view space" (display orientation,
 * bottom-left origin, in points) to PDF user space. Drawing under this matrix
 * lets content come out upright on rotated or cropped pages.
 */
export function viewToPdfMatrix(page: PageGeometry): [number, number, number, number, number, number] {
  const { height } = displaySize(page);
  const [ox, oy] = screenPointToPdf(0, height, page, 1);
  const [ux, uy] = screenPointToPdf(1, height, page, 1);
  const [vx, vy] = screenPointToPdf(0, height - 1, page, 1);
  return [ux - ox, uy - oy, vx - ox, vy - oy, ox, oy];
}

export function clampRect(rect: Rect, page: PageGeometry): Rect {
  const size = displaySize(page);
  const width = Math.min(rect.width, size.width);
  const height = Math.min(rect.height, size.height);
  return {
    width,
    height,
    x: Math.min(Math.max(rect.x, 0), size.width - width),
    y: Math.min(Math.max(rect.y, 0), size.height - height),
  };
}
