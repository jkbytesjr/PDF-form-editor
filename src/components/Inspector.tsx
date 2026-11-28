"use client";

import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceAround,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceAround,
  Copy,
  Plus,
  Trash2,
} from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { useShallow } from "zustand/react/shallow";
import type { Arrangement } from "@/lib/arrange";
import { displaySize } from "@/lib/coords";
import { CALCULATION_LABELS } from "@/lib/calc";
import { FIELD_LABELS, isStatic, sameField } from "@/lib/fields";
import type { BorderStyle, CalculationOp, FontFamily, FormField, TextAlign } from "@/lib/types";
import { useFormStore } from "@/store/useFormStore";
import { listSelection } from "./FieldContent";
import TypeSettings from "./TypeSettings";
import { button, heading, input, panel } from "./ui";

function Row({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-0.5 block text-[11px] text-zinc-500">
        {label}
      </label>
      {children(id)}
    </div>
  );
}

/** Keeps a draft while typing and commits on blur or Enter. */
function Draft({
  id,
  value,
  onCommit,
  type = "text",
}: {
  id: string;
  value: string;
  onCommit: (next: string) => void;
  type?: "text" | "number";
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null && draft !== value) onCommit(draft);
    setDraft(null);
  };
  return (
    <input
      id={id}
      type={type}
      className={input}
      value={draft ?? value}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit();
        if (e.key === "Escape") setDraft(null);
      }}
    />
  );
}

function ColorRow({
  label,
  value,
  optional,
  onChange,
}: {
  label: string;
  value: string | null;
  optional?: boolean;
  onChange: (next: string | null) => void;
}) {
  return (
    <Row label={label}>
      {(id) => (
        <div className="flex items-center gap-2">
          <input
            id={id}
            type="color"
            value={value ?? "#ffffff"}
            onChange={(e) => onChange(e.target.value)}
            className={`h-7 w-10 cursor-pointer rounded border border-zinc-300 bg-transparent dark:border-zinc-700 ${value ? "" : "opacity-30"}`}
          />
          <span className="w-16 font-mono text-[11px] text-zinc-500">{value ?? "none"}</span>
          {optional && value && (
            <button type="button" className="text-[11px] text-indigo-500 hover:underline" onClick={() => onChange(null)}>
              Clear
            </button>
          )}
        </div>
      )}
    </Row>
  );
}

function DefaultValue({ id, field }: { id: string; field: FormField }) {
  const set = (value: string, coalesce?: string) =>
    useFormStore.getState().setDefaultValue(field.id, value, coalesce);
  const typed = `default:${field.id}`;
  switch (field.type) {
    case "checkbox":
    case "radio":
      return (
        <label className="flex items-center gap-2 text-xs">
          <input
            id={id}
            type="checkbox"
            checked={field.defaultValue === "on"}
            onChange={(e) => set(e.target.checked ? "on" : "")}
          />
          Checked by default
        </label>
      );
    case "dropdown":
      return (
        <select id={id} className={input} value={field.defaultValue} onChange={(e) => set(e.target.value)}>
          <option value="">(none)</option>
          {field.options.map((o, i) => (
            <option key={i} value={o}>
              {o}
            </option>
          ))}
        </select>
      );
    case "listbox":
      return (
        <select
          id={id}
          className={input}
          multiple={field.multiSelect}
          size={4}
          {...listSelection(field, field.defaultValue)}
          onChange={(e) => set([...e.target.selectedOptions].map((o) => o.value).join("\n"))}
        >
          {field.options.map((o, i) => (
            <option key={i} value={o}>
              {o}
            </option>
          ))}
        </select>
      );
    case "signature":
      return (
        <div className="flex gap-2">
          <button id={id} type="button" className={button} onClick={() => useFormStore.getState().openSignature(field.id)}>
            {field.defaultValue ? "Replace" : "Add signature"}
          </button>
          {field.defaultValue && (
            <button type="button" className={button} onClick={() => set("")}>
              Remove
            </button>
          )}
        </div>
      );
    case "textarea":
    case "label":
      return (
        <textarea
          id={id}
          rows={3}
          className={input}
          value={field.defaultValue}
          onChange={(e) => set(e.target.value, typed)}
        />
      );
    default:
      return (
        <input
          id={id}
          type={field.type === "date" ? "date" : "text"}
          maxLength={field.maxLength}
          className={input}
          value={field.defaultValue}
          onChange={(e) => set(e.target.value, typed)}
        />
      );
  }
}

