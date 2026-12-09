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

// Connected walls share an anchor, and an anchor has exactly one position. The draft
// endpoint gives walls with exactly the same point a shared anchor again, so
// connections come back without a separate request.
export async function restoreWalls(snapshot: WallSnapshot, api: WallRestoreApi): Promise<Wall[]> {
  await api.clearWalls()
  if (snapshot.length === 0) return []
  try {
    return await api.createWallDraft(toDraftRequests(snapshot))
  } catch {
    return await api.createWallDraft(toDraftRequests(snapshot))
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
