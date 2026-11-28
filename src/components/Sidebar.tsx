"use client";

import type { PDFDocumentProxy } from "pdfjs-dist";
import { displaySize } from "@/lib/coords";
import { useFormStore } from "@/store/useFormStore";
import PdfCanvas from "./PdfCanvas";
import { heading, panel } from "./ui";

const THUMB_WIDTH = 96;

export default function Sidebar({ pdf, className = "" }: { pdf: PDFDocumentProxy | null; className?: string }) {
  const document = useFormStore((s) => s.document);
  const currentPage = useFormStore((s) => s.currentPage);

  return (
    <aside className={`w-36 shrink-0 flex-col border-r ${panel} ${className}`}>
      <div className="flex min-h-0 flex-1 flex-col">
        <h2 className={`${heading} px-3 py-2`}>Pages</h2>
        <div data-scroller className="flex-1 overflow-y-auto px-2 pb-3 pt-1">
          {document &&
            pdf &&
            document.pages.map((page, i) => {
              const size = displaySize(page);
              const scale = THUMB_WIDTH / size.width;
              return (
                <button
                  key={`${document.key}-${i}`}
                  type="button"
                  aria-label={`Go to page ${i + 1}`}
                  aria-current={currentPage === i}
                  onClick={() => {
                    window.document.getElementById(`page-${i}`)?.scrollIntoView({ block: "start" });
                    useFormStore.getState().setCurrentPage(i);
                  }}
                  className="group mx-auto mb-2 flex flex-col items-center gap-1 text-[11px] text-zinc-500"
                >
                  <span
                    className="relative block bg-white ring-1 ring-zinc-300 group-aria-[current=true]:ring-2 group-aria-[current=true]:ring-indigo-500 dark:ring-zinc-700"
                    style={{ width: THUMB_WIDTH, height: size.height * scale }}
                  >
                    <PdfCanvas pdf={pdf} pageIndex={i} scale={scale} />
                  </span>
                  {i + 1}
                </button>
              );
            })}
        </div>
      </div>
    </aside>
  );
}