const ARRANGEMENTS: [Arrangement, string, typeof Copy][] = [
  ["left", "Align left", AlignStartVertical],
  ["center", "Align centres", AlignCenterVertical],
  ["right", "Align right", AlignEndVertical],
  ["top", "Align top", AlignStartHorizontal],
  ["middle", "Align middles", AlignCenterHorizontal],
  ["bottom", "Align bottom", AlignEndHorizontal],
  ["distributeX", "Distribute horizontally", AlignHorizontalSpaceAround],
  ["distributeY", "Distribute vertically", AlignVerticalSpaceAround],
];

function Properties({ fields }: { fields: FormField[] }) {
  const document = useFormStore((s) => s.document);
  const pages = document?.pages ?? [];
  const store = useFormStore.getState();
  const first = fields[0];
  const single = fields.length === 1 ? first : null;
  const ids = fields.map((f) => f.id);
  const linked = useFormStore((s) => (single ? s.fields.filter((f) => sameField(f, single)).length : 0));

  const update = (patch: Partial<FormField>, key: string) => store.updateFields(ids, patch, `${key}:${ids.join()}`);

  const rename = (name: string) => {
    if (name.trim()) update({ name: name.trim() }, "name");
  };
  const renameGroup = (name: string) => {
    if (!single || !name.trim()) return;
    const group = useFormStore.getState().fields.filter((f) => sameField(f, single));
    store.updateFields(group.map((f) => f.id), { name: name.trim() });
  };

  const size = single && pages[single.page] ? displaySize(pages[single.page]) : null;
  const hasText = fields.some((f) => !["checkbox", "radio", "signature", "image", "picture", "shape"].includes(f.type));
  const key = single?.id ?? ids.join();

  return (
    <div className="space-y-4 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-semibold">
          {single ? FIELD_LABELS[single.type] : `${fields.length} fields selected`}
        </span>
        <span className="flex gap-1">
          <button className={button} aria-label="Duplicate" title="Duplicate (Ctrl/Cmd+D)" onClick={store.duplicateSelected}>
            <Copy size={13} />
          </button>
          <button className={button} aria-label="Delete" title="Delete" onClick={store.deleteSelected}>
            <Trash2 size={13} />
          </button>
        </span>
      </div>

      {single && (
        <section className="space-y-2">
          <Row label={single.type === "radio" ? "Group name" : isStatic(single) ? "Name" : "Field name"}>
            {(id) => (
              <Draft id={id} key={key} value={single.name} onCommit={single.type === "radio" ? renameGroup : rename} />
            )}
          </Row>
          {linked > 1 && single.type !== "radio" && !isStatic(single) && (
            <p className="text-[11px] text-amber-600 dark:text-amber-400">
              {linked} fields share this name, so they share one value.
            </p>
          )}
          {single.type === "radio" && (
            <>
              <Row label="Choice value">
                {(id) => (
                  <Draft
                    id={id}
                    key={key}
                    value={single.exportValue}
                    onCommit={(v) => v.trim() && update({ exportValue: v.trim() }, "export")}
                  />
                )}
              </Row>
              <button type="button" className={button} onClick={() => store.addRadioOption(single.id)}>
                <Plus size={12} /> Add choice ({linked} in group)
              </button>
            </>
          )}
          <TypeSettings field={single} update={update} />
          {single.type === "text" && (
            <>
              <Row label="Calculate">
                {(id) => (
                  <select
                    id={id}
                    className={input}
                    value={single.calculation?.op ?? ""}
                    onChange={(e) => {
                      const op = e.target.value as CalculationOp | "";
                      update(
                        { calculation: op ? { op, sources: single.calculation?.sources ?? [] } : undefined },
                        "calculation",
                      );
                    }}
                  >
                    <option value="">Nothing</option>
                    {Object.entries(CALCULATION_LABELS).map(([op, label]) => (
                      <option key={op} value={op}>
                        {label} of…
                      </option>
                    ))}
                  </select>
                )}
              </Row>
              {single.calculation && (
                <Row label="Field names, comma separated">
                  {(id) => (
                    <Draft
                      id={id}
                      key={key}
                      value={single.calculation!.sources.join(", ")}
                      onCommit={(v) =>
                        update(
                          {
                            calculation: {
                              op: single.calculation!.op,
                              sources: v.split(",").map((s) => s.trim()).filter((s) => s && s !== single.name),
                            },
                          },
                          "sources",
                        )
                      }
                    />
                  )}
                </Row>
              )}
            </>
          )}
          {!["picture", "shape", "table", "image"].includes(single.type) && (
            <Row label={single.type === "label" || single.type === "link" ? "Text" : "Default value"}>
              {(id) => <DefaultValue id={id} field={single} />}
            </Row>
          )}
          {!isStatic(single) && (
            <Row label="Tip">
              {(id) => (
                <input
                  id={id}
                  className={input}
                  title="Shown when the pointer rests on the field"
                  value={single.tip ?? ""}
                  onChange={(e) => update({ tip: e.target.value || undefined }, "tip")}
                />
              )}
            </Row>
          )}
          {["text", "textarea", "dropdown", "listbox", "date", "signature", "image"].includes(single.type) && (
            <Row label="Placeholder">
              {(id) => (
                <input
                  id={id}
                  className={input}
                  value={single.placeholder}
                  onChange={(e) => update({ placeholder: e.target.value }, "placeholder")}
                />
              )}
            </Row>
          )}
        </section>
      )}

      {fields.length > 1 && (
        <section>
          <h3 className={`${heading} mb-2`}>Arrange</h3>
          <div className="flex flex-wrap gap-1">
            {ARRANGEMENTS.map(([how, label, Icon]) => (
              <button
                key={how}
                type="button"
                className={button}
                title={label}
                aria-label={label}
                disabled={how.startsWith("distribute") && fields.length < 3}
                onClick={() => store.arrangeSelected(how)}
              >
                <Icon size={13} />
              </button>
            ))}
          </div>
        </section>
      )}

      {fields.some((f) => !isStatic(f)) && (
        <section className="flex gap-4 text-xs">
          {(["required", "readOnly"] as const).map((flag) => (
            <label key={flag} className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={fields.every((f) => f[flag])}
                onChange={(e) => {
                  // A radio group shares its flags across all of its buttons.
                  const all = useFormStore.getState().fields;
                  const targets = all.filter((f) => fields.some((s) => sameField(s, f))).map((f) => f.id);
                  store.updateFields(targets, { [flag]: e.target.checked });
                }}
              />
              {flag === "required" ? "Required" : "Read only"}
            </label>
          ))}
        </section>
      )}

      <section className="space-y-2">
        <h3 className={heading}>Appearance</h3>
        {hasText && (
          <>
            <div className="grid grid-cols-[1fr_4.5rem] gap-2">
              <Row label="Font">
                {(id) => (
                  <select
                    id={id}
                    className={input}
                    value={first.fontFamily}
                    onChange={(e) => update({ fontFamily: e.target.value as FontFamily }, "font")}
                  >
                    <option>Helvetica</option>
                    <option>Times</option>
                    <option>Courier</option>
                  </select>
                )}
              </Row>
              <Row label="Size">
                {(id) => (
                  <Draft
                    id={id}
                    key={key}
                    type="number"
                    value={String(first.fontSize)}
                    onCommit={(v) => {
                      const n = Number(v);
                      if (Number.isFinite(n) && n > 0) update({ fontSize: Math.min(144, Math.max(4, n)) }, "size");
                    }}
                  />
                )}
              </Row>
            </div>
            <Row label="Alignment">
              {(id) => (
                <select
                  id={id}
                  className={input}
                  value={first.align}
                  onChange={(e) => update({ align: e.target.value as TextAlign }, "align")}
                >
                  <option value="left">Left</option>
                  <option value="center">Center</option>
                  <option value="right">Right</option>
                </select>
              )}
            </Row>
          </>
        )}
        <ColorRow label="Text color" value={first.textColor} onChange={(v) => v && update({ textColor: v }, "text")} />
        <ColorRow
          label={first.type === "shape" ? "Line color" : "Border color"}
          optional
          value={first.borderColor}
          onChange={(v) => update({ borderColor: v }, "border")}
        />
        {first.borderColor && (
          <div className="grid grid-cols-2 gap-2">
            <Row label={first.type === "shape" ? "Line width" : "Thickness"}>
              {(id) => (
                <select id={id} className={input} value={first.borderWidth ?? 1} onChange={(e) => update({ borderWidth: Number(e.target.value) }, "weight")}>
                  <option value={1}>Thin</option>
                  <option value={2}>Medium</option>
                  <option value={3}>Thick</option>
                  {![1, 2, 3].includes(first.borderWidth ?? 1) && <option value={first.borderWidth}>{first.borderWidth} pt</option>}
                </select>
              )}
            </Row>
            <Row label="Style">
              {(id) => (
                <select id={id} className={input} value={first.borderStyle ?? "solid"} onChange={(e) => update({ borderStyle: e.target.value as BorderStyle }, "line")}>
                  <option value="solid">Solid</option>
                  <option value="dashed">Dashed</option>
                  {!isStatic(first) && (
                    <>
                      <option value="underline">Underline</option>
                      <option value="beveled">Beveled</option>
                      <option value="inset">Inset</option>
                    </>
                  )}
                </select>
              )}
            </Row>
          </div>
        )}
        {(first.type === "shape" || first.type === "picture") && (
          <Row label="Opacity (%)">
            {(id) => (
              <input
                id={id}
                type="range"
                min={5}
                max={100}
                className="w-full accent-indigo-600"
                value={Math.round((first.opacity ?? 1) * 100)}
                onChange={(e) => update({ opacity: Number(e.target.value) / 100 }, "opacity")}
              />
            )}
          </Row>
        )}
        <ColorRow
          label="Background fill"
          optional
          value={first.backgroundColor}
          onChange={(v) => update({ backgroundColor: v }, "background")}
        />
      </section>

      {single && size && (
        <section className="space-y-2">
          <h3 className={heading}>Position (points)</h3>
          <div className="grid grid-cols-2 gap-2">
            {(["x", "y", "width", "height"] as const).map((prop) => (
              <Row key={prop} label={{ x: "X", y: "Y", width: "Width", height: "Height" }[prop]}>
                {(id) => (
                  <Draft
                    id={id}
                    key={key}
                    type="number"
                    value={String(Math.round(single[prop] * 10) / 10)}
                    onCommit={(v) => {
                      const n = Number(v);
                      const min = prop === "width" || prop === "height" ? 8 : 0;
                      if (v !== "" && Number.isFinite(n)) update({ [prop]: Math.max(min, n) }, prop);
                    }}
                  />
                )}
              </Row>
            ))}
          </div>
          {pages.length > 1 && (
            <Row label="Page">
              {(id) => (
                <select
                  id={id}
                  className={input}
                  value={single.page}
                  onChange={(e) => update({ page: Number(e.target.value) }, "page")}
                >
                  {pages.map((_, i) => (
                    <option key={i} value={i}>
                      {i + 1}
                    </option>
                  ))}
                </select>
              )}
            </Row>
          )}
        </section>
      )}
    </div>
  );
}

export default function Inspector({ className = "" }: { className?: string }) {
  const mode = useFormStore((s) => s.mode);
  const selected = useFormStore(useShallow((s) => s.fields.filter((f) => s.selectedIds.includes(f.id))));

  return (
    <aside className={`w-64 shrink-0 overflow-y-auto border-l ${panel} ${className}`} aria-label="Properties">
      {mode === "design" && selected.length ? (
        <Properties fields={selected} />
      ) : (
        <div className="p-3 text-xs leading-relaxed text-zinc-500">
          <h2 className={`${heading} mb-2`}>Properties</h2>
          {mode === "fill" ? (
            <p>Fill mode: type, tick, choose and sign directly on the page. Switch to Design to edit fields.</p>
          ) : (
            <>
              <p className="mb-2">Select a field to edit it.</p>
              <ul className="list-disc space-y-1 pl-4">
                <li>Shift-click or drag a box to multi-select</li>
                <li>Arrows nudge (Shift: 10 pt)</li>
                <li>Hold Alt to disable snapping</li>
                <li>Ctrl/Cmd + C, V, D, A, Z</li>
              </ul>
            </>
          )}
        </div>
      )}
    </aside>
  );
}
