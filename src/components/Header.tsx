"use client";

import {
  Download,
  FileJson,
  FilePlus2,
  FileUp,
  Moon,
  PanelLeft,
  PanelRight,
  PenTool,
  Redo2,
  Save,
  SquarePen,
  Stamp,
  Sun,
  Undo2,
} from "lucide-react";
import { useRef, useState } from "react";
import { exportPdf, openFile, saveProject } from "@/lib/actions";
import { clearSession } from "@/lib/autosave";
import { useFormStore } from "@/store/useFormStore";
import { button, panel, primaryButton } from "./ui";

function toggleTheme() {
  const dark = document.documentElement.classList.toggle("dark");
  try {
    localStorage.setItem("theme", dark ? "dark" : "light");
  } catch {
    // Storage can be unavailable (private mode); the toggle still works.
  }
}

function newDocument() {
  const { fields, savedFields, closeDocument } = useFormStore.getState();
  if (fields !== savedFields && !window.confirm("Discard unsaved changes to the current form?")) return;
  closeDocument();
  void clearSession();
}

export type Drawer = "fields" | "properties" | null;

export default function Header({ drawer, onDrawer }: { drawer: Drawer; onDrawer: (next: Drawer) => void }) {
  const [answers, setAnswers] = useState(false);
  const hasDocument = useFormStore((s) => !!s.document);
  const fileName = useFormStore((s) => s.document?.fileName);
  const mode = useFormStore((s) => s.mode);
  const setMode = useFormStore((s) => s.setMode);
  const canUndo = useFormStore((s) => s.past.length > 0);
  const canRedo = useFormStore((s) => s.future.length > 0);
  const undo = useFormStore((s) => s.undo);
  const redo = useFormStore((s) => s.redo);
  const pdfInput = useRef<HTMLInputElement>(null);
  const jsonInput = useRef<HTMLInputElement>(null);

  const fileInput = (ref: typeof pdfInput, accept: string, label: string) => (
    <input
      ref={ref}
      type="file"
      accept={accept}
      aria-label={label}
      className="hidden"
      onChange={(e) => {
        const file = e.target.files?.[0];
        if (file) void openFile(file);
        e.target.value = "";
      }}
    />
  );

  return (
    <header className={`flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-3 py-2 ${panel}`}>
      <div className="flex items-center gap-1.5">
        <button
          className={`${button} lg:hidden`}
          aria-label="Fields and pages"
          aria-pressed={drawer === "fields"}
          onClick={() => onDrawer(drawer === "fields" ? null : "fields")}
        >
          <PanelLeft size={14} />
        </button>
        <button
          className={`${button} lg:hidden`}
          aria-label="Field properties"
          aria-pressed={drawer === "properties"}
          onClick={() => onDrawer(drawer === "properties" ? null : "properties")}
        >
          <PanelRight size={14} />
        </button>
        {hasDocument && (
          <button className={button} onClick={newDocument} title="Start over">
            <FilePlus2 size={14} /> New
          </button>
        )}
        <button className={button} onClick={() => pdfInput.current?.click()}>
          <FileUp size={14} /> Upload PDF
        </button>
        {fileInput(pdfInput, "application/pdf,.pdf", "Upload PDF file")}
      </div>

      <div className="flex rounded-md bg-zinc-100 p-0.5 dark:bg-zinc-800" role="group" aria-label="Mode">
        {(["design", "fill"] as const).map((m) => (
          <button
            key={m}
            disabled={!hasDocument}
            aria-pressed={mode === m}
            onClick={() => mode !== m && setMode(m)}
            className="flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium text-zinc-500 disabled:opacity-40 aria-pressed:bg-white aria-pressed:text-indigo-600 aria-pressed:shadow dark:aria-pressed:bg-zinc-950 dark:aria-pressed:text-indigo-400"
          >
            {m === "design" ? <PenTool size={13} /> : <SquarePen size={13} />}
            {m === "design" ? "Design" : "Fill & Preview"}
          </button>
        ))}
      </div>

      <div className="flex gap-1">
        <button className={button} aria-label="Undo" title="Undo (Ctrl/Cmd+Z)" disabled={!canUndo} onClick={undo}>
          <Undo2 size={14} />
        </button>
        <button className={button} aria-label="Redo" title="Redo (Ctrl/Cmd+Shift+Z)" disabled={!canRedo} onClick={redo}>
          <Redo2 size={14} />
        </button>
      </div>

      <span className="min-w-0 flex-1 truncate text-xs text-zinc-500">{fileName}</span>

      <div className="flex flex-wrap items-center gap-1.5">
        <button className={button} onClick={() => jsonInput.current?.click()}>
          <FileJson size={14} /> Load JSON
        </button>
        {fileInput(jsonInput, "application/json,.json", "Load project file")}
        <button className={button} disabled={!hasDocument} onClick={() => saveProject(answers)}>
          <Save size={14} /> Save JSON
        </button>
        <label className="flex items-center gap-1 text-[11px] text-zinc-500" title="Include what was typed in Fill mode">
          <input type="checkbox" checked={answers} onChange={(e) => setAnswers(e.target.checked)} />
          with answers
        </label>
        <button className={button} disabled={!hasDocument} onClick={() => void exportPdf("flattened")}>
          <Stamp size={14} /> Flattened PDF
        </button>
        <button className={primaryButton} disabled={!hasDocument} onClick={() => void exportPdf("interactive")}>
          <Download size={14} /> Fillable PDF
        </button>
        <button className={button} aria-label="Toggle light or dark theme" onClick={toggleTheme}>
          <Sun size={14} className="hidden dark:block" />
          <Moon size={14} className="dark:hidden" />
        </button>
      </div>
    </header>
  );
}
