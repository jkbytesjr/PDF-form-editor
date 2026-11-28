// Browser-only workflows that tie the store to the PDF libraries.
import { useFormStore } from "@/store/useFormStore";
import { blankGeometry, createBlankPdf, type PageSizeName } from "./blank";
import { createId } from "./fields";
import { baseName, downloadFile } from "./files";
import { parseProject, serializeProject } from "./project";
import type { FormField, PageGeometry } from "./types";

const MAX_BYTES = 100 * 1024 * 1024;

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

function confirmDiscard(): boolean {
  const { fields, savedFields } = useFormStore.getState();
  return fields === savedFields || window.confirm("Discard unsaved changes to the current form?");
}

async function openBytes(bytes: Uint8Array, fileName: string) {
  const [{ ingestPdf }, { loadPdfJs, documentOptions }] = await Promise.all([import("./ingest"), import("./pdfjs")]);
  const result = await ingestPdf(await loadPdfJs(), bytes, documentOptions);
  const store = useFormStore.getState();
  store.openDocument({ key: createId(), fileName, bytes: result.bytes, pages: result.pages }, result.fields);
  if (result.fields.length) {
    store.notify("info", `Detected ${result.fields.length} existing form field(s).`);
  }
  result.warnings.forEach((w) => store.notify("warning", w));
}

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
    store.openDocument(
      { key: createId(), fileName: `${baseName(file.name)}.pdf`, bytes, pages: project.pages },
      fields,
    );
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

export async function exportPdf(kind: "interactive" | "flattened") {
  const { document, fields, notify, markSaved } = useFormStore.getState();
  if (!document) return;
  try {
    const { exportInteractive, exportFlattened } = await import("./export");
    const run = kind === "interactive" ? exportInteractive : exportFlattened;
    const { bytes, warnings } = await run(document.bytes, document.pages, fields);
    const suffix = kind === "interactive" ? "fillable" : "flattened";
    downloadFile(bytes, `${baseName(document.fileName)}-${suffix}.pdf`, "application/pdf");
    markSaved();
    warnings.forEach((w) => notify("warning", w));
    const empty = fields.filter((f) => f.required && !(f.value ?? f.defaultValue));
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

export function saveProject() {
  const { document, fields, markSaved } = useFormStore.getState();
  if (!document) return;
  downloadFile(
    serializeProject(document.pages, fields),
    `${baseName(document.fileName)}.project.json`,
    "application/json",
  );
  markSaved();
}
