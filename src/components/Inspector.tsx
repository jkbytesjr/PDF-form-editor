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
import { FIELD_LABELS, sameField, selectedOptions } from "@/lib/fields";
import type { CalculationOp, FontFamily, FormField, TextAlign } from "@/lib/types";
import { useFormStore } from "@/store/useFormStore";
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

const optionLine = (label: string, value = label) => (value === label ? label : `${label} | ${value}`);

/** One option per line, "Label | value" when the submitted value differs. */
function Options({ id, field }: { id: string; field: FormField }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <textarea
      id={id}
      rows={4}
      className={input}
      value={draft ?? field.options.map((o, i) => optionLine(o, field.optionValues?.[i])).join("\n")}
      onChange={(e) => {
        setDraft(e.target.value);
        const parsed = e.target.value
          .split("\n")
          .map((line) => {
            const [label, ...rest] = line.split(" | ");
            return { label: label.trim(), value: rest.join(" | ").trim() || label.trim() };
          })
          .filter((o) => o.label);
        const options = parsed.map((o) => o.label);
        const optionValues = parsed.some((o) => o.value !== o.label) ? parsed.map((o) => o.value) : undefined;
        useFormStore.getState().updateFields([field.id], { options, optionValues }, `options:${field.id}`);
      }}
      onBlur={() => {
        setDraft(null);
        // Drop defaults that are no longer among the options.
        const kept = selectedOptions(field.defaultValue).filter((v) => field.options.includes(v)).join("\n");
        if (kept !== field.defaultValue) {
          useFormStore.getState().setDefaultValue(field.id, kept, `options:${field.id}`);
        }
      }}
    />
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
          value={field.multiSelect ? selectedOptions(field.defaultValue) : field.defaultValue}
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
  const hasText = fields.some((f) => !["checkbox", "radio", "signature"].includes(f.type));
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
          <Row label={single.type === "radio" ? "Group name" : "Field name"}>
            {(id) => (
              <Draft id={id} key={key} value={single.name} onCommit={single.type === "radio" ? renameGroup : rename} />
            )}
          </Row>
          {linked > 1 && single.type !== "radio" && single.type !== "label" && (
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
          {(single.type === "dropdown" || single.type === "listbox") && (
            <Row label="Options (one per line)">{(id) => <Options id={id} key={key} field={single} />}</Row>
          )}
          {single.type === "listbox" && (
            <label className="flex items-center gap-1.5 text-xs">
              <input
                type="checkbox"
                checked={!!single.multiSelect}
                onChange={(e) =>
                  update(
                    {
                      multiSelect: e.target.checked || undefined,
                      ...(!e.target.checked && { defaultValue: selectedOptions(single.defaultValue)[0] ?? "" }),
                    },
                    "multi",
                  )
                }
              />
              Allow several choices
            </label>
          )}
          {(single.type === "text" || single.type === "textarea") && (
            <div className="grid grid-cols-[1fr_auto] items-end gap-2">
              <Row label="Max length">
                {(id) => (
                  <Draft
                    id={id}
                    key={key}
                    type="number"
                    value={single.maxLength ? String(single.maxLength) : ""}
                    onCommit={(v) => {
                      const n = Math.floor(Number(v));
                      update(n > 0 ? { maxLength: n } : { maxLength: undefined, comb: undefined }, "maxLength");
                    }}
                  />
                )}
              </Row>
              {single.type === "text" && (
                <label className="flex items-center gap-1.5 pb-1.5 text-xs" title="One character per box">
                  <input
                    type="checkbox"
                    disabled={!single.maxLength}
                    checked={!!single.comb}
                    onChange={(e) => update({ comb: e.target.checked || undefined }, "comb")}
                  />
                  Comb
                </label>
              )}
            </div>
          )}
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
          <Row label={single.type === "label" ? "Text" : "Default value"}>
            {(id) => <DefaultValue id={id} field={single} />}
          </Row>
          {["text", "textarea", "dropdown", "listbox", "date", "signature"].includes(single.type) && (
            <Row label="Placeholder / tooltip">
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

      {fields.some((f) => f.type !== "label") && (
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
        <ColorRow label="Border color" optional value={first.borderColor} onChange={(v) => update({ borderColor: v }, "border")} />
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
