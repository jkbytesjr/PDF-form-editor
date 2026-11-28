"use client";

import { useEffect, useRef, useState } from "react";
import { unlock } from "@/lib/actions";
import { useFormStore } from "@/store/useFormStore";
import { button, input, primaryButton } from "./ui";

function Dialog({ fileName, wrong }: { fileName: string; wrong: boolean }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const close = () => useFormStore.getState().setLocked(null);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      aria-label="Password required"
      className="m-auto w-[min(92vw,24rem)] rounded-xl border border-zinc-200 bg-white p-4 text-zinc-900 shadow-2xl backdrop:bg-black/50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
    >
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          await unlock(password);
          setBusy(false);
        }}
      >
        <p className="text-sm">
          <span className="font-semibold">{fileName}</span> is password protected.
        </p>
        <input
          type="password"
          autoFocus
          aria-label="PDF password"
          autoComplete="off"
          className={input}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {wrong && (
          <p role="alert" className="text-xs text-red-600">
            That password is not correct.
          </p>
        )}
        <p className="text-xs text-zinc-500">
          The password stays in your browser. Exported copies are not password protected.
        </p>
        <div className="flex justify-end gap-2">
          <button type="button" className={button} onClick={close}>
            Cancel
          </button>
          <button type="submit" className={primaryButton} disabled={!password || busy}>
            Open
          </button>
        </div>
      </form>
    </dialog>
  );
}

export default function PasswordDialog() {
  const locked = useFormStore((s) => s.locked);
  return locked ? <Dialog fileName={locked.fileName} wrong={locked.wrong} /> : null;
}
