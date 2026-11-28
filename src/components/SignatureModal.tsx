"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import { trimmedPng } from "@/lib/trim";
import { useFormStore } from "@/store/useFormStore";
import { button, input, primaryButton } from "./ui";

const WIDTH = 1000;
const HEIGHT = 320;
const INKS = ["#111111", "#1d4ed8"];
const STYLES = [
  { name: "Script", css: '"Snell Roundhand", "Segoe Script", "Brush Script MT", cursive' },
  { name: "Casual", css: '"Bradley Hand", "Comic Sans MS", "Segoe Print", cursive' },
  { name: "Serif italic", css: 'italic 1em Georgia, "Times New Roman", serif' },
];

function fontFor(css: string, size: number) {
  return css.startsWith("italic") ? css.replace("1em", `${size}px`) : `${size}px ${css}`;
}

function Dialog({ fieldId }: { fieldId: string }) {
  const [tab, setTab] = useState<"draw" | "type">("draw");
  const [ink, setInk] = useState(INKS[0]);
  const [text, setText] = useState("");
  const [style, setStyle] = useState(0);
  const [hasInk, setHasInk] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const last = useRef<{ x: number; y: number; id: number } | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  const context = () => canvas.current?.getContext("2d") ?? null;
  const clear = () => {
    context()?.clearRect(0, 0, WIDTH, HEIGHT);
    setHasInk(false);
  };

  // Typed signatures are redrawn whenever the text, style or colour changes.
  useEffect(() => {
    if (tab !== "type") return;
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    let size = 130;
    ctx.font = fontFor(STYLES[style].css, size);
    const measured = ctx.measureText(text).width;
    if (measured > WIDTH - 60) size *= (WIDTH - 60) / measured;
    ctx.font = fontFor(STYLES[style].css, size);
    ctx.fillStyle = ink;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, WIDTH / 2, HEIGHT / 2);
  }, [tab, text, style, ink]);

  const point = (e: PointerEvent<HTMLCanvasElement>) => {
    const bounds = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - bounds.left) * WIDTH) / bounds.width,
      y: ((e.clientY - bounds.top) * HEIGHT) / bounds.height,
      id: e.pointerId,
    };
  };

  const stroke = (from: { x: number; y: number }, to: { x: number; y: number }) => {
    const ctx = context();
    if (!ctx) return;
    ctx.strokeStyle = ink;
    ctx.lineWidth = 6;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
  };

  const onDown = (e: PointerEvent<HTMLCanvasElement>) => {
    if (tab !== "draw" || e.button !== 0 || last.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = point(e);
    stroke(p, { x: p.x + 0.1, y: p.y });
    last.current = p;
    setHasInk(true);
  };
  const onMove = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!last.current || last.current.id !== e.pointerId) return;
    const p = point(e);
    stroke(last.current, p);
    last.current = p;
  };
  const onUp = (e: PointerEvent<HTMLCanvasElement>) => {
    if (last.current?.id === e.pointerId) last.current = null;
  };

  const close = () => useFormStore.getState().openSignature(null);

  const apply = () => {
    const png = canvas.current && trimmedPng(canvas.current);
    if (!png) return;
    const store = useFormStore.getState();
    // In Design mode a signature becomes part of the template.
    if (store.mode === "design") store.setDefaultValue(fieldId, png);
    else store.setValue(fieldId, png);
    close();
  };

  const remove = () => {
    const store = useFormStore.getState();
    if (store.mode === "design") store.setDefaultValue(fieldId, "");
    else store.setValue(fieldId, "");
    close();
  };

  const empty = tab === "draw" ? !hasInk : !text.trim();

  return (
    <dialog
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      aria-label="Sign"
      className="m-auto w-[min(92vw,34rem)] rounded-xl border border-zinc-200 bg-white p-4 text-zinc-900 shadow-2xl backdrop:bg-black/50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
    >
      <div className="mb-3 flex items-center justify-between">
        <div className="flex gap-1" role="tablist">
          {(["draw", "type"] as const).map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              className={tab === t ? primaryButton : button}
              onClick={() => {
                if (tab === t) return;
                clear();
                setTab(t);
              }}
            >
              {t === "draw" ? "Draw" : "Type"}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          {INKS.map((c, i) => (
            <button
              key={c}
              aria-label={i === 0 ? "Black ink" : "Blue ink"}
              aria-pressed={ink === c}
              // Changing ink mid-drawing would leave mixed colours, so recolour.
              onClick={() => {
                setInk(c);
                const ctx = context();
                if (ctx && tab === "draw") {
                  ctx.save();
                  ctx.globalCompositeOperation = "source-in";
                  ctx.fillStyle = c;
                  ctx.fillRect(0, 0, WIDTH, HEIGHT);
                  ctx.restore();
                }
              }}
              className="h-6 w-6 rounded-full ring-offset-2 aria-pressed:ring-2 aria-pressed:ring-indigo-500 dark:ring-offset-zinc-900"
              style={{ backgroundColor: c }}
            />
          ))}
        </div>
      </div>

      {tab === "type" && (
        <div className="mb-2 flex gap-2">
          <input
            autoFocus
            className={input}
            placeholder="Type your name"
            maxLength={80}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && !empty && apply()}
          />
          <select className={`${input} w-32!`} value={style} onChange={(e) => setStyle(Number(e.target.value))}>
            {STYLES.map((s, i) => (
              <option key={s.name} value={i}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
      )}

      <canvas
        ref={canvas}
        width={WIDTH}
        height={HEIGHT}
        aria-label="Signature drawing area"
        className={`w-full touch-none rounded-lg border border-dashed border-zinc-300 bg-white ${
          tab === "draw" ? "cursor-crosshair" : ""
        }`}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      />

      <div className="mt-3 flex justify-between">
        <button
          className={button}
          onClick={() => {
            clear();
            setText("");
          }}
        >
          Clear
        </button>
        <div className="flex gap-2">
          <button className={button} onClick={remove}>
            Remove signature
          </button>
          <button className={button} onClick={close}>
            Cancel
          </button>
          <button className={primaryButton} disabled={empty} onClick={apply}>
            Insert
          </button>
        </div>
      </div>
    </dialog>
  );
}

export default function SignatureModal() {
  const signingId = useFormStore((s) => s.signingId);
  return signingId ? <Dialog key={signingId} fieldId={signingId} /> : null;
}
