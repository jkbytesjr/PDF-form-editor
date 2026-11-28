"use client";

import type { PDFDocumentProxy } from "pdfjs-dist";
import { useEffect, useState } from "react";
import { documentOptions, loadPdfJs } from "@/lib/pdfjs";
import type { LoadedDocument } from "@/lib/types";
import { useFormStore } from "@/store/useFormStore";

export function usePdf(document: LoadedDocument | null): PDFDocumentProxy | null {
  const [loaded, setLoaded] = useState<{ key: string; pdf: PDFDocumentProxy } | null>(null);

  useEffect(() => {
    if (!document) return;
    let cancelled = false;
    let destroy: (() => Promise<void>) | undefined;
    (async () => {
      const pdfjs = await loadPdfJs();
      if (cancelled) return;
      const task = pdfjs.getDocument({ ...documentOptions, data: document.bytes.slice() });
      destroy = () => task.destroy();
      const pdf = await task.promise;
      if (!cancelled) setLoaded({ key: document.key, pdf });
    })().catch((error: unknown) => {
      if (!cancelled) useFormStore.getState().notify("error", `Could not display the PDF: ${(error as Error).message}`);
    });
    return () => {
      cancelled = true;
      void destroy?.();
    };
  }, [document]);

  // Never hand out the previous document's proxy while the next one loads.
  return loaded && loaded.key === document?.key ? loaded.pdf : null;
}
