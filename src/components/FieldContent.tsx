"use client";

import { Check, ChevronDown, Image as ImageIcon, PenLine } from "lucide-react";
import { useState, type CSSProperties } from "react";
import { chooseImage } from "@/lib/actions";
import { effectiveValue, selectedOptions } from "@/lib/fields";
import { formatDate, formatError } from "@/lib/formats";
import { fitImage, shapePath } from "@/lib/shapes";
import type { FormField } from "@/lib/types";
import { useFormStore } from "@/store/useFormStore";
import { FONT_STACKS } from "./ui";

function borders(field: FormField, zoom: number): CSSProperties {
  if (!field.borderColor) return { border: "none" };
  const width = Math.max(1, (field.borderWidth ?? 1) * zoom);
  const line = `${width}px ${field.borderStyle === "dashed" ? "dashed" : "solid"} ${field.borderColor}`;
  if (field.borderStyle === "underline") return { border: "none", borderBottom: line };
  const shade = field.borderStyle === "beveled" ? "inset -2px -2px 0 #8888, inset 2px 2px 0 #fff" : "inset 2px 2px 0 #8888";
  return { border: line, ...((field.borderStyle === "beveled" || field.borderStyle === "inset") && { boxShadow: shade }) };
}

function styles(field: FormField, zoom: number) {
  const box: CSSProperties = {
    backgroundColor: field.backgroundColor ?? "transparent",
    ...borders(field, zoom),
    borderRadius: field.type === "radio" ? "50%" : 0,
  };
  const text: CSSProperties = {
    color: field.textColor,
    fontFamily: FONT_STACKS[field.fontFamily],
    // Auto-fit shrinks with the box, much as viewers do.
    fontSize: (field.autoFit ? Math.min(field.fontSize, field.height * 0.65) : field.fontSize) * zoom,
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
    case "image":
    case "picture": {
      const picture = value ? <Picture field={field} src={value} /> : (
        <span className="flex flex-col items-center gap-1 text-center text-zinc-500" style={{ fontSize: 11 * zoom }}>
          <ImageIcon size={18 * zoom} />
          {field.placeholder || "Image"}
        </span>
      );
      const className = "relative flex h-full w-full items-center justify-center overflow-hidden";
      return fill && field.type === "image" ? (
        <button type="button" aria-label={label} disabled={!live} onClick={() => void chooseImage(field.id)} className={`${className} enabled:cursor-pointer`} style={value ? undefined : box}>
          {picture}
        </button>
      ) : (
        <div className={className} style={{ ...(value || field.type === "picture" ? {} : box), opacity: field.opacity }}>
          {picture}
        </div>
      );
    }
    case "shape": {
      const width = field.borderColor || field.shape === "line" ? (field.borderWidth ?? 1) : 0;
      return (
        <svg className="h-full w-full overflow-visible" viewBox={`0 0 ${field.width} ${field.height}`} preserveAspectRatio="none" opacity={field.opacity}>
          <path
            d={shapePath(field.shape ?? "rectangle", field.width, field.height, width / 2)}
            fill={field.shape === "line" ? "none" : (field.backgroundColor ?? "none")}
            stroke={width ? (field.borderColor ?? "#111111") : "none"}
            strokeWidth={width}
            strokeLinecap="round"
            strokeDasharray={field.borderStyle === "dashed" ? `${width * 3} ${width * 2}` : undefined}
          />
        </svg>
      );
    }
    case "table": {
      const columns = field.columns ?? 1;
      return (
        <div className="grid h-full w-full" style={{ gridTemplateColumns: `repeat(${columns}, 1fr)`, gridAutoRows: "1fr", background: field.backgroundColor ?? "transparent" }}>
          {Array.from({ length: (field.rows ?? 1) * columns }, (_, i) => (
            <div key={i} className="flex min-h-0 items-center overflow-hidden whitespace-pre" style={{ ...text, border: field.borderColor ? `${Math.max(1, (field.borderWidth ?? 1) * zoom) / 2}px solid ${field.borderColor}` : "none" }}>
              <span className="w-full">{field.cells?.[i]}</span>
            </div>
          ))}
        </div>
      );
    }
    case "link":
      return (
        <div className="flex h-full w-full items-center overflow-hidden whitespace-pre underline" style={{ ...box, ...text }} title={field.url}>
          <span className="w-full">{value}</span>
        </div>
      );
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

  const invalid = field.type === "text" ? formatError(value, field.format) : null;

  if (live) {
    const common = {
      "aria-label": label,
      required: field.required,
      className: `h-full w-full outline-none focus:ring-2 focus:ring-indigo-500 ${invalid ? "ring-2 ring-red-500" : ""}`,
      "aria-invalid": invalid ? true : undefined,
      title: invalid ?? undefined,
      style: { ...box, ...text },
    };
    if (field.type === "listbox") {
      return (
        <select
          {...common}
          multiple={field.multiSelect}
          size={Math.max(2, field.options.length)}
          {...listSelection(field, value)}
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
    if (field.type === "dropdown" && field.editable) {
      return (
        <>
          <input {...common} list={`options-${field.id}`} value={value} placeholder={field.placeholder} onChange={(e) => type(e.target.value)} />
          <datalist id={`options-${field.id}`}>
            {field.options.map((o, i) => (
              <option key={i} value={o} />
            ))}
          </datalist>
        </>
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
        inputMode={field.format?.kind === "email" ? "email" : field.format && ["number", "percent", "zip"].includes(field.format.kind) ? "decimal" : undefined}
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

  const pattern = field.format?.pattern ?? "dd/mm/yyyy";
  const written = field.type === "date" && value ? formatDate(value, pattern) : value;
  const shown = written || field.placeholder || (field.type === "date" ? pattern : "");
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

/**
 * React selects the first option of a single list whose value matches none, so
 * set the index by hand to show "nothing chosen" truthfully.
 */
export function listSelection(field: FormField, value: string) {
  if (field.multiSelect) return { value: selectedOptions(value) };
  return {
    ref: (element: HTMLSelectElement | null) => {
      if (element) element.selectedIndex = field.options.indexOf(value);
    },
  };
}

/** A picture positioned by the image field's fitting rules. */
function Picture({ field, src }: { field: FormField; src: string }) {
  const [natural, setNatural] = useState<{ width: number; height: number } | null>(null);
  const at = natural && field.type !== "signature" ? fitImage(field, natural, field) : null;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- local data URL
    <img
      src={src}
      alt="Picture"
      draggable={false}
      onLoad={(e) => setNatural({ width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight })}
      className="absolute max-w-none"
      style={
        at
          ? {
              left: `${(at.x / field.width) * 100}%`,
              top: `${(at.y / field.height) * 100}%`,
              width: `${(at.width / field.width) * 100}%`,
              height: `${(at.height / field.height) * 100}%`,
            }
          : { visibility: "hidden" }
      }
    />
  );
}
