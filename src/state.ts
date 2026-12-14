import { defaultState, type EditState } from './pipeline';

export interface Store {
  get(): EditState;
  /** Shallow-merges a patch. Records the previous state for undo. */
  set(patch: Partial<EditState>): void;
  undo(): void;
  /** Back to the default state (undoable). */
  reset(): void;
  subscribe(fn: () => void): () => void;
}

const MAX_HISTORY = 200;

export function createStore(initial: EditState): Store {
  let state = initial;
  const history: EditState[] = [];
  const subs = new Set<() => void>();
  const notify = () => subs.forEach((f) => f());
  const push = () => {
    history.push(state);
    if (history.length > MAX_HISTORY) history.shift();
  };

  return {
    get: () => state,
    set(patch) {
      push();
      state = { ...state, ...patch };
      notify();
    },
    undo() {
      const prev = history.pop();
      if (!prev) return;
      state = prev;
      notify();
    },
    reset() {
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
