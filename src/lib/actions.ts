// Browser-only workflows that tie the store to the PDF libraries.
import { useFormStore } from "@/store/useFormStore";
import { blankGeometry, createBlankPdf, type PageSizeName } from "./blank";
import { createId, isStatic, makeField, uniqueName } from "./fields";
import { pickImage } from "./images";
import { baseName, downloadFile } from "./files";
import { parseProject, serializeProject } from "./project";
import type { FormField, PageGeometry } from "./types";

const MAX_BYTES = 100 * 1024 * 1024;

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

function confirmDiscard(): boolean {
  const { fields, savedFields } = useFormStore.getState();
  return fields === savedFields || window.confirm("Discard unsaved changes to the current form?");
}

export async function openBytes(data: Uint8Array, fileName: string, password?: string) {
  const [{ ingestPdf, PasswordError }, { loadPdfJs, documentOptions }] = await Promise.all([
    import("./ingest"),
    import("./pdfjs"),
  ]);
  const store = useFormStore.getState();
  try {
    const result = await ingestPdf(await loadPdfJs(), data, documentOptions, password);
    const { source, bytes, pages, imported, signed, encrypted, fields, warnings } = result;
    store.openDocument({ key: createId(), fileName, source, bytes, pages, imported, signed, encrypted }, fields);
    if (fields.length) store.notify("info", `Detected ${fields.length} existing form field(s).`);
    warnings.forEach((w) => store.notify("warning", w));
  } catch (error) {
    if (!(error instanceof PasswordError)) throw error;
    store.setLocked({ data, fileName, wrong: error.wrong });
  }
}

export async function unlock(password: string) {
  const { locked, notify, setLocked } = useFormStore.getState();
  if (!locked) return;
  try {
    await openBytes(locked.data, locked.fileName, password);
  } catch (error) {
    setLocked(null);
    notify("error", message(error));
  }
}

/** A document without any form of its own, such as a blank one. */
const plain = (bytes: Uint8Array, pages: PageGeometry[], fileName: string) => ({
  key: createId(),
  fileName,
  source: bytes,
  bytes,
  pages,
  imported: [],
  signed: false,
  encrypted: false,
});

export async function newBlankDocument(size: PageSizeName, count: number) {
  if (!confirmDiscard()) return;
  try {
    await openBytes(await createBlankPdf(blankGeometry(size, count)), "untitled-form.pdf");
  } catch (error) {
    useFormStore.getState().notify("error", message(error));
  }
}

const samePages = (a: PageGeometry[], b: PageGeometry[]) =>
  a.length === b.length && a.every((p, i) => p.rotation === b[i].rotation && p.viewBox.join() === b[i].viewBox.join());

async function loadProjectFile(file: File) {
  const project = parseProject(await file.text());
  const store = useFormStore.getState();

  if (!store.document) {
    const bytes = await createBlankPdf(project.pages);
    const fields = project.fields.filter((f) => f.page < project.pages.length);
    store.openDocument(plain(bytes, project.pages, `${baseName(file.name)}.pdf`), fields);
    return;
  }

  // Apply the template to the open PDF. This is one undoable step.
  if (store.fields.length && !window.confirm("Replace the current fields with the ones in this project?")) return;
  const { pages } = store.document;
  const { clampRect } = await import("./coords");
  const fitting: FormField[] = project.fields
    .filter((f) => f.page < pages.length)
    .map((f) => ({ ...f, ...clampRect(f, pages[f.page]) }));
  store.replaceFields(fitting);
  const dropped = project.fields.length - fitting.length;
  if (dropped) store.notify("warning", `${dropped} field(s) were skipped: this document has fewer pages.`);
  else if (!samePages(pages, project.pages)) {
    store.notify("warning", "The template was made for a different page layout. Check field positions.");
  }
}

export async function openFile(file: File) {
  const store = useFormStore.getState();
  try {
    if (file.size > MAX_BYTES) throw new Error("Files over 100 MB are not supported.");
    if (/\.json$/i.test(file.name) || file.type === "application/json") {
      await loadProjectFile(file);
    } else if (/\.pdf$/i.test(file.name) || file.type === "application/pdf") {
      if (!confirmDiscard()) return;
      await openBytes(new Uint8Array(await file.arrayBuffer()), file.name);
    } else {
      throw new Error("Choose a PDF or a project .json file.");
    }
  } catch (error) {
    store.notify("error", message(error));
  }
}

export async function exportPdf(kind: "interactive" | "flattened", password?: string) {
  const { document, fields, notify, markSaved } = useFormStore.getState();
  if (!document) return;
  try {
    const [{ exportInteractive, exportFlattened }, { fetchFont }] = await Promise.all([
      import("./export"),
      import("./assets"),
    ]);
    const run = kind === "interactive" ? exportInteractive : exportFlattened;
    const { bytes, warnings } = await run(document, fields, { loadFont: fetchFont, password });
    const suffix = kind === "interactive" ? "fillable" : "flattened";
    downloadFile(bytes, `${baseName(document.fileName)}-${suffix}.pdf`, "application/pdf");
    markSaved();
    warnings.forEach((w) => notify("warning", w));
    const empty = fields.filter((f) => !isStatic(f) && f.required && !(f.value ?? f.defaultValue));
    if (kind === "flattened" && empty.length) {
      // Radio groups count once, and only if no button in the group is chosen.
      const missing = new Set(
        empty
          .filter((f) => !fields.some((o) => o.name === f.name && o.type === f.type && (o.value ?? o.defaultValue)))
          .map((f) => f.name),
      );
      if (missing.size) notify("warning", `Required fields left empty: ${[...missing].join(", ")}`);
    }
  } catch (error) {
    notify("error", `Export failed: ${message(error)}`);
  }
}

