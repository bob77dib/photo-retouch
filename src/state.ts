import { defaultState, type EditState } from './pipeline';

export interface Store {
  get(): EditState;
  /**
   * Shallow-merges a patch and records the previous state for undo.
   * Calls with the same `coalesceKey` within COALESCE_MS of each other (a slider drag)
   * share one undo step.
   */
  set(patch: Partial<EditState>, coalesceKey?: string): void;
  undo(): void;
  /** Back to the default state (undoable). */
  reset(): void;
  subscribe(fn: () => void): () => void;
}

const MAX_HISTORY = 200;
const COALESCE_MS = 800;

export function createStore(initial: EditState): Store {
  let state = initial;
  const history: EditState[] = [];
  const subs = new Set<() => void>();
  let lastKey: string | undefined;
  let lastAt = 0;
  const notify = () => subs.forEach((f) => f());
  const push = () => {
    history.push(state);
    if (history.length > MAX_HISTORY) history.shift();
  };

  return {
    get: () => state,
    set(patch, coalesceKey) {
      const now = Date.now();
      const merge = coalesceKey !== undefined && coalesceKey === lastKey && now - lastAt < COALESCE_MS;
      if (!merge) push();
      lastKey = coalesceKey;
      lastAt = now;
      state = { ...state, ...patch };
      notify();
    },
    undo() {
      lastKey = undefined;
      const prev = history.pop();
      if (!prev) return;
      state = prev;
      notify();
    },
    reset() {
      lastKey = undefined;
      push();
      state = defaultState();
      notify();
    },
    subscribe(fn) {
      subs.add(fn);
      return () => { subs.delete(fn); };
    },
  };
}
