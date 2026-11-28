"use client";

import {
  AtSign,
  Calendar,
  ChevronDownSquare,
  ChevronLeft,
  ChevronRight,
  CircleDot,
  CreditCard,
  Eraser,
  FilePlus,
  Hand,
  Highlighter,
  Image as ImageIcon,
  ImagePlus,
  Link2,
  List,
  Mailbox,
  MousePointer2,
  Omega,
  PenLine,
  Phone,
  ScanSearch,
  Shapes,
  SquareCheck,
  Table,
  TextCursorInput,
  TextSelect,
  Type,
  type LucideIcon,
} from "lucide-react";
import { useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { addBlankPage, detectFlatFields, insertPicture, stepField } from "@/lib/actions";
import { isStatic } from "@/lib/fields";
import { SHAPE_LABELS, shapePath } from "@/lib/shapes";
import { FORM_TOOLS, SYMBOLS, type Tool } from "@/lib/tools";
import type { ShapeKind } from "@/lib/types";
import { useFormStore, type RibbonTab } from "@/store/useFormStore";
import { FIELD_MIME } from "./PageView";
import { panel } from "./ui";

const FORM_ICONS: Record<string, LucideIcon> = {
  text: TextCursorInput,
  combo: TextSelect,
  dropdown: ChevronDownSquare,
  listbox: List,
  checkbox: SquareCheck,
  radio: CircleDot,
  image: ImageIcon,
  signature: PenLine,
  email: AtSign,
  phone: Phone,
  date: Calendar,
  zip: Mailbox,
  card: CreditCard,
};

const HIGHLIGHTS = [
  { label: "No highlight", value: null },
  { label: "Purple", value: "#c7d2fe" },
  { label: "Yellow", value: "#fde68a" },
  { label: "Green", value: "#bbf7d0" },
];

type ButtonProps = { icon: LucideIcon; label: string } & ButtonHTMLAttributes<HTMLButtonElement>;

function RibbonButton({ icon: Icon, label, ...props }: ButtonProps) {
  return (
    <button
      type="button"
      {...props}
      className="flex h-14 min-w-16 shrink-0 flex-col items-center justify-center gap-1 rounded-md border border-transparent px-1.5 text-[11px] leading-tight hover:bg-zinc-100 disabled:opacity-40 aria-pressed:border-indigo-500 aria-pressed:bg-indigo-50 dark:hover:bg-zinc-800 dark:aria-pressed:bg-indigo-950"
    >
      <Icon size={18} className="text-indigo-500" />
      <span className="whitespace-nowrap">{label}</span>
    </button>
  );
}

const Divider = () => <span className="mx-1 h-10 w-px shrink-0 bg-zinc-200 dark:bg-zinc-700" />;

/** A button that opens a small panel. Fixed position, so the toolbar can scroll. */
function Menu({
  icon,
  label,
  disabled,
  children,
}: {
  icon: LucideIcon;
  label: string;
  disabled?: boolean;
  children: (close: () => void) => ReactNode;
}) {
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const close = () => setAt(null);
  return (
    <>
      <RibbonButton
        icon={icon}
        label={label}
        disabled={disabled}
        aria-haspopup="true"
        aria-expanded={!!at}
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          setAt(at ? null : { left: Math.max(4, Math.min(box.left, window.innerWidth - 270)), top: box.bottom + 2 });
        }}
      />
      {at && (
        <>
          <div className="fixed inset-0 z-40" onPointerDown={close} />
          <div
            role="menu"
            aria-label={label}
            onKeyDown={(e) => e.key === "Escape" && close()}
            className={`fixed z-50 max-w-[16.5rem] rounded-lg border p-2 text-xs shadow-xl ${panel}`}
            style={at}
          >
            {children(close)}
          </div>
        </>
      )}
    </>
  );
}

const item = "block w-full whitespace-nowrap rounded px-2 py-1.5 text-left hover:bg-zinc-100 dark:hover:bg-zinc-800";

