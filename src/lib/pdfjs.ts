// Browser-only. PDF.js touches DOM globals at import time, so load it lazily.
// The "legacy" build carries polyfills for browsers a release or two behind.
import { BASE_PATH } from "./assets";

type PdfJs = typeof import("pdfjs-dist");

const ASSETS = `${BASE_PATH}/pdfjs/`;
let loading: Promise<PdfJs> | null = null;

export function loadPdfJs(): Promise<PdfJs> {
  loading ??= import("pdfjs-dist/legacy/build/pdf.mjs").then((pdfjs) => {
    pdfjs.GlobalWorkerOptions.workerSrc = `${ASSETS}pdf.worker.min.mjs`;
    return pdfjs;
  });
  return loading;
}

export const documentOptions = {
  cMapUrl: `${ASSETS}cmaps/`,
  cMapPacked: true,
  standardFontDataUrl: `${ASSETS}standard_fonts/`,
  wasmUrl: `${ASSETS}wasm/`,
};
