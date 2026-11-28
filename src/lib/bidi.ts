// Unicode bidirectional ordering for text drawn run by run.
import bidiFactory from "bidi-js";

const bidi = bidiFactory();
const RTL_LETTER = /[\p{Script=Arabic}\p{Script=Hebrew}]/u;

export interface Leveled<T> {
  text: string;
  level: number;
  key: T;
}

/** The embedding level of every code point in `text`. */
export function levelsOf(text: string): number[] {
  const { levels } = bidi.getEmbeddingLevels(text);
  const result: number[] = [];
  let index = 0;
  for (const ch of text) {
    result.push(levels[index]);
    index += ch.length;
  }
  return result;
}

/**
 * Puts logical-order runs into visual order (rule L2 of the algorithm) and fixes
 * up right-to-left runs. The font engine already reverses runs containing Arabic
 * or Hebrew letters; punctuation-only runs have to be reversed here.
 */
export function visualOrder<T>(runs: Leveled<T>[]): Leveled<T>[] {
  const ordered = runs.map((run) => {
    if (run.level % 2 === 0 || RTL_LETTER.test(run.text)) return run;
    const mirrored = [...run.text].reverse().map((c) => bidi.getMirroredCharacter(c) ?? c);
    return { ...run, text: mirrored.join("") };
  });
  const highest = Math.max(0, ...ordered.map((r) => r.level));
  for (let level = highest; level > 0; level--) {
    for (let i = 0; i < ordered.length; i++) {
      if (ordered[i].level < level) continue;
      let end = i;
      while (end + 1 < ordered.length && ordered[end + 1].level >= level) end++;
      ordered.splice(i, end - i + 1, ...ordered.slice(i, end + 1).reverse());
      i = end;
    }
  }
  return ordered;
}
