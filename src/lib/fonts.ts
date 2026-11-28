import { PDFDocument, PDFFont, StandardFonts } from "@cantoo/pdf-lib";
import fontkit from "@cantoo/fontkit";
import { levelsOf, visualOrder, type Leveled } from "./bidi";
import type { FontFamily } from "./types";

/** Returns the bytes of a bundled font file such as "NotoSans.ttf". */
export type FontLoader = (file: string) => Promise<Uint8Array>;

const STANDARD: Record<FontFamily, StandardFonts> = {
  Helvetica: StandardFonts.Helvetica,
  Times: StandardFonts.TimesRoman,
  Courier: StandardFonts.Courier,
};

interface Fallback {
  file: string;
  /** Needs glyph shaping, which only survives in a subsetted embed. */
  shaped?: boolean;
  matches: RegExp;
}

/** Tried in order; only the fonts a document actually needs are downloaded. */
const FALLBACKS: Fallback[] = [
  { file: "NotoSansKR.ttf", matches: /\p{Script=Hangul}/u },
  {
    file: "NotoSansSC.ttf",
    matches: /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Bopomofo}　-〿＀-￯]/u,
  },
  { file: "NotoSansArabic.ttf", shaped: true, matches: /\p{Script=Arabic}/u },
  { file: "NotoSansHebrew.ttf", matches: /\p{Script=Hebrew}/u },
  { file: "NotoSansThai.ttf", matches: /\p{Script=Thai}/u },
  { file: "NotoSansDevanagari.ttf", shaped: true, matches: /\p{Script=Devanagari}/u },
  { file: "NotoEmoji.ttf", matches: /[\p{Extended_Pictographic}\p{Regional_Indicator}]/u },
  { file: "NotoSans.ttf", matches: /[^]/u },
  // Arrows, operators and dingbats the text font lacks.
  { file: "NotoSansMath.ttf", matches: /[\p{S}\p{P}]/u },
  { file: "NotoSansSymbols2.ttf", matches: /[\p{S}\p{P}]/u },
  { file: "NotoEmoji.ttf", matches: /[\p{S}\p{P}]/u },
];

/** Emoji joiners and variation selectors have no use in a monochrome font. */
const IGNORED = /[‍︎️\u{1f3fb}-\u{1f3ff}]/gu;

export interface Run {
  text: string;
  font: PDFFont;
}

interface Embedded {
  font: PDFFont;
  chars: Set<number>;
}

export class Fonts {
  readonly warnings: Set<string>;
  private embedded = new Map<string, Promise<Embedded>>();
  private used = new Set<PDFFont>();
  private files = new Map<string, Promise<Uint8Array>>();

  constructor(
    private doc: PDFDocument,
    private load: FontLoader | undefined,
    warnings: Set<string>,
  ) {
    this.warnings = warnings;
    doc.registerFontkit(fontkit as unknown as Parameters<PDFDocument["registerFontkit"]>[0]);
  }

  private embed(key: string, create: () => Promise<PDFFont>): Promise<Embedded> {
    let entry = this.embedded.get(key);
    if (!entry) {
      entry = create().then((font) => ({ font, chars: new Set(font.getCharacterSet()) }));
      this.embedded.set(key, entry);
    }
    return entry;
  }

  private standard(family: FontFamily) {
    return this.embed(family, () => this.doc.embedFont(STANDARD[family]));
  }

  private fallback(fallback: Fallback, subset: boolean) {
    return this.embed(`${fallback.file}:${subset}`, async () => {
      if (!this.load) throw new Error("No font loader was provided.");
      let bytes = this.files.get(fallback.file);
      if (!bytes) this.files.set(fallback.file, (bytes = this.load(fallback.file)));
      return this.doc.embedFont(await bytes, { subset });
    });
  }

  private use(font: PDFFont) {
    this.used.add(font);
    return font;
  }

  /** Every font that ended up in the output. */
  usedFonts() {
    return [...this.used];
  }

  private async findFallback(ch: string, subset: boolean) {
    if (!this.load) return null;
    for (const candidate of FALLBACKS) {
      if (!candidate.matches.test(ch)) continue;
      const entry = await this.fallback(candidate, subset || !!candidate.shaped);
      if (entry.chars.has(ch.codePointAt(0)!)) return { candidate, entry };
    }
    return null;
  }

