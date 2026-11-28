// Shape outlines shared by the on-screen preview and the PDF output.
import type { ShapeKind } from "./types";

export const SHAPE_LABELS: Record<ShapeKind, string> = {
  rectangle: "Rectangle",
  rounded: "Rounded rectangle",
  ellipse: "Ellipse",
  line: "Line",
  arrow: "Arrow",
  triangle: "Triangle",
  diamond: "Diamond",
  star: "Star",
};

const n = (v: number) => Number(v.toFixed(2));

/** SVG path data in a box of `w` × `h` with a top-left origin, inset by `i`. */
export function shapePath(kind: ShapeKind, w: number, h: number, i = 0): string {
  const l = i;
  const t = i;
  const r = Math.max(i, w - i);
  const b = Math.max(i, h - i);
  const cx = (l + r) / 2;
  const cy = (t + b) / 2;
  const poly = (points: [number, number][]) => `M ${points.map(([x, y]) => `${n(x)} ${n(y)}`).join(" L ")} Z`;
  switch (kind) {
    case "line":
      return `M ${n(l)} ${n(cy)} L ${n(r)} ${n(cy)}`;
    case "arrow": {
      const head = Math.min((r - l) * 0.4, (b - t) * 0.8);
      const shaft = (b - t) * 0.22;
      return poly([
        [l, cy - shaft],
        [r - head, cy - shaft],
        [r - head, t],
        [r, cy],
        [r - head, b],
        [r - head, cy + shaft],
        [l, cy + shaft],
      ]);
    }
    case "triangle":
      return poly([[cx, t], [r, b], [l, b]]);
    case "diamond":
      return poly([[cx, t], [r, cy], [cx, b], [l, cy]]);
    case "star":
      return poly(
        Array.from({ length: 10 }, (_, k) => {
          const angle = (Math.PI * k) / 5 - Math.PI / 2;
          const scale = k % 2 === 0 ? 1 : 0.42;
          return [cx + (Math.cos(angle) * (r - l) * scale) / 2, cy + (Math.sin(angle) * (b - t) * scale) / 2];
        }),
      );
    case "ellipse":
    case "rounded": {
      // Corner radii; an ellipse is the special case of fully rounded corners.
      const rx = kind === "ellipse" ? (r - l) / 2 : Math.min(r - l, b - t) * 0.2;
      const ry = kind === "ellipse" ? (b - t) / 2 : rx;
      const k = 0.5523;
      const c = (a: number, b2: number, c2: number, d: number, e: number, f: number) =>
        `C ${[a, b2, c2, d, e, f].map(n).join(" ")}`;
      return [
        `M ${n(l + rx)} ${n(t)}`,
        `L ${n(r - rx)} ${n(t)}`,
        c(r - rx + rx * k, t, r, t + ry - ry * k, r, t + ry),
        `L ${n(r)} ${n(b - ry)}`,
        c(r, b - ry + ry * k, r - rx + rx * k, b, r - rx, b),
        `L ${n(l + rx)} ${n(b)}`,
        c(l + rx - rx * k, b, l, b - ry + ry * k, l, b - ry),
        `L ${n(l)} ${n(t + ry)}`,
        c(l, t + ry - ry * k, l + rx - rx * k, t, l + rx, t),
        "Z",
      ].join(" ");
    }
    default:
      return poly([[l, t], [r, t], [r, b], [l, b]]);
  }
}

/** Where a picture sits inside its box, following the image-field fitting rules. */
export function fitImage(
  box: { width: number; height: number },
  image: { width: number; height: number },
  { scaleWhen = "always", lockAspect = true }: { scaleWhen?: string; lockAspect?: boolean },
) {
  const bigger = image.width > box.width || image.height > box.height;
  const scale = scaleWhen === "always" || (scaleWhen === "bigger" && bigger) || (scaleWhen === "smaller" && !bigger);
  let { width, height } = image;
  if (scale) {
    if (lockAspect) {
      const k = Math.min(box.width / image.width, box.height / image.height);
      width = image.width * k;
      height = image.height * k;
    } else {
      ({ width, height } = box);
    }
  }
  // Centred; anything larger than the box is clipped by the caller.
  return { x: (box.width - width) / 2, y: (box.height - height) / 2, width, height };
}
