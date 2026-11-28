"use client";

import { useEffect, useState, type DragEvent } from "react";
import { openFile } from "@/lib/actions";
import { useFormStore } from "@/store/useFormStore";
import Header, { type Drawer } from "./Header";
import Inspector from "./Inspector";
import Notices from "./Notices";
import Ribbon from "./Ribbon";
import PasswordDialog from "./PasswordDialog";
import Sidebar from "./Sidebar";
import SignatureModal from "./SignatureModal";
import { useAutosave } from "./useAutosave";
import { usePdf } from "./usePdf";
import { useShortcuts } from "./useShortcuts";
import Welcome from "./Welcome";
import Workspace from "./Workspace";

const hasFiles = (e: DragEvent) => e.dataTransfer.types.includes("Files");

export default function Editor() {
  const document = useFormStore((s) => s.document);
  const pdf = usePdf(document);
  const [dropping, setDropping] = useState(false);
  useShortcuts();
  useAutosave();
  // On narrow screens the side panels open over the page, one at a time.
  const [drawer, setDrawer] = useState<Drawer>(null);
  const side = (which: Drawer) =>
    `${drawer === which ? "flex absolute inset-y-0 z-40 shadow-2xl" : "hidden"} lg:static lg:flex lg:shadow-none`;

  // Choosing a field type means the next tap should land on the page.
  useEffect(
    () =>
      useFormStore.subscribe((state, previous) => {
        if (state.activeTool && state.activeTool !== previous.activeTool) setDrawer(null);
      }),
    [],
  );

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
      {document ? (
        <>
          <Header drawer={drawer} onDrawer={setDrawer} />
          <Ribbon />
          <div className="relative flex min-h-0 flex-1">
            <Sidebar pdf={pdf} className={`left-0 ${side("fields")}`} />
            <Workspace pdf={pdf} />
            <Inspector className={`right-0 ${side("properties")} lg:block`} />
          </div>
        </>
      ) : (
        <Welcome />
      )}
      {dropping && (
        <div className="pointer-events-none absolute inset-2 z-40 grid place-items-center rounded-xl border-4 border-dashed border-indigo-500 bg-indigo-500/10 text-sm font-semibold text-indigo-600">
          Drop to open
        </div>
      )}
      <SignatureModal />
      <PasswordDialog />
      <Notices />
    </div>
  );
}
