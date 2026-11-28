"use client";

import { useEffect, useRef, useState } from "react";
import { exportPdf, unlock } from "@/lib/actions";
import { useFormStore } from "@/store/useFormStore";
import { button, input, primaryButton } from "./ui";

const CARD =
  "m-auto w-[min(92vw,24rem)] rounded-xl border border-zinc-200 bg-white p-4 text-zinc-900 shadow-2xl backdrop:bg-black/50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100";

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
      className={CARD}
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

function ProtectDialog({ kind }: { kind: "interactive" | "flattened" }) {
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const close = () => useFormStore.getState().setProtecting(null);
  const mismatch = repeat !== "" && repeat !== password;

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
      aria-label="Protect export"
      className={CARD}
    >
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          close();
          void exportPdf(kind, password);
        }}
      >
        <p className="text-sm font-semibold">Password for the exported PDF</p>
        <input
          type="password"
          autoFocus
          aria-label="New password"
          placeholder="New password"
          autoComplete="new-password"
          className={input}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <input
          type="password"
          aria-label="Repeat password"
          placeholder="Repeat password"
          autoComplete="new-password"
          className={input}
          value={repeat}
          onChange={(e) => setRepeat(e.target.value)}
        />
        {mismatch && <p className="text-xs text-red-600">The passwords differ.</p>}
        <p className="text-xs text-zinc-500">AES-256. If you lose the password the file cannot be recovered.</p>
        <div className="flex justify-end gap-2">
          <button type="button" className={button} onClick={close}>
            Cancel
          </button>
          <button type="submit" className={primaryButton} disabled={!password || repeat !== password}>
            Export
          </button>
        </div>
      </form>
    </dialog>
  );
}

export default function PasswordDialog() {
  const protecting = useFormStore((s) => s.protecting);
  const locked = useFormStore((s) => s.locked);
  return (
    <>
      {locked && <Dialog fileName={locked.fileName} wrong={locked.wrong} />}
      {protecting && <ProtectDialog kind={protecting} />}
    </>
  );
}
