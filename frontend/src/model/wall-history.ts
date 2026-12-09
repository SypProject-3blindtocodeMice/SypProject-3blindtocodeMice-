import type { CreateWallRequest, Wall } from './wall.ts'

export type WallSnapshot = readonly Wall[]

export type WallRestoreApi = {
  clearWalls: () => Promise<void>
  createWallDraft: (walls: CreateWallRequest[]) => Promise<Wall[]>
}

// Everything the backend needs to rebuild a wall. no id => backend creates new ones
export function toDraftRequests(snapshot: WallSnapshot): CreateWallRequest[] {
  return snapshot.map(({ name, start, end, height, thickness, tiltDegrees }) => ({
    name, start: { ...start }, end: { ...end }, height, thickness, tiltDegrees,
  }))
}

export type RestoreOptions = {
  // The walls shown right now. If restoring fails after they were cleared, they are put back.
  current?: WallSnapshot
  shouldRetry?: (error: unknown) => boolean
  retryDelayMs?: number
}

// Thrown when restoring failed after the walls were already cleared.
// `rolledBack` holds the walls that were put back, or null if that failed too.
export class RestoreError extends Error {
  readonly cause: unknown
  readonly rolledBack: Wall[] | null

  constructor(cause: unknown, rolledBack: Wall[] | null) {
    super(cause instanceof Error ? cause.message : String(cause))
    this.cause = cause
    this.rolledBack = rolledBack
  }
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

// Creates the walls, and tries once more after a short pause if that fails.
async function createWithRetry(snapshot: WallSnapshot, api: WallRestoreApi, options: RestoreOptions): Promise<Wall[]> {
  if (snapshot.length === 0) return []
  try {
    return await api.createWallDraft(toDraftRequests(snapshot))
  } catch (error) {
    if (options.shouldRetry && !options.shouldRetry(error)) throw error
    await wait(options.retryDelayMs ?? 300)
    return await api.createWallDraft(toDraftRequests(snapshot))
  }
}

// Connected walls share an anchor, and an anchor has exactly one position. The draft
// endpoint gives walls with exactly the same point a shared anchor again, so
// connections come back without a separate request.
export async function restoreWalls(snapshot: WallSnapshot, api: WallRestoreApi, options: RestoreOptions = {}): Promise<Wall[]> {
  // If clearing fails, nothing has changed yet, so the error can simply be passed on.
  await api.clearWalls()
  try {
    return await createWithRetry(snapshot, api, options)
  } catch (error) {
    let rolledBack: Wall[] | null = null
    if (options.current) {
      try { rolledBack = await createWithRetry(options.current, api, options) } catch { /* Report the original error. */ }
    }
    throw new RestoreError(error, rolledBack)
  }
}

export type WallIdAliases = ReadonlyMap<string, string>

export const latestId = (aliases: WallIdAliases, id: string) => aliases.get(id) ?? id

// The backend returns the new walls in the same order we sent them
export function updateAliases(aliases: WallIdAliases, snapshot: WallSnapshot, restored: readonly Wall[]): Map<string, string> {
  const next = new Map(aliases)
  snapshot.forEach((wall, index) => {
    const newId = restored[index]?.id
    if (!newId) return
    const previous = latestId(aliases, wall.id)
    for (const [oldId, id] of next) if (id === previous) next.set(oldId, newId)
    next.set(wall.id, newId)
    next.set(previous, newId)
  })
  return next
}

// Finds the new ID of the selected wall, or null if it is not part of the restored state.
export function remapSelectedId(selectedId: string | null, snapshot: WallSnapshot, restored: readonly Wall[], aliases: WallIdAliases): string | null {
  if (selectedId === null) return null
  const index = snapshot.findIndex((wall) => latestId(aliases, wall.id) === selectedId)
  return index === -1 ? null : restored[index]?.id ?? null
}

// Which walls share each corner, written without IDs so two snapshots can be compared.
function connectionKey(snapshot: WallSnapshot): string[] {
  const groups = new Map<string, number[]>()
  snapshot.forEach((wall, index) => {
    for (const anchor of [wall.startAnchorId, wall.endAnchorId]) groups.set(anchor, [...(groups.get(anchor) ?? []), index])
  })
  return [...groups.values()].map((indexes) => indexes.join(',')).sort()
}

// True if nothing visible changed (IDs and order may differ).
// Used to skip history entries for actions that did nothing, like saving an unchanged form.
export function sameWalls(a: WallSnapshot, b: WallSnapshot): boolean {
  if (a.length !== b.length) return false
  const key = (snapshot: WallSnapshot) => {
    const text = (wall: Wall) => JSON.stringify(toDraftRequests([wall]))
    const sorted = [...snapshot].sort((x, y) => text(x).localeCompare(text(y)))
    return JSON.stringify([toDraftRequests(sorted), connectionKey(sorted)])
  }
  return key(a) === key(b)
}
