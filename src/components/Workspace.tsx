"use client";

import type { PDFDocumentProxy } from "pdfjs-dist";
import { Minus, Plus } from "lucide-react";
import { useEffect, useRef } from "react";
import { displaySize } from "@/lib/coords";
import { MAX_ZOOM, MIN_ZOOM, useFormStore } from "@/store/useFormStore";
import NewDocument from "./NewDocument";
import PageView from "./PageView";
import { button } from "./ui";

export default function Workspace({ pdf }: { pdf: PDFDocumentProxy | null }) {
  const document = useFormStore((s) => s.document);
  const zoom = useFormStore((s) => s.zoom);
  const setZoom = useFormStore((s) => s.setZoom);
  const currentPage = useFormStore((s) => s.currentPage);
  const activeTool = useFormStore((s) => s.activeTool);
  const scroller = useRef<HTMLDivElement>(null);

  const onScroll = () => {
    const root = scroller.current;
    if (!root) return;
    const middle = root.getBoundingClientRect().top + root.clientHeight / 3;
    let page = 0;
    for (const element of root.querySelectorAll<HTMLElement>("[data-page]")) {
      if (element.getBoundingClientRect().top <= middle) page = Number(element.dataset.page);
    }
    if (page !== useFormStore.getState().currentPage) useFormStore.getState().setCurrentPage(page);
  };

  // Ctrl/Cmd + wheel (and trackpad pinch) zooms the document, not the browser.
  useEffect(() => {
    const root = scroller.current;
    if (!root) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const state = useFormStore.getState();
      state.setZoom(state.zoom * Math.exp(-Math.max(-25, Math.min(25, e.deltaY)) / 200));
    };
    root.addEventListener("wheel", onWheel, { passive: false });
    return () => root.removeEventListener("wheel", onWheel);
  }, [document]);

  const fitWidth = () => {
    const root = scroller.current;
    const page = document?.pages[currentPage];
    // 48px is the padding around the pages.
    if (root && page) setZoom((root.clientWidth - 48) / displaySize(page).width);
  };

  // Small screens start with the page fitted instead of cut off.
  useEffect(() => {
    const root = scroller.current;
    const page = document?.pages[0];
    if (!root || !page) return;
    const fit = (root.clientWidth - 48) / displaySize(page).width;
    useFormStore.getState().setZoom(Math.min(1, fit));
  }, [document]);

  if (!document) {
    return (
      <main className="flex min-w-0 flex-1 overflow-auto">
        <NewDocument />
      </main>
    );
  }

  return (
    <main className="relative flex min-w-0 flex-1 flex-col">
      {activeTool && (
        <p className="pointer-events-none absolute left-1/2 top-3 z-30 -translate-x-1/2 whitespace-nowrap rounded-full bg-indigo-600 px-3 py-1 text-xs text-white shadow">
          Click or drag on a page to place the {activeTool.label.toLowerCase()}. Esc cancels.
        </p>
      )}
      <div ref={scroller} data-scroller onScroll={onScroll} className="flex-1 overflow-auto">
        <div className="flex w-max min-w-full flex-col gap-6 p-6 pb-20">
          {pdf ? (
            document.pages.map((geometry, i) => (
              <PageView key={`${document.key}-${i}`} pdf={pdf} index={i} geometry={geometry} />
            ))
          ) : (
            <p className="py-20 text-center text-sm text-zinc-500">Loading document…</p>
          )}
        </div>
      </div>
      <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-lg border border-zinc-200 bg-white/95 px-2 py-1 text-xs shadow-lg dark:border-zinc-700 dark:bg-zinc-900/95">
        <span className="hidden tabular-nums text-zinc-500 sm:inline">
          Page {currentPage + 1} / {document.pages.length}
        </span>
        <button className={button} aria-label="Zoom out" disabled={zoom <= MIN_ZOOM} onClick={() => setZoom(zoom - 0.1)}>
          <Minus size={12} />
        </button>
        <input
          type="range"
          aria-label="Zoom"
          min={MIN_ZOOM * 100}
          max={MAX_ZOOM * 100}
          step={5}
          value={Math.round(zoom * 100)}
          onChange={(e) => setZoom(Number(e.target.value) / 100)}
          className="w-16 accent-indigo-600 sm:w-24"
        />
        <button className={button} aria-label="Zoom in" disabled={zoom >= MAX_ZOOM} onClick={() => setZoom(zoom + 0.1)}>
          <Plus size={12} />
        </button>
        <button className={`${button} w-14 tabular-nums`} title="Reset to 100%" onClick={() => setZoom(1)}>
          {Math.round(zoom * 100)}%
        </button>
        <button className={button} onClick={fitWidth}>
          Fit
        </button>
      </div>
    </main>
  );
}