function TableGrid({ onPick }: { onPick: (rows: number, columns: number) => void }) {
  const [hover, setHover] = useState({ rows: 0, columns: 0 });
  return (
    <div>
      <div className="grid grid-cols-8 gap-0.5">
        {Array.from({ length: 64 }, (_, i) => {
          const rows = Math.floor(i / 8) + 1;
          const columns = (i % 8) + 1;
          const on = rows <= hover.rows && columns <= hover.columns;
          return (
            <button
              key={i}
              type="button"
              aria-label={`${rows} by ${columns} table`}
              onPointerEnter={() => setHover({ rows, columns })}
              onFocus={() => setHover({ rows, columns })}
              onClick={() => onPick(rows, columns)}
              className={`h-4 w-4 border ${on ? "border-indigo-500 bg-indigo-200 dark:bg-indigo-800" : "border-zinc-300 dark:border-zinc-600"}`}
            />
          );
        })}
      </div>
      <p className="mt-1 text-center text-zinc-500">{hover.rows ? `${hover.rows} × ${hover.columns}` : "Choose a size"}</p>
    </div>
  );
}

export default function Ribbon() {
  const hasDocument = useFormStore((s) => !!s.document);
  const mode = useFormStore((s) => s.mode);
  const tab = useFormStore((s) => s.ribbon);
  const activeTool = useFormStore((s) => s.activeTool);
  const pointer = useFormStore((s) => s.pointer);
  const highlight = useFormStore((s) => s.highlight);
  const hasFields = useFormStore((s) => s.fields.some((f) => !isStatic(f)));
  const [detecting, setDetecting] = useState(false);
  const store = useFormStore.getState();
  const disabled = !hasDocument || mode !== "design";

  const arm = (tool: Tool) => store.setActiveTool(activeTool?.id === tool.id ? null : tool);
  const toolProps = (tool: Tool) => ({
    "data-tool": tool.id,
    disabled,
    draggable: !disabled,
    "aria-pressed": activeTool?.id === tool.id,
    onDragStart: (e: React.DragEvent) => {
      e.dataTransfer.setData(FIELD_MIME, JSON.stringify(tool));
      e.dataTransfer.effectAllowed = "copy";
    },
    onClick: () => arm(tool),
  });

  const addSymbol = (symbol: string) => {
    const { fields, selectedIds, setDefaultValue } = useFormStore.getState();
    const target = fields.find((f) => f.id === selectedIds[0] && f.type === "label");
    // Into the selected text box if there is one, otherwise as a new one.
    if (target) setDefaultValue(target.id, target.defaultValue + symbol);
    else {
      store.setActiveTool({
        id: "symbol",
        type: "label",
        label: "Symbol",
        patch: { defaultValue: symbol, width: 20, height: 20, fontSize: 14 },
      });
    }
  };

  const textBox: Tool = { id: "label", type: "label", label: "Text box" };
  const link: Tool = { id: "link", type: "link", label: "Hyperlink" };

  return (
    <div className={`border-b ${panel}`}>
      <div role="tablist" aria-label="Toolbar" className="flex gap-1 px-2 pt-1">
        {(
          [
            ["forms", "Forms"],
            ["insert", "Insert"],
          ] as [RibbonTab, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => store.setRibbon(id)}
            className="border-b-2 border-transparent px-3 py-1 text-xs font-semibold text-zinc-500 aria-selected:border-indigo-500 aria-selected:text-indigo-600 dark:aria-selected:text-indigo-400"
          >
            {label}
          </button>
        ))}
      </div>

      <div role="toolbar" aria-label={tab === "forms" ? "Forms" : "Insert"} className="flex items-center gap-0.5 overflow-x-auto px-2 py-1">
        {tab === "forms" ? (
          <>
            {FORM_TOOLS.map((tool) => (
              <RibbonButton key={tool.id} icon={FORM_ICONS[tool.id]} label={tool.label} {...toolProps(tool)} />
            ))}
            <Divider />
            <RibbonButton
              icon={Eraser}
              label="Clear all"
              title="Empty every field"
              disabled={!hasFields}
              onClick={store.clearValues}
            />
            <Menu icon={Highlighter} label="Highlight">
              {(close) =>
                HIGHLIGHTS.map((h) => (
                  <button
                    key={h.label}
                    type="button"
                    role="menuitemradio"
                    aria-checked={highlight === h.value}
                    className={`${item} aria-checked:font-semibold`}
                    onClick={() => {
                      store.setHighlight(h.value);
                      close();
                    }}
                  >
                    <span className="mr-2 inline-block h-3 w-3 rounded-sm border" style={{ background: h.value ?? "transparent" }} />
                    {h.label}
                  </button>
                ))
              }
            </Menu>
            <RibbonButton icon={ChevronLeft} label="Previous" aria-label="Previous field" disabled={!hasFields} onClick={() => stepField(-1)} />
            <RibbonButton icon={ChevronRight} label="Next" aria-label="Next field" disabled={!hasFields} onClick={() => stepField(1)} />
            <Divider />
            <RibbonButton
              icon={ScanSearch}
              label={detecting ? "Looking…" : "Detect fields"}
              title="Suggest fields from the lines and boxes printed on the pages"
              disabled={disabled || detecting}
              onClick={async () => {
                setDetecting(true);
                await detectFlatFields();
                setDetecting(false);
              }}
            />
          </>
        ) : (
          <>
            <RibbonButton icon={Hand} label="Hand tool" aria-pressed={pointer === "hand"} disabled={!hasDocument} onClick={() => store.setPointer("hand")} />
            <RibbonButton icon={MousePointer2} label="Select" aria-pressed={pointer === "select" && !activeTool} disabled={!hasDocument} onClick={() => store.setPointer("select")} />
            <Divider />
            <Menu icon={FilePlus} label="Blank page" disabled={disabled}>
              {(close) =>
                (["before", "after"] as const).map((where) => (
                  <button
                    key={where}
                    type="button"
                    role="menuitem"
                    className={item}
                    onClick={() => {
                      close();
                      void addBlankPage(where);
                    }}
                  >
                    Insert {where} this page
                  </button>
                ))
              }
            </Menu>
            <Menu icon={Table} label="Table" disabled={disabled}>
              {(close) => (
                <TableGrid
                  onPick={(rows, columns) => {
                    close();
                    store.setActiveTool({
                      id: "table",
                      type: "table",
                      label: "Table",
                      patch: {
                        rows,
                        columns,
                        cells: Array<string>(rows * columns).fill(""),
                        width: Math.min(480, columns * 90),
                        height: rows * 22,
                      },
                    });
                  }}
                />
              )}
            </Menu>
            <Divider />
            <RibbonButton icon={Type} label="Text box" {...toolProps(textBox)} />
            <RibbonButton icon={ImagePlus} label="Image" data-tool="picture" disabled={disabled} aria-pressed={activeTool?.id === "picture"} onClick={() => void insertPicture()} />
            <Menu icon={Shapes} label="Shapes" disabled={disabled}>
              {(close) => (
                <div className="grid grid-cols-4 gap-1">
                  {(Object.keys(SHAPE_LABELS) as ShapeKind[]).map((shape) => (
                    <button
                      key={shape}
                      type="button"
                      role="menuitem"
                      aria-label={SHAPE_LABELS[shape]}
                      title={SHAPE_LABELS[shape]}
                      className="rounded p-1.5 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                      onClick={() => {
                        close();
                        const flat = shape === "line" || shape === "arrow";
                        store.setActiveTool({
                          id: "shape",
                          type: "shape",
                          label: SHAPE_LABELS[shape],
                          patch: { shape, ...(flat && { height: shape === "line" ? 12 : 30 }) },
                        });
                      }}
                    >
                      <svg width="28" height="22" viewBox="0 0 28 22" className="fill-none stroke-current">
                        <path d={shapePath(shape, 28, 22, 1.5)} strokeWidth="1.5" />
                      </svg>
                    </button>
                  ))}
                </div>
              )}
            </Menu>
            <Divider />
            <RibbonButton icon={Link2} label="Hyperlink" title="Hyperlink (Ctrl/Cmd+K)" {...toolProps(link)} />
            <Menu icon={Omega} label="Symbol" disabled={disabled}>
              {(close) => (
                <div className="grid grid-cols-8 gap-0.5">
                  {SYMBOLS.map((symbol) => (
                    <button
                      key={symbol}
                      type="button"
                      role="menuitem"
                      aria-label={`Symbol ${symbol}`}
                      className="h-7 w-7 rounded text-base hover:bg-zinc-100 dark:hover:bg-zinc-800"
                      onClick={() => {
                        close();
                        addSymbol(symbol);
                      }}
                    >
                      {symbol}
                    </button>
                  ))}
                </div>
              )}
            </Menu>
          </>
        )}
      </div>
    </div>
  );
}
