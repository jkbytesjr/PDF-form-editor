"use client";

import { useEffect, useState, type DragEvent } from "react";
import { openFile } from "@/lib/actions";
import { useFormStore } from "@/store/useFormStore";
import Header from "./Header";
import Inspector from "./Inspector";
import Notices from "./Notices";
import Sidebar from "./Sidebar";
import SignatureModal from "./SignatureModal";
import { usePdf } from "./usePdf";
import { useShortcuts } from "./useShortcuts";
import Workspace from "./Workspace";

const hasFiles = (e: DragEvent) => e.dataTransfer.types.includes("Files");

export default function Editor() {
  const document = useFormStore((s) => s.document);
  const pdf = usePdf(document);
  const [dropping, setDropping] = useState(false);
  useShortcuts();

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      const { fields, savedFields } = useFormStore.getState();
      if (fields !== savedFields) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  return (
    <div
      className="relative flex h-dvh flex-col overflow-hidden bg-zinc-100 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100"
      onDragOver={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        setDropping(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false);
      }}
      onDrop={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        setDropping(false);
        const file = e.dataTransfer.files[0];
        if (file) void openFile(file);
      }}
    >
      <Header />
      <div className="flex min-h-0 flex-1">
        <Sidebar pdf={pdf} />
        <Workspace pdf={pdf} />
        <Inspector />
      </div>
      {dropping && (
        <div className="pointer-events-none absolute inset-2 z-40 grid place-items-center rounded-xl border-4 border-dashed border-indigo-500 bg-indigo-500/10 text-sm font-semibold text-indigo-600">
          Drop to open
        </div>
      )}
      <SignatureModal />
      <Notices />
    </div>
  );
}
