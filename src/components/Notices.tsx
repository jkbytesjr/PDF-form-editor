"use client";

import { X } from "lucide-react";
import { useEffect } from "react";
import { useFormStore, type Notice } from "@/store/useFormStore";

const COLORS: Record<Notice["kind"], string> = {
  info: "border-indigo-400",
  warning: "border-amber-500",
  error: "border-red-500",
};

function Item({ notice }: { notice: Notice }) {
  const dismiss = useFormStore((s) => s.dismissNotice);
  useEffect(() => {
    if (notice.kind !== "info") return;
    const timer = setTimeout(() => dismiss(notice.id), 4000);
    return () => clearTimeout(timer);
  }, [notice, dismiss]);

  return (
    <div
      role={notice.kind === "error" ? "alert" : "status"}
      className={`pointer-events-auto flex items-start gap-2 rounded-md border-l-4 bg-white p-2.5 text-xs shadow-lg ring-1 ring-black/10 dark:bg-zinc-800 ${COLORS[notice.kind]}`}
    >
      <span className="flex-1 break-words">{notice.text}</span>
      <button aria-label="Dismiss" onClick={() => dismiss(notice.id)}>
        <X size={13} />
      </button>
    </div>
  );
}

export default function Notices() {
  const notices = useFormStore((s) => s.notices);
  return (
    <div className="pointer-events-none fixed bottom-3 right-3 z-50 flex w-72 flex-col gap-2">
      {notices.map((n) => (
        <Item key={n.id} notice={n} />
      ))}
    </div>
  );
}
