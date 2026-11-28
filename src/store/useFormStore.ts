import { create } from "zustand";
import { clampRect, displaySize } from "@/lib/coords";
import { applyValue, createId, isStatic, makeField, uniqueName } from "@/lib/fields";
import type { Tool } from "@/lib/tools";
import { arrange, type Arrangement } from "@/lib/arrange";
import { recalculate } from "@/lib/calc";
import type { EditorMode, FormField, LoadedDocument, Rect } from "@/lib/types";
import { withHistory, type HistorySlice } from "./history";

export const MIN_ZOOM = 0.5;
export const MAX_ZOOM = 2;

export interface Notice {
  id: string;
  kind: "info" | "warning" | "error";
  text: string;
}

type Tracked = { fields: FormField[]; document: LoadedDocument | null };
export type RibbonTab = "forms" | "insert";

export interface FormState extends HistorySlice<Tracked> {
  document: LoadedDocument | null;
  fields: FormField[];
  /** Field list as of opening / last export or save, to warn before losing work. */
  savedFields: FormField[];
  selectedIds: string[];
  clipboard: FormField[];
  mode: EditorMode;
  zoom: number;
  currentPage: number;
  activeTool: Tool | null;
  /** Hand pans the page; select picks and drags objects. */
  pointer: "select" | "hand";
  ribbon: RibbonTab;
  /** Tint over fillable fields in Fill mode, or null for none. */
  highlight: string | null;
  signingId: string | null;
  notices: Notice[];
  /** A protected file waiting for its password. */
  locked: { data: Uint8Array; fileName: string; wrong: boolean } | null;

  openDocument(document: LoadedDocument, fields: FormField[]): void;
  closeDocument(): void;
  setLocked(locked: FormState["locked"]): void;
  /** Which export is waiting for the user to choose a password. */
  protecting: "interactive" | "flattened" | null;
  setProtecting(kind: FormState["protecting"]): void;
  arrangeSelected(how: Arrangement): void;
  replaceFields(fields: FormField[]): void;
  markSaved(): void;

  /** Adds prepared fields (from auto-detection) as one undo step. */
  addFields(fields: FormField[]): void;
  /** Places a tool's object centred on a point, or filling a drawn rectangle. */
  placeTool(tool: Tool, page: number, at: { x: number; y: number } | Rect): void;
  /** Empties every fillable field. */
  clearValues(): void;
  /** Swaps in a document with different pages as one undoable step. */
  replaceDocument(document: LoadedDocument, fields: FormField[]): void;
  setPointer(pointer: FormState["pointer"]): void;
  setRibbon(ribbon: RibbonTab): void;
  setHighlight(highlight: string | null): void;
  addRadioOption(id: string): void;
  updateFields(ids: string[], patch: Partial<FormField>, coalesce?: string): void;
  setRects(rects: Map<string, Rect>, coalesce?: string): void;
  setValue(id: string, value: string, coalesce?: string): void;
  setDefaultValue(id: string, value: string, coalesce?: string): void;
  deleteSelected(): void;
  duplicateSelected(): void;
  copySelected(): void;
  paste(page: number): void;

  select(ids: string[]): void;
  toggleSelected(id: string): void;
  setMode(mode: EditorMode): void;
  setZoom(zoom: number): void;
  setCurrentPage(page: number): void;
  setActiveTool(tool: Tool | null): void;
  openSignature(id: string | null): void;
  notify(kind: Notice["kind"], text: string): void;
  dismissNotice(id: string): void;
}

const names = (fields: FormField[]) => fields.map((f) => f.name);

/**
 * Copies get fresh names so they do not silently share a value with the
 * original; radios copied together stay one (new) group.
 */
