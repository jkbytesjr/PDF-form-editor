// Adding pages to the open document.
import { PDFDocument } from "@cantoo/pdf-lib";
import { displaySize } from "./coords";
import { createId } from "./fields";
import type { FormField, LoadedDocument, PageGeometry } from "./types";

async function insert(bytes: Uint8Array, at: number, width: number, height: number) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  doc.insertPage(at, [width, height]);
  return doc.save({ updateFieldAppearances: false, rewrite: true });
}

/** A copy of the document with a blank page at index `at`, sized like `like`. */
export async function insertBlankPage(
  document: LoadedDocument,
  fields: FormField[],
  at: number,
  like: number,
): Promise<{ document: LoadedDocument; fields: FormField[] }> {
  if (document.signed) throw new Error("Pages cannot be added to a signed PDF without breaking its signature.");
  const { width, height } = displaySize(document.pages[like]);
  const bytes = await insert(document.bytes, at, width, height);
  const source = document.source === document.bytes ? bytes : await insert(document.source, at, width, height);
  const blank: PageGeometry = { viewBox: [0, 0, width, height], rotation: 0 };
  const shift = (f: FormField) => (f.page >= at ? { ...f, page: f.page + 1 } : f);
  return {
    document: {
      ...document,
      key: createId(),
      bytes,
      source,
      pages: [...document.pages.slice(0, at), blank, ...document.pages.slice(at)],
      imported: document.imported.map(shift),
    },
    fields: fields.map(shift),
  };
}
