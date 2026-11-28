import type { Rect } from "./types";

export interface Guide {
  axis: "x" | "y";
  position: number;
}

export interface SnapTargets {
  x: number[];
  y: number[];
}

/** Edges and centres of the page and of every stationary field on it. */
export function snapTargets(page: { width: number; height: number }, others: Rect[]): SnapTargets {
  const x = [0, page.width / 2, page.width];
  const y = [0, page.height / 2, page.height];
  for (const r of others) {
    x.push(r.x, r.x + r.width / 2, r.x + r.width);
    y.push(r.y, r.y + r.height / 2, r.y + r.height);
  }
  return { x, y };
}

/** The smallest correction that puts one of `anchors` onto one of `targets`. */
export function bestSnap(anchors: number[], targets: number[], threshold: number) {
  let best: { delta: number; position: number } | null = null;
  for (const anchor of anchors) {
    for (const target of targets) {
      const delta = target - anchor;
      if (Math.abs(delta) <= threshold && (!best || Math.abs(delta) < Math.abs(best.delta))) {
        best = { delta, position: target };
      }
    }
  }
  return best;
}

export function snapMove(box: Rect, targets: SnapTargets, threshold: number) {
  const sx = bestSnap([box.x, box.x + box.width / 2, box.x + box.width], targets.x, threshold);
  const sy = bestSnap([box.y, box.y + box.height / 2, box.y + box.height], targets.y, threshold);
  const guides: Guide[] = [];
  if (sx) guides.push({ axis: "x", position: sx.position });
  if (sy) guides.push({ axis: "y", position: sy.position });
  return { dx: sx?.delta ?? 0, dy: sy?.delta ?? 0, guides };
}

export type Corner = "nw" | "ne" | "sw" | "se";

export const MIN_SIZE = 8;

export function resizeRect(
  start: Rect,
  corner: Corner,
  dx: number,
  dy: number,
  page: { width: number; height: number },
  targets: SnapTargets | null,
  threshold: number,
) {
  const west = corner.includes("w");
  const north = corner.includes("n");
  let ex = (west ? start.x : start.x + start.width) + dx;
  let ey = (north ? start.y : start.y + start.height) + dy;
  const guides: Guide[] = [];
  if (targets) {
    const sx = bestSnap([ex], targets.x, threshold);
    const sy = bestSnap([ey], targets.y, threshold);
    if (sx) {
      ex = sx.position;
      guides.push({ axis: "x", position: sx.position });
    }
    if (sy) {
      ey = sy.position;
      guides.push({ axis: "y", position: sy.position });
    }
  }
  const right = start.x + start.width;
  const bottom = start.y + start.height;
  ex = west
    ? Math.max(0, Math.min(ex, right - MIN_SIZE))
    : Math.min(page.width, Math.max(ex, start.x + MIN_SIZE));
  ey = north
    ? Math.max(0, Math.min(ey, bottom - MIN_SIZE))
    : Math.min(page.height, Math.max(ey, start.y + MIN_SIZE));
  const rect: Rect = {
    x: west ? ex : start.x,
    y: north ? ey : start.y,
    width: west ? right - ex : ex - start.x,
    height: north ? bottom - ey : ey - start.y,
  };
  return { rect, guides };
}