export function saveProject(answers: boolean) {
  const { document, fields, markSaved } = useFormStore.getState();
  if (!document) return;
  downloadFile(
    serializeProject(document.pages, fields, { answers }),
    `${baseName(document.fileName)}.project.json`,
    "application/json",
  );
  markSaved();
}

/** Suggests fields from the page drawings and adds them as one undoable step. */
export async function detectFlatFields() {
  const { document, notify } = useFormStore.getState();
  if (!document) return;
  try {
    const [{ loadPdfJs, documentOptions }, { pageDrawing }, { detectFields, nameFrom }] = await Promise.all([
      import("./pdfjs"),
      import("./pageDrawing"),
      import("./detect"),
    ]);
    const pdfjs = await loadPdfJs();
    const task = pdfjs.getDocument({ ...documentOptions, data: document.bytes.slice() });
    const suggested: FormField[] = [];
    try {
      const pdf = await task.promise;
      for (let index = 0; index < pdf.numPages; index++) {
        const drawing = await pageDrawing(pdfjs, await pdf.getPage(index + 1), document.pages[index]);
        const existing = useFormStore.getState().fields;
        const names = [...existing, ...suggested].map((f) => f.name);
        for (const s of detectFields(drawing, existing.filter((f) => f.page === index))) {
          const stem = nameFrom(s.label, s.type);
          const name = names.includes(stem) || stem === s.type ? uniqueName(stem, names) : stem;
          names.push(name);
          const { type, x, y, width, height } = s;
          // Detected boxes are already printed on the page, so add no frame.
          suggested.push(
            makeField(type, {
              page: index,
              x,
              y,
              width,
              height,
              name,
              borderColor: null,
              backgroundColor: null,
              fontSize: Math.max(7, Math.min(12, Math.round(height * 0.65))),
            }),
          );
        }
      }
    } finally {
      await task.destroy();
    }
    // The document may have changed while pages were being read.
    if (useFormStore.getState().document?.key !== document.key) return;
    useFormStore.getState().addFields(suggested);
    notify(
      "info",
      suggested.length
        ? `Suggested ${suggested.length} field(s). Check them; Undo removes them all.`
        : "No fields found. Scanned pages have no drawing to read.",
    );
  } catch (error) {
    notify("error", `Detection failed: ${message(error)}`);
  }
}

export async function addBlankPage(where: "before" | "after") {
  const { document, fields, currentPage, notify, replaceDocument } = useFormStore.getState();
  if (!document) return;
  try {
    const { insertBlankPage } = await import("./pages");
    const at = where === "before" ? currentPage : currentPage + 1;
    const next = await insertBlankPage(document, fields, at, currentPage);
    // Ignore the result if something else changed the form meanwhile.
    const now = useFormStore.getState();
    if (now.document !== document || now.fields !== fields) return;
    replaceDocument(next.document, next.fields);
  } catch (error) {
    notify("error", message(error));
  }
}

/** Fills an image field (or replaces a picture) with a file the user chooses. */
export async function chooseImage(id: string) {
  const { notify } = useFormStore.getState();
  try {
    const picked = await pickImage();
    if (!picked) return;
    const { mode, setValue, setDefaultValue } = useFormStore.getState();
    if (mode === "fill") setValue(id, picked.dataUrl);
    else setDefaultValue(id, picked.dataUrl);
  } catch (error) {
    notify("error", message(error));
  }
}

/** Arms the picture tool with a chosen file; the next click places it. */
export async function insertPicture() {
  const { notify } = useFormStore.getState();
  try {
    const picked = await pickImage();
    if (!picked) return;
    // At most 240 points wide or tall to start with.
    const scale = Math.min(1, 240 / Math.max(picked.width, picked.height));
    useFormStore.getState().setActiveTool({
      id: "picture",
      type: "picture",
      label: "Image",
      patch: { defaultValue: picked.dataUrl, width: picked.width * scale, height: picked.height * scale },
    });
  } catch (error) {
    notify("error", message(error));
  }
}

/** Moves to the previous or next fillable field in reading order. */
export function stepField(direction: 1 | -1) {
  const { fields, selectedIds, mode, select } = useFormStore.getState();
  const order = fields
    .filter((f) => !isStatic(f))
    .sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x);
  if (!order.length) return;
  const focused = window.document.activeElement?.closest<HTMLElement>("[data-id]")?.dataset.id;
  const from = order.findIndex((f) => f.id === (focused ?? selectedIds[0]));
  const next = order[from < 0 ? (direction > 0 ? 0 : order.length - 1) : (from + direction + order.length) % order.length];
  select([next.id]);
  const element = window.document.querySelector<HTMLElement>(`[data-id="${next.id}"]`);
  element?.scrollIntoView({ block: "center", inline: "nearest" });
  if (mode === "fill") element?.querySelector<HTMLElement>("input, textarea, select, button")?.focus();
}