  /**
   * Splits one line into runs, in visual order, that each have a font able to
   * draw them. For baking into page content or a custom field appearance.
   */
  async runs(line: string, family: FontFamily, fieldName: string): Promise<Run[]> {
    const primary = await this.standard(family);
    const text = line.replace(IGNORED, "");
    const levels = levelsOf(text);
    const logical: Leveled<PDFFont>[] = [];
    const push = (ch: string, font: PDFFont, level: number) => {
      const last = logical[logical.length - 1];
      if (last?.key === font && last.level === level) last.text += ch;
      else logical.push({ text: ch, level, key: this.use(font) });
    };
    let previous: Embedded | null = null;
    for (const [i, ch] of [...text].entries()) {
      const code = ch.codePointAt(0)!;
      // Spaces stay with the surrounding script so words are not split apart.
      if (ch === " " && previous?.chars.has(code)) {
        push(ch, previous.font, levels[i]);
        continue;
      }
      if (primary.chars.has(code)) {
        previous = primary;
        push(ch, primary.font, levels[i]);
        continue;
      }
      const found = await this.findFallback(ch, true);
      if (found) {
        previous = found.entry;
        push(ch, found.entry.font, levels[i]);
      } else {
        this.warnings.add(`"${fieldName}": no bundled font can draw "${ch}", so it became "?".`);
        push("?", primary.font, levels[i]);
      }
    }
    if (!logical.length) return [{ text: "", font: this.use(primary.font) }];
    return visualOrder(logical).map((run) => ({ text: run.text, font: run.key }));
  }

  /** Whether one field font cannot show all of `text` (or would not order it). */
  async needsRuns(text: string, family: FontFamily): Promise<boolean> {
    if (!this.load) return false;
    const primary = await this.standard(family);
    const plain = [...text.replace(IGNORED, "").replace(/[\n\r\t]/g, "")];
    const missing = plain.filter((ch) => !primary.chars.has(ch.codePointAt(0)!));
    if (!missing.length) return false;
    // Mixed direction text needs reordering even when one font covers it.
    if (levelsOf(plain.join("")).some((level) => level > 0) && plain.some((c) => /[A-Za-z0-9]/.test(c))) return true;
    for (const ch of missing) {
      const found = await this.findFallback(ch, false);
      if (found && plain.every((c) => found.entry.chars.has(c.codePointAt(0)!))) return false;
    }
    return true;
  }

  /**
   * One font for a form field, which cannot mix fonts. The stored value is never
   * altered; only characters the chosen font lacks will not be visible.
   */
  async forField(text: string, family: FontFamily, fieldName: string): Promise<PDFFont> {
    const primary = await this.standard(family);
    const plain = text.replace(IGNORED, "").replace(/[\n\r\t]/g, "");
    const missing = [...plain].filter((ch) => !primary.chars.has(ch.codePointAt(0)!));
    if (!missing.length) return this.use(primary.font);

    // Pick the font that covers the most of the text.
    let best: { entry: Embedded; covered: number; shaped?: boolean } | null = null;
    const tried = new Set<string>();
    for (const ch of missing) {
      // Fillable fields embed whole fonts so people can type further characters.
      const found = await this.findFallback(ch, false);
      if (!found || tried.has(found.candidate.file)) continue;
      tried.add(found.candidate.file);
      const covered = [...plain].filter((c) => found.entry.chars.has(c.codePointAt(0)!)).length;
      if (!best || covered > best.covered) best = { entry: found.entry, covered, shaped: found.candidate.shaped };
    }
    if (!best || best.covered < plain.length) {
      this.warnings.add(`"${fieldName}": mixed scripts display correctly now, but may not after editing in another viewer.`);
    }
    if (best?.shaped) {
      this.warnings.add(`"${fieldName}": viewers may not display newly typed text correctly in this script.`);
    }
    if (best) return this.use(best.entry.font);
    // Nothing covers them. An embedded font shows a blank box where the
    // standard one would abort the export.
    if (!this.load) throw new Error(`"${fieldName}" needs a Unicode font, but none could be loaded.`);
    return this.use((await this.fallback(FALLBACKS.find((f) => f.file === "NotoSans.ttf")!, false)).font);
  }
}
