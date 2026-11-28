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
 * Zustand middleware: records the previous value of `key` whenever a change made
 * through `set` replaces it. Other state (selection, zoom, ...) is not tracked.
 */
export function withHistory<K extends string, T, S extends HistorySlice<T> & Record<K, T>>(
  key: K,
  config: (set: HistorySet<S>, get: () => S) => Omit<S, keyof HistorySlice<T>>,
): StateCreator<S> {
  return (rawSet, get) => {
    let transactionStart: { value: T } | null = null;
    let last: { id: string; at: number } | null = null;

    const apply = (patch: Partial<HistorySlice<T> & Record<K, T>>) => rawSet(patch as unknown as Partial<S>);
    const record = (previous: T) =>
      apply({ past: [...get().past.slice(1 - LIMIT), previous], future: [] } as Partial<HistorySlice<T> & Record<K, T>>);

    const set: HistorySet<S> = (partial, options) => {
      const before = get()[key] as T;
      rawSet(partial as Partial<S>);
      if (Object.is(before, get()[key]) || transactionStart) return;
      const now = Date.now();
      const id = options?.coalesce;
      const merge = !!id && last?.id === id && now - last.at < COALESCE_MS;
      last = id ? { id, at: now } : null;
      if (!merge) record(before);
      else if (get().future.length) apply({ future: [] } as Partial<HistorySlice<T> & Record<K, T>>);
    };

    const step = (from: "past" | "future") => {
      const state = get();
      const stack = state[from];
      if (!stack.length || transactionStart) return;
      last = null;
      const current = state[key] as T;
      apply({
        [key]: stack[stack.length - 1],
        [from]: stack.slice(0, -1),
        [from === "past" ? "future" : "past"]: [...state[from === "past" ? "future" : "past"], current],
      } as unknown as Partial<HistorySlice<T> & Record<K, T>>);
    };

    const history: HistorySlice<T> = {
      past: [],
      future: [],
      undo: () => step("past"),
      redo: () => step("future"),
      beginTransaction() {
        transactionStart ??= { value: get()[key] as T };
      },
      endTransaction() {
        const start = transactionStart;
        transactionStart = null;
        last = null;
        if (start && !Object.is(start.value, get()[key])) record(start.value);
      },
      clearHistory() {
        transactionStart = null;
        last = null;
        apply({ past: [], future: [] } as Partial<HistorySlice<T> & Record<K, T>>);
      },
    };

    return { ...config(set, get), ...history } as S;
  };
}
