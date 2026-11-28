"use client";

import { Check, ChevronDown, PenLine } from "lucide-react";
import type { CSSProperties } from "react";
import { effectiveValue, selectedOptions } from "@/lib/fields";
import type { FormField } from "@/lib/types";
import { useFormStore } from "@/store/useFormStore";
import { FONT_STACKS } from "./ui";

function styles(field: FormField, zoom: number) {
  const box: CSSProperties = {
    backgroundColor: field.backgroundColor ?? "transparent",
    border: field.borderColor ? `${Math.max(1, zoom)}px solid ${field.borderColor}` : "none",
    borderRadius: field.type === "radio" ? "50%" : 0,
  };
  const text: CSSProperties = {
    color: field.textColor,
    fontFamily: FONT_STACKS[field.fontFamily],
    fontSize: field.fontSize * zoom,
    lineHeight: 1.2,
    textAlign: field.align,
    padding: `0 ${2 * zoom}px`,
  };
  return { box, text };
}

function Mark({ field }: { field: FormField }) {
  if (effectiveValue(field) !== "on") return null;
  return field.type === "radio" ? (
    <span className="block h-[52%] w-[52%] rounded-full" style={{ backgroundColor: field.textColor }} />
  ) : (
    <Check className="h-[85%] w-[85%]" strokeWidth={3.5} color={field.textColor} />
  );
}

/** What a field looks like on the page. Interactive only when `fill` is set. */
export default function FieldContent({ field, zoom, fill }: { field: FormField; zoom: number; fill: boolean }) {
  const setValue = useFormStore((s) => s.setValue);
  const openSignature = useFormStore((s) => s.openSignature);
  const { box, text } = styles(field, zoom);
  const value = effectiveValue(field);
  const live = fill && !field.readOnly;
  const label = `${field.name}${field.required ? " (required)" : ""}`;
  const type = (next: string) => setValue(field.id, next, `value:${field.id}`);

  switch (field.type) {
    case "checkbox":
    case "radio": {
      const toggle = () => setValue(field.id, field.type === "checkbox" && value === "on" ? "" : "on");
      const className = "flex h-full w-full items-center justify-center";
      return fill ? (
        <button
          type="button"
          role={field.type}
          aria-checked={value === "on"}
          aria-label={field.type === "radio" ? `${field.name}: ${field.exportValue}` : label}
          disabled={!live}
          onClick={toggle}
          className={`${className} enabled:cursor-pointer`}
          style={box}
        >
          <Mark field={field} />
        </button>
      ) : (
        <div className={className} style={box}>
          <Mark field={field} />
        </div>
      );
    }
    case "label":
      return (
        <div className="h-full w-full overflow-hidden whitespace-pre-wrap break-words" style={{ ...box, ...text }}>
          {value}
        </div>
      );
    case "signature": {
      const content = value ? (
        // eslint-disable-next-line @next/next/no-img-element -- local data URL
        <img src={value} alt="Signature" draggable={false} className="h-full w-full object-contain" />
      ) : (
        <span className="flex items-center justify-center gap-1 text-zinc-500" style={{ fontSize: 11 * zoom }}>
          <PenLine size={12 * zoom} />
          {fill ? "Click to sign" : "Signature"}
        </span>
      );
      const className = "flex h-full w-full items-center justify-center overflow-hidden";
      const frame = value ? undefined : box;
      return fill ? (
        <button
          type="button"
          aria-label={label}
          disabled={!live}
          onClick={() => openSignature(field.id)}
          className={`${className} enabled:cursor-pointer`}
          style={frame}
        >
          {content}
        </button>
      ) : (
        <div className={className} style={frame}>
          {content}
        </div>
      );
    }
  }

  if (field.type === "listbox" && !live) {
    const chosen = new Set(selectedOptions(value));
    return (
      <div className="h-full w-full overflow-hidden" style={box}>
        {field.options.map((o, i) => (
          <div key={i} className={`whitespace-pre ${chosen.has(o) ? "bg-blue-200" : ""}`} style={text}>
            {o}
          </div>
        ))}
      </div>
    );
  }

  if (live) {
    const common = {
      "aria-label": label,
      required: field.required,
      className: "h-full w-full outline-none focus:ring-2 focus:ring-indigo-500",
      style: { ...box, ...text },
    };
    if (field.type === "listbox") {
      return (
        <select
          {...common}
          multiple={field.multiSelect}
          size={Math.max(2, field.options.length)}
          value={field.multiSelect ? selectedOptions(value) : value}
          onChange={(e) => setValue(field.id, [...e.target.selectedOptions].map((o) => o.value).join("\n"))}
        >
          {field.options.map((o, i) => (
            <option key={i} value={o}>
              {o}
            </option>
          ))}
        </select>
      );
    }
    if (field.type === "dropdown") {
      return (
        <select {...common} value={value} onChange={(e) => setValue(field.id, e.target.value)}>
          <option value="">{field.placeholder}</option>
          {field.options.map((o, i) => (
            <option key={i} value={o}>
              {o}
            </option>
          ))}
        </select>
      );
    }
    const entry = {
      ...common,
      value,
      maxLength: field.maxLength,
      placeholder: field.placeholder,
    };
    if (field.type === "textarea") {
      return <textarea {...entry} className={`${common.className} resize-none`} onChange={(e) => type(e.target.value)} />;
    }
    // Comb fields: spread the characters over their cells while typing.
    const comb: CSSProperties =
      field.comb && field.maxLength
        ? {
            fontFamily: FONT_STACKS.Courier,
            letterSpacing: `calc(${(field.width * zoom) / field.maxLength}px - 1ch)`,
            paddingLeft: `calc(${(field.width * zoom) / field.maxLength / 2}px - 0.5ch)`,
            paddingRight: 0,
          }
        : {};
    return (
      <input
        {...entry}
        style={{ ...entry.style, ...comb }}
        type={field.type === "date" ? "date" : "text"}
        onChange={(e) => type(e.target.value)}
      />
    );
  }

  if (field.comb && field.maxLength && value) {
    return (
      <div className="flex h-full w-full items-center overflow-hidden" style={box}>
        {Array.from({ length: field.maxLength }, (_, i) => (
          <span key={i} className="flex-1 text-center" style={{ ...text, padding: 0 }}>
            {[...value][i] ?? ""}
          </span>
        ))}
      </div>
    );
  }

  const shown = value || field.placeholder || (field.type === "date" ? "yyyy-mm-dd" : "");
  const multiline = field.type === "textarea";
  return (
    <div
      className={`flex h-full w-full overflow-hidden ${multiline ? "items-start" : "items-center"}`}
      style={box}
    >
      <span
        className={`min-w-0 flex-1 overflow-hidden ${multiline ? "whitespace-pre-wrap break-words" : "whitespace-pre"}`}
        style={{ ...text, opacity: value ? 1 : 0.45 }}
      >
        {shown}
      </span>
      {field.type === "dropdown" && <ChevronDown size={12 * zoom} className="mr-1 shrink-0 text-zinc-500" />}
    </div>
  );
}