function cloneFields(sources: FormField[], existing: FormField[], page?: number, pages?: LoadedDocument["pages"]) {
  const renamed = new Map<string, string>();
  const taken = names(existing);
  return sources.map((source) => {
    const key = `${source.type}\n${source.name}`;
    let name = renamed.get(key);
    if (!name) {
      name = uniqueName(source.name, taken);
      renamed.set(key, name);
      taken.push(name);
    }
    const target = page ?? source.page;
    const moved = { ...source, id: createId(), name, page: target, x: source.x + 10, y: source.y + 10 };
    delete moved.value;
    delete moved.origin;
    return pages ? { ...moved, ...clampRect(moved, pages[target]) } : moved;
  });
}

/** One instance for both: "unsaved" is detected by identity. */
const NO_FIELDS: FormField[] = [];

export const useFormStore = create<FormState>()(
  withHistory<keyof Tracked, FormState>(["fields", "document"], (set, get) => ({
    document: null,
    fields: NO_FIELDS,
    savedFields: NO_FIELDS,
    selectedIds: [],
    clipboard: [],
    mode: "design",
    zoom: 1,
    currentPage: 0,
    activeTool: null,
    pointer: "select",
    ribbon: "forms",
    highlight: "#c7d2fe",
    signingId: null,
    notices: [],
    locked: null,
    protecting: null,

    openDocument(document, fields) {
      set({
        document,
        fields,
        savedFields: fields,
        selectedIds: [],
        mode: "design",
        currentPage: 0,
        activeTool: null,
        signingId: null,
        locked: null,
        // Messages about the previous document no longer apply.
        notices: [],
      });
      get().clearHistory();
    },
    closeDocument() {
      set({ document: null, fields: NO_FIELDS, savedFields: NO_FIELDS, selectedIds: [], mode: "design", activeTool: null });
      get().clearHistory();
    },
    setProtecting(protecting) {
      set({ protecting });
    },
    setLocked(locked) {
      set({ locked });
    },
    arrangeSelected(how) {
      const { fields, selectedIds } = get();
      const rects = arrange(fields.filter((f) => selectedIds.includes(f.id)), how);
      if (rects.size) get().setRects(rects);
    },
    replaceFields(fields) {
      set({ fields, selectedIds: [] });
    },
    markSaved() {
      set({ savedFields: get().fields });
    },

    addFields(added) {
      if (!added.length) return;
      set({ fields: [...get().fields, ...added], selectedIds: added.map((f) => f.id), activeTool: null });
    },
    placeTool(tool, page, at) {
      const { document, fields } = get();
      if (!document?.pages[page]) return;
      const { type } = tool;
      const name = uniqueName(type === "radio" ? "radio_group" : tool.id, names(fields));
      const base = makeField(type, { ...tool.patch, page, name });
      const size = displaySize(document.pages[page]);
      const drawn = "width" in at;
      const box = drawn
        ? at
        : { x: at.x - base.width / 2, y: at.y - base.height / 2, width: base.width, height: base.height };
      let added: FormField[];
      if (type === "radio") {
        // A radio group is only useful with at least two choices.
        const side = drawn ? Math.max(8, Math.min(box.width, box.height)) : base.width;
        const first = Math.min(box.y, size.height - side * 2.5);
        added = [0, 1].map((i) => ({
          ...base,
          ...clampRect({ x: box.x, y: first + i * (side + 8), width: side, height: side }, document.pages[page]),
          id: createId(),
          exportValue: `Choice ${i + 1}`,
        }));
      } else {
        added = [{ ...base, ...clampRect(box, document.pages[page]) }];
      }
      set({ fields: [...fields, ...added], selectedIds: added.map((f) => f.id), activeTool: null });
    },
    clearValues() {
      set((state) => ({
        fields: state.fields.map((f) => (isStatic(f) || f.readOnly ? f : { ...f, value: "" })),
      }));
    },
    replaceDocument(document, fields) {
      set({ document, fields, selectedIds: [], activeTool: null });
    },
    setPointer(pointer) {
      set({ pointer, activeTool: null });
    },
    setRibbon(ribbon) {
      set({ ribbon });
    },
    setHighlight(highlight) {
      set({ highlight });
    },
    addRadioOption(id) {
      const { document, fields } = get();
      const source = fields.find((f) => f.id === id);
      if (!document || !source) return;
      const group = fields.filter((f) => f.type === "radio" && f.name === source.name);
      const last = group[group.length - 1];
      const used = new Set(group.map((f) => f.exportValue));
      let n = group.length + 1;
      while (used.has(`Choice ${n}`)) n++;
      const next = { ...last, id: createId(), exportValue: `Choice ${n}`, defaultValue: "" };
      delete next.value;
      delete next.origin;
      next.y = last.y + last.height + 8;
      Object.assign(next, clampRect(next, document.pages[next.page]));
      set({ fields: [...fields, next], selectedIds: [next.id] });
    },
    updateFields(ids, patch, coalesce) {
      const target = new Set(ids);
      set(
        (state) => {
          const next = state.fields.map((f) => {
            if (!target.has(f.id)) return f;
            const changed = { ...f, ...patch };
            const page = state.document?.pages[changed.page];
            return page ? { ...changed, ...clampRect(changed, page) } : changed;
          });
          return { fields: "calculation" in patch ? recalculate(state.fields, next) : next };
        },
        { coalesce },
      );
    },
    setRects(rects, coalesce) {
      set(
        (state) => ({ fields: state.fields.map((f) => (rects.has(f.id) ? { ...f, ...rects.get(f.id) } : f)) }),
        { coalesce },
      );
    },
    setValue(id, value, coalesce) {
      set((state) => ({ fields: recalculate(state.fields, applyValue(state.fields, id, "value", value)) }), { coalesce });
    },
    setDefaultValue(id, value, coalesce) {
      set((state) => ({ fields: recalculate(state.fields, applyValue(state.fields, id, "defaultValue", value)) }), {
        coalesce,
      });
    },
    deleteSelected() {
      const selected = new Set(get().selectedIds);
      if (!selected.size) return;
      set((state) => ({ fields: state.fields.filter((f) => !selected.has(f.id)), selectedIds: [] }));
    },
    duplicateSelected() {
      const { fields, selectedIds, document } = get();
      const sources = fields.filter((f) => selectedIds.includes(f.id));
      if (!sources.length || !document) return;
      const copies = cloneFields(sources, fields, undefined, document.pages);
      set({ fields: [...fields, ...copies], selectedIds: copies.map((f) => f.id) });
    },
    copySelected() {
      const { fields, selectedIds } = get();
      const copied = fields.filter((f) => selectedIds.includes(f.id));
      if (copied.length) set({ clipboard: copied });
    },
    paste(page) {
      const { fields, clipboard, document } = get();
      if (!clipboard.length || !document?.pages[page]) return;
      const copies = cloneFields(clipboard, fields, page, document.pages);
      set({ fields: [...fields, ...copies], selectedIds: copies.map((f) => f.id) });
    },

    select(ids) {
      set({ selectedIds: ids });
    },
    toggleSelected(id) {
      set((state) => ({
        selectedIds: state.selectedIds.includes(id)
          ? state.selectedIds.filter((s) => s !== id)
          : [...state.selectedIds, id],
      }));
    },
    setMode(mode) {
      set({ mode, selectedIds: [], activeTool: null, signingId: null });
    },
    setZoom(zoom) {
      set({ zoom: Math.round(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom)) * 100) / 100 });
    },
    setCurrentPage(currentPage) {
      set({ currentPage });
    },
    setActiveTool(activeTool) {
      set({ activeTool, selectedIds: [], pointer: "select" });
    },
    openSignature(signingId) {
      set({ signingId });
    },
    notify(kind, text) {
      set((state) => ({ notices: [...state.notices.slice(-4), { id: createId(), kind, text }] }));
    },
    dismissNotice(id) {
      set((state) => ({ notices: state.notices.filter((n) => n.id !== id) }));
    },
  })),
);
