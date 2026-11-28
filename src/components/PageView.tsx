"use client";

import type { PDFDocumentProxy } from "pdfjs-dist";
import { memo, useMemo, useState, type DragEvent, type PointerEvent as ReactPointerEvent } from "react";
import { useShallow } from "zustand/react/shallow";
import { clampRect, displaySize } from "@/lib/coords";
import { FIELD_LABELS } from "@/lib/fields";
import { resizeRect, snapMove, snapTargets, type Corner, type Guide } from "@/lib/snapping";
import type { FieldType, FormField, PageGeometry, Rect } from "@/lib/types";
import { useFormStore } from "@/store/useFormStore";
import FieldContent from "./FieldContent";
import PdfCanvas from "./PdfCanvas";

export const FIELD_MIME = "application/x-form-field";

const SNAP_PX = 6;
const DRAG_PX = 3;
const CORNERS: Corner[] = ["nw", "ne", "sw", "se"];

/** Follows the pointer until release (or cancel), wherever it goes. */
function trackPointer(
  event: ReactPointerEvent,
  onMove: (dx: number, dy: number, e: PointerEvent) => void,
  onEnd: () => void,
) {
  const { pointerId, clientX, clientY } = event;
  let moved = false;
  const move = (e: PointerEvent) => {
    if (e.pointerId !== pointerId) return;
    const dx = e.clientX - clientX;
    const dy = e.clientY - clientY;
    moved ||= Math.hypot(dx, dy) > DRAG_PX;
    if (moved) onMove(dx, dy, e);
  };
  const end = (e: PointerEvent) => {
    if (e.pointerId !== pointerId) return;
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", end);
    window.removeEventListener("pointercancel", end);
    onEnd();
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", end);
  window.addEventListener("pointercancel", end);
}

function boundsOf(rects: Rect[]): Rect {
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  return {
    x,
    y,
    width: Math.max(...rects.map((r) => r.x + r.width)) - x,
    height: Math.max(...rects.map((r) => r.y + r.height)) - y,
  };
}

interface Props {
  pdf: PDFDocumentProxy;
  index: number;
  geometry: PageGeometry;
}

function PageView({ pdf, index, geometry }: Props) {
  const zoom = useFormStore((s) => s.zoom);
  const mode = useFormStore((s) => s.mode);
  const activeTool = useFormStore((s) => s.activeTool);
  const fields = useFormStore(useShallow((s) => s.fields.filter((f) => f.page === index)));
  const selectedIds = useFormStore((s) => s.selectedIds);
  const selected = useMemo(() => new Set(selectedIds), [selectedIds]);
  const [guides, setGuides] = useState<Guide[]>([]);
  const [marquee, setMarquee] = useState<Rect | null>(null);

  const size = displaySize(geometry);
  const design = mode === "design";

  /** Client coordinates to page space. */
  const toPage = (element: HTMLElement, clientX: number, clientY: number) => {
    const bounds = element.getBoundingClientRect();
    return { x: (clientX - bounds.left) / zoom, y: (clientY - bounds.top) / zoom };
  };

  const place = (type: FieldType, element: HTMLElement, clientX: number, clientY: number) => {
    const point = toPage(element, clientX, clientY);
    useFormStore.getState().addField(type, index, point.x, point.y);
  };

  const onBackgroundDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!design || event.button !== 0) return;
    const store = useFormStore.getState();
    const element = event.currentTarget;
    if (store.activeTool) {
      event.preventDefault();
      place(store.activeTool, element, event.clientX, event.clientY);
      return;
    }
    (document.activeElement as HTMLElement | null)?.blur();
    const additive = event.shiftKey || event.metaKey || event.ctrlKey;
    const base = additive ? store.selectedIds : [];
    store.select(base);
    // Touch drags on empty paper should scroll, not draw a selection box.
    if (event.pointerType === "touch") return;
    event.preventDefault();
    const start = toPage(element, event.clientX, event.clientY);
    trackPointer(
      event,
      (_dx, _dy, e) => {
        const now = toPage(element, e.clientX, e.clientY);
        const box = {
          x: Math.min(start.x, now.x),
          y: Math.min(start.y, now.y),
          width: Math.abs(now.x - start.x),
          height: Math.abs(now.y - start.y),
        };
        setMarquee(box);
        const hits = useFormStore
          .getState()
          .fields.filter(
            (f) =>
              f.page === index &&
              f.x < box.x + box.width &&
              f.x + f.width > box.x &&
              f.y < box.y + box.height &&
              f.y + f.height > box.y,
          )
          .map((f) => f.id);
        useFormStore.getState().select([...new Set([...base, ...hits])]);
      },
      () => setMarquee(null),
    );
  };

  const startMove = (event: ReactPointerEvent, field: FormField) => {
    if (!design || event.button !== 0 || useFormStore.getState().activeTool) return;
    event.stopPropagation();
    event.preventDefault();
    (document.activeElement as HTMLElement | null)?.blur();
    const store = useFormStore.getState();
    if (event.shiftKey || event.metaKey || event.ctrlKey) {
      store.toggleSelected(field.id);
      return;
    }
    const wasSelected = store.selectedIds.includes(field.id);
    if (!wasSelected) store.select([field.id]);

    const { fields: all, selectedIds: ids, document: doc } = useFormStore.getState();
    if (!doc) return;
    const moving = all.filter((f) => ids.includes(f.id));
    const onThisPage = moving.filter((f) => f.page === index);
    const bounds = boundsOf(onThisPage);
    const targets = snapTargets(size, all.filter((f) => f.page === index && !ids.includes(f.id)));
    let dragged = false;

    store.beginTransaction();
    trackPointer(
      event,
      (clientDx, clientDy, e) => {
        dragged = true;
        let dx = clientDx / zoom;
        let dy = clientDy / zoom;
        let lines: Guide[] = [];
        if (!e.altKey) {
          const snap = snapMove({ ...bounds, x: bounds.x + dx, y: bounds.y + dy }, targets, SNAP_PX / zoom);
          dx += snap.dx;
          dy += snap.dy;
          lines = snap.guides;
        }
        // Clamp the group as a whole so relative positions survive page edges.
        for (const page of new Set(moving.map((f) => f.page))) {
          const group = boundsOf(moving.filter((f) => f.page === page));
          const limit = displaySize(doc.pages[page]);
          dx = Math.min(Math.max(dx, -group.x), Math.max(-group.x, limit.width - group.x - group.width));
          dy = Math.min(Math.max(dy, -group.y), Math.max(-group.y, limit.height - group.y - group.height));
        }
        setGuides(lines);
        useFormStore
          .getState()
          .setRects(
            new Map(
              moving.map((f) => [
                f.id,
                clampRect({ x: f.x + dx, y: f.y + dy, width: f.width, height: f.height }, doc.pages[f.page]),
              ]),
            ),
          );
      },
      () => {
        setGuides([]);
        useFormStore.getState().endTransaction();
        // A plain click on one member of a multi-selection narrows to it.
        if (!dragged && wasSelected) useFormStore.getState().select([field.id]);
      },
    );
  };

  const startResize = (event: ReactPointerEvent, field: FormField, corner: Corner) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.preventDefault();
    const targets = snapTargets(size, fields.filter((f) => f.id !== field.id));
    useFormStore.getState().beginTransaction();
    trackPointer(
      event,
      (dx, dy, e) => {
        const square = e.shiftKey ? Math.max(Math.abs(dx), Math.abs(dy)) : 0;
        const result = resizeRect(
          field,
          corner,
          (square ? Math.sign(dx || 1) * square : dx) / zoom,
          (square ? Math.sign(dy || 1) * square : dy) / zoom,
          size,
          e.altKey || e.shiftKey ? null : targets,
          SNAP_PX / zoom,
        );
        setGuides(result.guides);
        useFormStore.getState().setRects(new Map([[field.id, result.rect]]));
      },
      () => {
        setGuides([]);
        useFormStore.getState().endTransaction();
      },
    );
  };

  const onDragOver = (event: DragEvent) => {
    if (design && event.dataTransfer.types.includes(FIELD_MIME)) {
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
    }
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    const type = event.dataTransfer.getData(FIELD_MIME) as FieldType;
    if (!design || !type) return;
    event.preventDefault();
    event.stopPropagation();
    place(type, event.currentTarget, event.clientX, event.clientY);
  };

  const px = (n: number) => n * zoom;

  return (
    <div
      id={`page-${index}`}
      data-page={index}
      className={`relative mx-auto shrink-0 select-none bg-white shadow-lg ring-1 ring-black/10 ${
        design && activeTool ? "cursor-crosshair" : ""
      }`}
      style={{ width: px(size.width), height: px(size.height), colorScheme: "light" }}
      onPointerDown={onBackgroundDown}
      onDragOver={onDragOver}
      onDrop={onDrop}
    >
      <PdfCanvas pdf={pdf} pageIndex={index} scale={zoom} />

      {fields.map((field) => {
        const isSelected = design && selected.has(field.id);
        return (
          <div
            key={field.id}
            data-field={field.name}
            data-type={field.type}
            title={design ? `${field.name} (${FIELD_LABELS[field.type]})` : field.placeholder || undefined}
            className={`absolute ${
              design
                ? `touch-none ${activeTool ? "" : "cursor-move"} ${
                    isSelected ? "z-10 outline-2 outline-indigo-600" : "outline-1 outline-dashed outline-indigo-400/70"
                  }`
                : field.required && field.type !== "label"
                  ? "outline-2 outline-red-400/70"
                  : ""
            }`}
            style={{ left: px(field.x), top: px(field.y), width: px(field.width), height: px(field.height) }}
            onPointerDown={(e) => startMove(e, field)}
          >
            <div className={`h-full w-full ${design ? "pointer-events-none" : ""}`}>
              <FieldContent field={field} zoom={zoom} fill={!design} />
            </div>
            {isSelected &&
              selected.size === 1 &&
              CORNERS.map((corner) => (
                <div
                  key={corner}
                  data-handle={corner}
                  className="absolute h-2.5 w-2.5 touch-none rounded-xs border border-indigo-600 bg-white"
                  style={{
                    left: corner.includes("w") ? -5 : undefined,
                    right: corner.includes("e") ? -5 : undefined,
                    top: corner.includes("n") ? -5 : undefined,
                    bottom: corner.includes("s") ? -5 : undefined,
                    cursor: corner === "nw" || corner === "se" ? "nwse-resize" : "nesw-resize",
                  }}
                  onPointerDown={(e) => startResize(e, field, corner)}
                />
              ))}
          </div>
        );
      })}

      {guides.map((g) => (
        <div
          key={`${g.axis}${g.position}`}
          className="pointer-events-none absolute z-20 bg-pink-500"
          style={
            g.axis === "x"
              ? { left: px(g.position), top: 0, bottom: 0, width: 1 }
              : { top: px(g.position), left: 0, right: 0, height: 1 }
          }
        />
      ))}
      {marquee && (
        <div
          className="pointer-events-none absolute z-20 border border-indigo-500 bg-indigo-500/10"
          style={{ left: px(marquee.x), top: px(marquee.y), width: px(marquee.width), height: px(marquee.height) }}
        />
      )}
    </div>
  );
}

export default memo(PageView);
