"use client";

import type { PDFDocumentProxy } from "pdfjs-dist";
import { useState } from "react";
import {
  Calendar,
  ChevronDownSquare,
  CircleDot,
  List,
  PenLine,
  ScanSearch,
  SquareCheck,
  TextCursorInput,
  Type,
  WrapText,
  type LucideIcon,
} from "lucide-react";
import { detectFlatFields } from "@/lib/actions";
import { displaySize } from "@/lib/coords";
import { FIELD_LABELS } from "@/lib/fields";
import type { FieldType } from "@/lib/types";
import { useFormStore } from "@/store/useFormStore";
import { FIELD_MIME } from "./PageView";
import PdfCanvas from "./PdfCanvas";
import { heading, panel } from "./ui";

const ICONS: Record<FieldType, LucideIcon> = {
  text: TextCursorInput,
  textarea: WrapText,
  checkbox: SquareCheck,
  radio: CircleDot,
  dropdown: ChevronDownSquare,
  listbox: List,
  signature: PenLine,
  date: Calendar,
  label: Type,
};

const THUMB_WIDTH = 96;

export default function Sidebar({ pdf, className = "" }: { pdf: PDFDocumentProxy | null; className?: string }) {
  const document = useFormStore((s) => s.document);
  const mode = useFormStore((s) => s.mode);
  const activeTool = useFormStore((s) => s.activeTool);
  const setActiveTool = useFormStore((s) => s.setActiveTool);
  const currentPage = useFormStore((s) => s.currentPage);
  const disabled = !document || mode !== "design";
  const [detecting, setDetecting] = useState(false);

  return (
    <aside className={`w-48 shrink-0 flex-col border-r ${panel} ${className}`}>
      <div className="min-h-0 shrink overflow-y-auto p-2">
        <h2 className={`${heading} mb-2 px-1`}>Fields</h2>
        <div className="grid gap-1">
          {(Object.keys(ICONS) as FieldType[]).map((type) => {
            const Icon = ICONS[type];
            return (
              <button
                key={type}
                type="button"
                data-tool={type}
                disabled={disabled}
                draggable={!disabled}
                aria-pressed={activeTool === type}
                onDragStart={(e) => {
                  e.dataTransfer.setData(FIELD_MIME, type);
                  e.dataTransfer.effectAllowed = "copy";
                }}
                onClick={() => setActiveTool(activeTool === type ? null : type)}
                className="flex cursor-grab items-center gap-2 rounded-md border border-transparent px-2 py-1.5 text-left text-xs hover:bg-zinc-100 disabled:cursor-default disabled:opacity-40 aria-pressed:border-indigo-500 aria-pressed:bg-indigo-50 dark:hover:bg-zinc-800 dark:aria-pressed:bg-indigo-950"
              >
                <Icon size={15} className="shrink-0 text-indigo-500" />
                {FIELD_LABELS[type]}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          disabled={disabled || detecting}
          title="Suggest fields from the lines and boxes printed on the pages"
          onClick={async () => {
            setDetecting(true);
            await detectFlatFields();
            setDetecting(false);
          }}
          className="mt-2 flex w-full items-center justify-center gap-2 rounded-md border border-dashed border-indigo-400 px-2 py-1.5 text-xs hover:bg-indigo-50 disabled:opacity-40 dark:hover:bg-indigo-950"
        >
          <ScanSearch size={14} className="text-indigo-500" />
          {detecting ? "Looking…" : "Detect fields"}
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col border-t border-zinc-200 dark:border-zinc-800">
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
