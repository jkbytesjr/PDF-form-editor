"use client";

import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { useEffect, useRef, useState } from "react";

const MAX_PIXELS = 16_000_000;

interface Props {
  pdf: PDFDocumentProxy;
  pageIndex: number;
  /** CSS pixels per PDF point. */
  scale: number;
}

/** Renders one page at device resolution, only once it is near the viewport. */
export default function PdfCanvas({ pdf, pageIndex, scale }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const observer = new IntersectionObserver(
      ([entry]) => setVisible(entry.isIntersecting),
      { root: canvas.closest("[data-scroller]"), rootMargin: "600px" },
    );
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    // Give memory back for pages far from view; large documents depend on it.
    const canvas = ref.current;
    if (!visible) {
      if (canvas) canvas.width = canvas.height = 0;
      return;
    }
    let cancelled = false;
    let task: RenderTask | undefined;
    (async () => {
      const page = await pdf.getPage(pageIndex + 1);
      if (cancelled) return;
      let ratio = window.devicePixelRatio || 1;
      const base = page.getViewport({ scale });
      ratio = Math.min(ratio, Math.sqrt(MAX_PIXELS / (base.width * base.height)));
      const viewport = page.getViewport({ scale: scale * ratio });
      // Draw off-screen and swap in when done, so zooming never flashes blank.
      const buffer = document.createElement("canvas");
      buffer.width = Math.floor(viewport.width);
      buffer.height = Math.floor(viewport.height);
      task = page.render({ canvas: buffer, viewport });
      await task.promise;
      if (cancelled || !canvas) return;
      canvas.width = buffer.width;
      canvas.height = buffer.height;
      canvas.getContext("2d")?.drawImage(buffer, 0, 0);
      setFailed(false);
    })().catch((error: unknown) => {
      if (cancelled || (error as Error)?.name === "RenderingCancelledException") return;
      console.error(error);
      setFailed(true);
    });
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [pdf, pageIndex, scale, visible]);

  return (
    <>
      <canvas ref={ref} className="absolute inset-0 h-full w-full" />
      {failed && <p className="absolute inset-0 grid place-items-center text-xs text-red-600">Page failed to render</p>}
    </>
  );
}
