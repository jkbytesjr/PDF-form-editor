"use client";

// Settings that only some kinds of object have.
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { chooseImage } from "@/lib/actions";
import { selectedOptions } from "@/lib/fields";
import { CARD_MASK, DATE_PATTERNS, DEFAULT_DATE_PATTERN, FORMAT_LABELS } from "@/lib/formats";
import { safeUrl } from "@/lib/links";
import { SHAPE_LABELS } from "@/lib/shapes";
import type { FieldFormat, FormatKind, FormField, ScaleWhen, ShapeKind } from "@/lib/types";
import { useFormStore } from "@/store/useFormStore";
import { button, input } from "./ui";

type Update = (patch: Partial<FormField>, key: string) => void;

export function Check({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className={`flex items-center gap-1.5 text-xs ${disabled ? "opacity-50" : ""}`}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

const caption = "mb-0.5 block text-[11px] text-zinc-500";

/** Value options of a combo box, dropdown or list box. */
function Options({ field, update }: { field: FormField; update: Update }) {
  const [draft, setDraft] = useState("");
  const values = field.options.map((o, i) => field.optionValues?.[i] ?? o);
  const commit = (options: string[], next: string[], key: string) => {
    const optionValues = next.some((v, i) => v !== options[i]) ? next : undefined;
    update({ options, optionValues }, key);
    // Drop a default that is no longer among the options.
    const kept = selectedOptions(field.defaultValue).filter((v) => options.includes(v) || field.editable).join("\n");
    if (kept !== field.defaultValue) useFormStore.getState().setDefaultValue(field.id, kept, `options:${field.id}`);
  };
  const add = () => {
    const label = draft.trim();
    if (!label || field.options.includes(label)) return;
    commit([...field.options, label], [...values, label], "add");
    setDraft("");
  };
  const move = (from: number, to: number) => {
    const swap = <T,>(list: T[]) => {
      const copy = [...list];
      [copy[from], copy[to]] = [copy[to], copy[from]];
      return copy;
    };
    commit(swap(field.options), swap(values), "move");
  };

  return (
    <fieldset>
      <legend className={caption}>Value options</legend>
      <div className="flex gap-1">
        <input
          aria-label="New option"
          className={input}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && add()}
        />
        <button type="button" className={button} aria-label="Add option" disabled={!draft.trim()} onClick={add}>
          <Plus size={12} />
        </button>
      </div>
      <ul className="mt-1 space-y-1">
        {field.options.map((option, i) => (
          <li key={i} className="flex items-center gap-0.5">
            <input
              aria-label={`Option ${i + 1}`}
              className={input}
              value={option}
              onChange={(e) => {
                const options = field.options.map((o, k) => (k === i ? e.target.value : o));
                // A value that merely mirrored the label keeps mirroring it.
                commit(options, values.map((v, k) => (k === i && v === option ? e.target.value : v)), `label${i}`);
              }}
            />
            <input
              aria-label={`Export value ${i + 1}`}
              title="Value submitted for this option"
              className={`${input} w-14! text-zinc-500`}
              value={values[i]}
              onChange={(e) => commit(field.options, values.map((v, k) => (k === i ? e.target.value : v)), `value${i}`)}
            />
            <button type="button" className="p-0.5 disabled:opacity-30" aria-label={`Move option ${i + 1} up`} disabled={i === 0} onClick={() => move(i, i - 1)}>
              <ArrowUp size={12} />
            </button>
            <button type="button" className="p-0.5 disabled:opacity-30" aria-label={`Move option ${i + 1} down`} disabled={i === field.options.length - 1} onClick={() => move(i, i + 1)}>
              <ArrowDown size={12} />
            </button>
            <button
              type="button"
              className="p-0.5"
              aria-label={`Delete option ${i + 1}`}
              onClick={() => commit(field.options.filter((_, k) => k !== i), values.filter((_, k) => k !== i), "delete")}
            >
              <Trash2 size={12} />
            </button>
          </li>
        ))}
      </ul>
    </fieldset>
  );
}

function TextFormat({ field, update }: { field: FormField; update: Update }) {
  const format = field.format;
  const set = (next: FieldFormat | undefined) =>
    update({ format: next, ...(next && field.type === "textarea" && { type: "text" as const }) }, "format");
  return (
    <>
      <label className="block">
        <span className={caption}>Format</span>
        <select
          className={input}
          value={format?.kind ?? ""}
          onChange={(e) => {
            const kind = e.target.value as FormatKind | "";
            if (!kind) set(undefined);
            else set({ kind, ...(kind === "mask" && { pattern: CARD_MASK }), ...((kind === "number" || kind === "percent") && { decimals: 2 }) });
          }}
        >
          <option value="">None</option>
          {Object.entries(FORMAT_LABELS).map(([kind, label]) => (
            <option key={kind} value={kind}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {(format?.kind === "mask" || format?.kind === "regex") && (
        <label className="block">
          <span className={caption}>
            {format.kind === "mask" ? "Mask (9 digit, A letter, O either, X any)" : "Regular expression"}
          </span>
          <input className={`${input} font-mono`} value={format.pattern ?? ""} onChange={(e) => set({ ...format, pattern: e.target.value })} />
        </label>
      )}
      {(format?.kind === "number" || format?.kind === "percent") && (
        <label className="block">
          <span className={caption}>Decimal places</span>
          <input type="number" min={0} max={10} className={input} value={format.decimals ?? 2} onChange={(e) => set({ ...format, decimals: Math.min(10, Math.max(0, Math.floor(Number(e.target.value)))) })} />
        </label>
      )}
    </>
  );
}

export default function TypeSettings({ field, update }: { field: FormField; update: Update }) {
  const text = field.type === "text" || field.type === "textarea";
  switch (field.type) {
    case "text":
    case "textarea":
      return (
        <>
          <TextFormat field={field} update={update} />
          <div className="grid grid-cols-2 gap-1">
            <Check label="AutoFit" checked={!!field.autoFit} onChange={(on) => update({ autoFit: on || undefined }, "autofit")} />
            <Check
              label="Multiline"
              checked={field.type === "textarea"}
              onChange={(on) =>
                update(
                  on ? { type: "textarea", format: undefined, comb: undefined, calculation: undefined, height: Math.max(field.height, 48) } : { type: "text" },
                  "multiline",
                )
              }
            />
            <Check label="Scroll long text" checked={field.scroll !== false} disabled={!!field.comb} onChange={(on) => update({ scroll: on ? undefined : false }, "scroll")} />
            {text && (
              <Check
                label="Characters limit"
                checked={!!field.maxLength}
                onChange={(on) => update(on ? { maxLength: 10 } : { maxLength: undefined, comb: undefined }, "limit")}
              />
            )}
          </div>
          {field.maxLength !== undefined && (
            <div className="grid grid-cols-[1fr_auto] items-end gap-2">
              <label>
                <span className={caption}>Maximum characters</span>
                <input
                  type="number"
                  min={1}
                  className={input}
                  value={field.maxLength}
                  onChange={(e) => update({ maxLength: Math.max(1, Math.floor(Number(e.target.value)) || 1) }, "maxLength")}
                />
              </label>
              {field.type === "text" && (
                <div className="pb-1.5">
                  <Check label="Comb" checked={!!field.comb} onChange={(on) => update({ comb: on || undefined, ...(on && { scroll: false }) }, "comb")} />
                </div>
              )}
            </div>
          )}
        </>
      );
    case "date":
      return (
        <label className="block">
          <span className={caption}>Date format</span>
          <select className={input} value={field.format?.pattern ?? DEFAULT_DATE_PATTERN} onChange={(e) => update({ format: { kind: "date", pattern: e.target.value } }, "date")}>
            {[...new Set([...DATE_PATTERNS, field.format?.pattern ?? DEFAULT_DATE_PATTERN])].map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </label>
      );
    case "dropdown":
    case "listbox":
      return (
        <>
          <Options field={field} update={update} />
          {field.type === "dropdown" ? (
            <>
              <Check label="Allow custom text" checked={!!field.editable} onChange={(on) => update({ editable: on || undefined }, "editable")} />
              <Check label="Commit selected value immediately" checked={!!field.commitOnSelect} onChange={(on) => update({ commitOnSelect: on || undefined }, "commit")} />
            </>
          ) : (
            <Check
              label="Allow several choices"
              checked={!!field.multiSelect}
              onChange={(on) =>
                update({ multiSelect: on || undefined, ...(!on && { defaultValue: selectedOptions(field.defaultValue)[0] ?? "" }) }, "multi")
              }
            />
          )}
        </>
      );
    case "image":
    case "picture":
      return (
        <>
          <button type="button" className={button} onClick={() => void chooseImage(field.id)}>
            {field.defaultValue ? "Replace image" : "Choose image"}
          </button>
          {field.type === "image" && (
            <label className="block">
              <span className={caption}>When to scale</span>
              <select className={input} value={field.scaleWhen ?? "always"} onChange={(e) => update({ scaleWhen: e.target.value as ScaleWhen }, "scale")}>
                <option value="always">Always</option>
                <option value="never">Never</option>
                <option value="bigger">When the image is too big</option>
                <option value="smaller">When the image is too small</option>
              </select>
            </label>
          )}
          <Check label="Lock aspect ratio" checked={field.lockAspect !== false} onChange={(on) => update({ lockAspect: on ? undefined : false }, "aspect")} />
        </>
      );
    case "shape":
      return (
        <label className="block">
          <span className={caption}>Shape</span>
          <select className={input} value={field.shape} onChange={(e) => update({ shape: e.target.value as ShapeKind }, "shape")}>
            {Object.entries(SHAPE_LABELS).map(([kind, label]) => (
              <option key={kind} value={kind}>
                {label}
              </option>
            ))}
          </select>
        </label>
      );
    case "link":
      return (
        <>
          <label className="block">
            <span className={caption}>Link address</span>
            <input className={input} value={field.url ?? ""} placeholder="https://" onChange={(e) => update({ url: e.target.value }, "url")} />
          </label>
          {!safeUrl(field.url) && (
            <p className="text-[11px] text-amber-600 dark:text-amber-400">Enter an http, https, mailto or tel address.</p>
          )}
        </>
      );
    case "table": {
      const resize = (rows: number, columns: number) => {
        const old = field.columns ?? 1;
        const cells = Array.from({ length: rows * columns }, (_, i) => {
          const c = i % columns;
          return c < old ? (field.cells?.[Math.floor(i / columns) * old + c] ?? "") : "";
        });
        update({ rows, columns, cells }, "table");
      };
      return (
        <>
          <div className="grid grid-cols-2 gap-2">
            {(["rows", "columns"] as const).map((key) => (
              <label key={key}>
                <span className={caption}>{key === "rows" ? "Rows" : "Columns"}</span>
                <input
                  type="number"
                  min={1}
                  max={key === "rows" ? 50 : 20}
                  className={input}
                  value={field[key] ?? 1}
                  onChange={(e) => {
                    const n = Math.min(key === "rows" ? 50 : 20, Math.max(1, Math.floor(Number(e.target.value)) || 1));
                    resize(key === "rows" ? n : (field.rows ?? 1), key === "columns" ? n : (field.columns ?? 1));
                  }}
                />
              </label>
            ))}
          </div>
          <p className="text-[11px] text-zinc-500">Double-click the table on the page to type in its cells.</p>
        </>
      );
    }
    default:
      return null;
  }
}
