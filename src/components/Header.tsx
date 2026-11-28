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
  type LucideIcon,
} from "lucide-react";
import { useRef, useState, type RefObject } from "react";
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

/** Icon always; the words only where there is room for them. */
function Action({
  icon: Icon,
  label,
  className = button,
  ...props
}: { icon: LucideIcon; label: string } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" aria-label={label} title={label} className={className} {...props}>
      <Icon size={14} />
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
}

function FileInput({ input, accept, label }: { input: RefObject<HTMLInputElement | null>; accept: string; label: string }) {
  return (
    <input
      ref={input}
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
}

export type Drawer = "fields" | "properties" | null;

export default function Header({ drawer, onDrawer }: { drawer: Drawer; onDrawer: (next: Drawer) => void }) {
  const [answers, setAnswers] = useState(false);
  const [locked, setLocked] = useState(false);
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

  const download = (kind: "interactive" | "flattened") => {
    if (locked) useFormStore.getState().setProtecting(kind);
    else void exportPdf(kind);
  };
  const option = "flex items-center gap-1 whitespace-nowrap text-[11px] text-zinc-500";

  return (
    <header className={`flex flex-wrap items-center gap-x-2 gap-y-2 border-b px-2 py-2 sm:gap-x-4 sm:px-3 ${panel}`}>
      <div className="flex items-center gap-1.5">
        {(["fields", "properties"] as const).map((which) => (
          <button
            key={which}
            type="button"
            className={`${button} lg:hidden`}
            aria-label={which === "fields" ? "Fields and pages" : "Field properties"}
            aria-pressed={drawer === which}
            onClick={() => onDrawer(drawer === which ? null : which)}
          >
            {which === "fields" ? <PanelLeft size={14} /> : <PanelRight size={14} />}
          </button>
        ))}
        {hasDocument && <Action icon={FilePlus2} label="New" onClick={newDocument} />}
        <Action icon={FileUp} label="Upload PDF" onClick={() => pdfInput.current?.click()} />
        <FileInput input={pdfInput} accept="application/pdf,.pdf" label="Upload PDF file" />
      </div>

      <div className="flex rounded-md bg-zinc-100 p-0.5 dark:bg-zinc-800" role="group" aria-label="Mode">
        {(["design", "fill"] as const).map((m) => {
          const Icon = m === "design" ? PenTool : SquarePen;
          const label = m === "design" ? "Design" : "Fill & Preview";
          return (
            <button
              key={m}
              type="button"
              aria-label={label}
              title={label}
              disabled={!hasDocument}
              aria-pressed={mode === m}
              onClick={() => mode !== m && setMode(m)}
              className="flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium text-zinc-500 disabled:opacity-40 aria-pressed:bg-white aria-pressed:text-indigo-600 aria-pressed:shadow dark:aria-pressed:bg-zinc-950 dark:aria-pressed:text-indigo-400"
            >
              <Icon size={13} />
              <span className="hidden sm:inline">{label}</span>
            </button>
          );
        })}
      </div>

      <div className="flex gap-1">
        <button className={button} aria-label="Undo" title="Undo (Ctrl/Cmd+Z)" disabled={!canUndo} onClick={undo}>
          <Undo2 size={14} />
        </button>
        <button className={button} aria-label="Redo" title="Redo (Ctrl/Cmd+Shift+Z)" disabled={!canRedo} onClick={redo}>
          <Redo2 size={14} />
        </button>
      </div>

      <span className="hidden min-w-0 flex-1 truncate text-xs text-zinc-500 sm:block">{fileName}</span>

      <div className="flex flex-wrap items-center gap-1.5">
        <Action icon={FileJson} label="Load JSON" onClick={() => jsonInput.current?.click()} />
        <FileInput input={jsonInput} accept="application/json,.json" label="Load project file" />
        <Action icon={Save} label="Save JSON" disabled={!hasDocument} onClick={() => saveProject(answers)} />
        <label className={option} title="Include what was typed in Fill mode in the JSON">
          <input type="checkbox" checked={answers} onChange={(e) => setAnswers(e.target.checked)} />
          with answers
        </label>
        <Action icon={Stamp} label="Flattened PDF" disabled={!hasDocument} onClick={() => download("flattened")} />
        <Action
          icon={Download}
          label="Fillable PDF"
          className={primaryButton}
          disabled={!hasDocument}
          onClick={() => download("interactive")}
        />
        <label className={option} title="Ask for a password when exporting">
          <input type="checkbox" checked={locked} onChange={(e) => setLocked(e.target.checked)} />
          password
        </label>
        <button className={button} aria-label="Toggle light or dark theme" onClick={toggleTheme}>
          <Sun size={14} className="hidden dark:block" />
          <Moon size={14} className="dark:hidden" />
        </button>
      </div>
    </header>
  );
}
