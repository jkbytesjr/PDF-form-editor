// Copies the PDF.js worker, its runtime data and the Unicode fallback fonts into
// /public so they are served as plain static files (no bundler involvement, so no
// worker loading errors, and the worker always matches the installed library).
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const modules = join(root, "node_modules");
const source = join(modules, "pdfjs-dist");
const target = join(root, "public", "pdfjs");

rmSync(target, { recursive: true, force: true });
mkdirSync(target, { recursive: true });
cpSync(join(source, "legacy", "build", "pdf.worker.min.mjs"), join(target, "pdf.worker.min.mjs"));
for (const dir of ["cmaps", "standard_fonts", "wasm"]) {
  cpSync(join(source, dir), join(target, dir), { recursive: true });
}

// Noto fonts (SIL Open Font License), downloaded by the app only when needed.
const FONTS = {
  "noto-sans": "NotoSans",
  "noto-sans-sc": "NotoSansSC",
  "noto-sans-kr": "NotoSansKR",
  "noto-emoji": "NotoEmoji",
  "noto-sans-arabic": "NotoSansArabic",
  "noto-sans-hebrew": "NotoSansHebrew",
  "noto-sans-thai": "NotoSansThai",
  "noto-sans-devanagari": "NotoSansDevanagari",
  "noto-sans-math": "NotoSansMath",
  "noto-sans-symbols-2": "NotoSansSymbols2",
};
const fonts = join(root, "public", "fonts");
rmSync(fonts, { recursive: true, force: true });
mkdirSync(fonts, { recursive: true });
for (const [pkg, name] of Object.entries(FONTS)) {
  const from = join(modules, "@expo-google-fonts", pkg);
  cpSync(join(from, "400Regular", `${name}_400Regular.ttf`), join(fonts, `${name}.ttf`));
  cpSync(join(from, "LICENSE"), join(fonts, `${name}.LICENSE.txt`));
}
