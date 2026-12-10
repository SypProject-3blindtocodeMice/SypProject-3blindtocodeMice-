// Each entry stores the state before and after one user action.

export type HistoryEntry<T> = {
  label: string
  before: T
  after: T
  group?: string       // entries with the same group close together in time are merged
  time: number         // ms timestamp, used for merging
}

export type History<T> = {
  past: HistoryEntry<T>[]    // undo
  future: HistoryEntry<T>[]  // redo
}

export type RecordOptions<T> = {
  limit?: number
  mergeWindowMs?: number
  isSame?: (a: T, b: T) => boolean
}

export const historyLimit = 100
export const mergeWindowMs = 1000

export function emptyHistory<T>(): History<T> {
  return { past: [], future: [] }
}

export const canUndo = <T,>(history: History<T>) => history.past.length > 0
export const canRedo = <T,>(history: History<T>) => history.future.length > 0

// Add a new action. Any new action makes the redo stack invalid, so it is cleared.
export function record<T>(history: History<T>, entry: HistoryEntry<T>, options: RecordOptions<T> = {}): History<T> {
  if (options.isSame?.(entry.before, entry.after)) return history
  const limit = options.limit ?? historyLimit
  const window = options.mergeWindowMs ?? mergeWindowMs
  const last = history.past.at(-1)
  const merge = history.future.length === 0
      && last !== undefined
      && entry.group !== undefined
      && last.group === entry.group
      && entry.time - last.time <= window
  if (merge && options.isSame?.(last.before, entry.after)) {
    return { past: history.past.slice(0, -1), future: [] }
  }
  const past = merge
    ? [...history.past.slice(0, -1), { ...entry, before: last.before }]
    : [...history.past, entry]
  return { past: past.slice(-limit), future: [] }
}

// Returns the entry to apply (entry.before) and the new history, or null if nothing to undo.
export function undo<T>(history: History<T>): { entry: HistoryEntry<T>; history: History<T> } | null {
  const entry = history.past.at(-1)
  if (!entry) return null
  return { entry, history: { past: history.past.slice(0, -1), future: [...history.future, entry] } }
}

// Returns the entry to apply (entry.after) and the new history, or null if nothing to redo.
export function redo<T>(history: History<T>): { entry: HistoryEntry<T>; history: History<T> } | null {
  const entry = history.future.at(-1)
  if (!entry) return null
  return { entry, history: { past: [...history.past, entry], future: history.future.slice(0, -1) } }
}
