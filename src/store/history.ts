import type { StateCreator } from "zustand";

const LIMIT = 100;
const COALESCE_MS = 800;

export interface HistorySlice<T> {
  past: T[];
  future: T[];
  undo(): void;
  redo(): void;
  /** Groups every change until endTransaction() into one undo step. */
  beginTransaction(): void;
  endTransaction(): void;
  clearHistory(): void;
}

export type HistorySet<S> = (
  partial: Partial<S> | ((state: S) => Partial<S>),
  options?: { coalesce?: string },
) => void;

/**
 * Zustand middleware: records the previous values of `keys` whenever a change
 * made through `set` replaces one. Other state (selection, zoom, ...) is not tracked.
 */
export function withHistory<K extends string, S extends HistorySlice<Pick<S, K & keyof S>> & Record<K, unknown>>(
  keys: readonly (K & keyof S)[],
  config: (set: HistorySet<S>, get: () => S) => Omit<S, keyof HistorySlice<Pick<S, K & keyof S>>>,
): StateCreator<S> {
  type T = Pick<S, K & keyof S>;
  return (rawSet, get) => {
    let transactionStart: T | null = null;
    let last: { id: string; at: number } | null = null;

    const snapshot = () => Object.fromEntries(keys.map((k) => [k, get()[k]])) as T;
    const changed = (before: T) => keys.some((k) => !Object.is(before[k], get()[k]));
    const apply = (patch: object) => rawSet(patch as Partial<S>);
    const record = (previous: T) => apply({ past: [...get().past.slice(1 - LIMIT), previous], future: [] });

    const set: HistorySet<S> = (partial, options) => {
      const before = snapshot();
      rawSet(partial as Partial<S>);
      if (!changed(before) || transactionStart) return;
      const now = Date.now();
      const id = options?.coalesce;
      const merge = !!id && last?.id === id && now - last.at < COALESCE_MS;
      last = id ? { id, at: now } : null;
      if (!merge) record(before);
      else if (get().future.length) apply({ future: [] });
    };

    const step = (from: "past" | "future") => {
      const state = get();
      const stack = state[from];
      if (!stack.length || transactionStart) return;
      last = null;
      const to = from === "past" ? "future" : "past";
      apply({ ...stack[stack.length - 1], [from]: stack.slice(0, -1), [to]: [...state[to], snapshot()] });
    };

    const history: HistorySlice<T> = {
      past: [],
      future: [],
      undo: () => step("past"),
      redo: () => step("future"),
      beginTransaction() {
        transactionStart ??= snapshot();
      },
      endTransaction() {
        const start = transactionStart;
        transactionStart = null;
        last = null;
        if (start && changed(start)) record(start);
      },
      clearHistory() {
        transactionStart = null;
        last = null;
        apply({ past: [], future: [] });
      },
    };

    return { ...config(set, get), ...history } as S;
  };
}
