"use client";

import {
  Calculator,
  FileJson,
  FileOutput,
  FilePen,
  FilePlus2,
  FileUp,
  Lock,
  PenLine,
  ScanSearch,
  ShieldCheck,
  TextCursorInput,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { newBlankDocument, openFile } from "@/lib/actions";
import { clearSession, loadSession, type Session } from "@/lib/autosave";
import { PAGE_SIZES, type PageSizeName } from "@/lib/blank";
import { useFormStore } from "@/store/useFormStore";
import ThemeToggle from "./ThemeToggle";
import { button, input, primaryButton } from "./ui";

const STEPS = [
  ["Open a document", "Upload a PDF, drop one onto the page, or start with a blank one."],
  ["Add fields", "Pick from the Forms or Insert toolbar, then click or drag on the page."],
  ["Set them up", "Select a field to change its name, format, options and appearance."],
  ["Fill and export", "Try it in Fill & Preview, then download a fillable or flattened PDF."],
];

const FEATURES: [LucideIcon, string, string][] = [
  [TextCursorInput, "All the usual fields", "Text, choices, checkboxes, images, dates, email, phone and more."],
  [PenLine, "Signatures", "Draw with a mouse or finger, or type your name."],
  [ScanSearch, "Detect fields", "Get suggestions for forms that only have printed lines and boxes."],
  [Calculator, "Calculations", "Sums, products, averages, minimums and maximums as you type."],
  [Lock, "Passwords", "Open protected PDFs, and protect what you export."],
  [FileOutput, "Two kinds of export", "Keep it fillable, or flatten it so it cannot be edited."],
];

function Restore() {
  const [session, setSession] = useState<Session>();
  useEffect(() => {
    void loadSession().then(setSession);
  }, []);
  if (!session) return null;
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-indigo-300 bg-indigo-50 p-3 text-xs dark:border-indigo-800 dark:bg-indigo-950">
      <span className="min-w-0 flex-1 break-words">
        Unfinished work on <b>{session.document.fileName}</b> from {new Date(session.savedAt).toLocaleString()}, saved in
        this browser only.
      </span>
      <button
        type="button"
        className={primaryButton}
        onClick={() => useFormStore.getState().openDocument(session.document, session.fields)}
      >
        Restore
      </button>
      <button type="button" className={button} onClick={() => void clearSession().then(() => setSession(undefined))}>
        Discard
      </button>
    </div>
  );
}

const card =
  "flex flex-col items-center justify-center gap-3 rounded-xl border border-zinc-200 bg-white p-6 text-center dark:border-zinc-800 dark:bg-zinc-900";

function FileCard({
  icon: Icon,
  title,
  hint,
  accept,
  label,
}: {
  icon: LucideIcon;
  title: string;
  hint: string;
  accept: string;
  label: string;
}) {
  return (
    <label
      className={`${card} cursor-pointer border-2 border-dashed focus-within:border-indigo-500 hover:border-indigo-500`}
    >
      <Icon className="text-indigo-500" size={32} />
      <span className="text-sm font-medium">{title}</span>
      <span className="text-xs text-zinc-500">{hint}</span>
      <input
        type="file"
        accept={accept}
        aria-label={label}
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void openFile(file);
          e.target.value = "";
        }}
      />
    </label>
  );
}

function BlankCard() {
  const [size, setSize] = useState<PageSizeName>("A4");
  const [count, setCount] = useState(1);
  return (
    <form
      className={card}
      onSubmit={(e) => {
        e.preventDefault();
        void newBlankDocument(size, count);
      }}
    >
      <FilePlus2 className="text-indigo-500" size={32} />
      <span className="text-sm font-medium">Start with a blank document</span>
      <div className="flex gap-2">
        <label className="text-xs text-zinc-500">
          Size
          <select className={input} value={size} onChange={(e) => setSize(e.target.value as PageSizeName)}>
            {Object.keys(PAGE_SIZES).map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
        <label className="text-xs text-zinc-500">
          Pages
          <input
            type="number"
            min={1}
            max={50}
            className={`${input} w-16!`}
            value={count || ""}
            onChange={(e) => setCount(Math.min(50, Math.max(0, Math.floor(Number(e.target.value)))))}
          />
        </label>
      </div>
      <button type="submit" className={primaryButton} disabled={count < 1}>
        Create
      </button>
    </form>
  );
}

export default function Welcome() {
  return (
    <main className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-4xl px-4 py-6 sm:px-6">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2 text-sm font-semibold">
            <FilePen size={18} className="text-indigo-500" /> PDF Form Editor
          </span>
          <ThemeToggle />
        </div>

        <section className="py-10 text-center">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            Welcome. Create, fill and sign PDF forms.
          </h1>
          <p className="mt-3 text-sm text-zinc-500">
            <ShieldCheck size={16} className="mr-1.5 inline-block align-text-bottom text-emerald-500" />
            Everything runs in your browser. Files are never uploaded.
          </p>
        </section>

        <section aria-label="Get started">
          <Restore />
          <div className="grid gap-4 md:grid-cols-3">
            <FileCard
              icon={FileUp}
              title="Drop a PDF here, or click to choose"
              hint="Existing form fields are detected"
              accept="application/pdf,.pdf"
              label="Upload PDF file"
            />
            <BlankCard />
            <FileCard
              icon={FileJson}
              title="Open a saved template"
              hint="A .json file saved from this editor"
              accept="application/json,.json"
              label="Load project file"
            />
          </div>
        </section>

        <section className="mt-12" aria-labelledby="how">
          <h2 id="how" className="mb-4 text-lg font-semibold">
            How to use it
          </h2>
          <ol className="grid gap-4 sm:grid-cols-2 md:grid-cols-4">
            {STEPS.map(([title, text], i) => (
              <li key={title} className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
                <span className="grid h-6 w-6 place-items-center rounded-full bg-indigo-600 text-xs font-semibold text-white">
                  {i + 1}
                </span>
                <h3 className="mt-2 text-sm font-medium">{title}</h3>
                <p className="mt-1 text-xs leading-relaxed text-zinc-500">{text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="mt-12" aria-labelledby="features">
          <h2 id="features" className="mb-4 text-lg font-semibold">
            What you can do
          </h2>
          <ul className="grid gap-4 sm:grid-cols-2 md:grid-cols-3">
            {FEATURES.map(([Icon, title, text]) => (
              <li key={title} className="flex gap-3">
                <Icon size={20} className="mt-0.5 shrink-0 text-indigo-500" />
                <div>
                  <h3 className="text-sm font-medium">{title}</h3>
                  <p className="text-xs leading-relaxed text-zinc-500">{text}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <footer className="mt-12 border-t border-zinc-200 py-4 text-xs text-zinc-500 dark:border-zinc-800">
          Unfinished work is kept in this browser only. Drawn and typed signatures are pictures, not certificate-based
          digital signatures.
        </footer>
      </div>
    </main>
  );
}
