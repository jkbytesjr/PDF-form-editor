"use client";

import { FilePlus2, FileUp } from "lucide-react";
import { useEffect, useState } from "react";
import { newBlankDocument, openFile } from "@/lib/actions";
import { clearSession, loadSession, type Session } from "@/lib/autosave";
import { PAGE_SIZES, type PageSizeName } from "@/lib/blank";
import { useFormStore } from "@/store/useFormStore";
import { button, input, primaryButton } from "./ui";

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
        className={primaryButton}
        onClick={() => useFormStore.getState().openDocument(session.document, session.fields)}
      >
        Restore
      </button>
      <button className={button} onClick={() => void clearSession().then(() => setSession(undefined))}>
        Discard
      </button>
    </div>
  );
}

export default function NewDocument() {
  const [size, setSize] = useState<PageSizeName>("A4");
  const [count, setCount] = useState(1);
  const card =
    "flex flex-col items-center justify-center gap-3 rounded-xl border border-zinc-300 bg-white p-8 text-center dark:border-zinc-700 dark:bg-zinc-900";

  return (
    <div className="m-auto w-full max-w-2xl p-6">
      <h1 className="mb-1 text-center text-xl font-semibold">PDF Form Editor</h1>
      <p className="mb-6 text-center text-sm text-zinc-500">Everything runs in your browser. Files are never uploaded.</p>
      <Restore />
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={`${card} cursor-pointer border-dashed border-2 hover:border-indigo-500`}>
          <FileUp className="text-indigo-500" size={32} />
          <span className="text-sm font-medium">Drop a PDF here, or click to choose</span>
          <span className="text-xs text-zinc-500">Project .json files work too</span>
          <input
            type="file"
            accept="application/pdf,.pdf,application/json,.json"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void openFile(file);
              e.target.value = "";
            }}
          />
        </label>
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
      </div>
    </div>
  );
}
