import type { Wall } from './wall.ts'

export type OpeningKind = 'door' | 'window'
export type OpeningEdit = {
  kind: OpeningKind
  hostWallId: string
  offset: number
  width: number
  height: number
  sillHeight: number
}
export type Opening = OpeningEdit & { id: string }
type OpeningHost = Pick<Wall, 'id' | 'length' | 'height' | 'tiltDegrees'>
export type OpeningSize = Pick<OpeningEdit, 'width' | 'height' | 'sillHeight'>

export const openingLabels = { door: 'Door', window: 'Window' } as const
const fitTolerance = 1e-9 // Matches backend opening bounds and overlap checks.
export const openingDefaults: Record<OpeningKind, OpeningSize> = {
  door: { width: 0.9, height: 2.0, sillHeight: 0 },
  window: { width: 1.2, height: 0.9, sillHeight: 0.9 },
}

export function openingProblem(edit: OpeningEdit, host: OpeningHost, openings: readonly Opening[], id?: string): string | null {
  const { offset, width, height, sillHeight } = edit
  if (host.tiltDegrees !== 0 || host.id !== edit.hostWallId) return 'Choose an upright straight wall.'
  if (![offset, width, height, sillHeight].every(Number.isFinite) || width <= 0 || height <= 0 || offset < 0 || sillHeight < 0)
    return 'Enter a positive width and height and nonnegative positions.'
  if (edit.kind === 'door' && sillHeight !== 0) return 'A door must start at floor level.'
  if (!openingFits(edit, host)) return 'The opening must fit within the wall.'
  const others = openings.filter((item) => item.hostWallId === host.id && item.id !== id)
  if (others.some((item) => item.offset + item.width - offset > fitTolerance && offset + width - item.offset > fitTolerance &&
    item.sillHeight + item.height - sillHeight > fitTolerance && sillHeight + height - item.sillHeight > fitTolerance))
    return 'Openings on the same wall cannot overlap.'
  return others.length >= 64 ? 'A wall can have at most 64 openings.' : null
}

export function openingFits({ offset, width, sillHeight, height }: OpeningEdit, host: OpeningHost): boolean {
  return offset + width - host.length <= fitTolerance && sillHeight + height - host.height <= fitTolerance
}

const fitTo = (value: number, max: number) => Math.max(0, Math.min(Math.round(value * 100) / 100, max))

export function openingAt(host: OpeningHost, kind: OpeningKind, along: number, pointerHeight: number | null,
  size = openingDefaults[kind]): OpeningEdit {
  return {
    hostWallId: host.id, kind, width: size.width, height: size.height,
    offset: fitTo(along - size.width / 2, host.length - size.width),
    sillHeight: kind === 'door' ? 0
      : pointerHeight === null ? size.sillHeight : fitTo(pointerHeight - size.height / 2, host.height - size.height),
  }
}

export type WallPanel = { left: number; right: number; bottom: number; top: number }

// Partition the wall-local X/Y face into solid rectangles, then the viewer gives
// each rectangle the full wall depth. This also handles holes touching the
// floor, ends, ceiling, or one another without special mesh boolean cases.
export function solidWallPanels(length: number, height: number, openings: readonly OpeningEdit[]): WallPanel[] {
  const holes = openings.map(({ offset, width, sillHeight, height: openingHeight }) => ({
    left: Math.max(0, offset), right: Math.min(length, offset + width),
    bottom: Math.max(0, sillHeight), top: Math.min(height, sillHeight + openingHeight),
  })).filter((hole) => hole.left < hole.right && hole.bottom < hole.top)
    .sort((a, b) => a.bottom - b.bottom)
  const columns = [...new Set([0, length, ...holes.flatMap(({ left, right }) => [left, right])])].sort((a, b) => a - b)
  const result: WallPanel[] = []
  for (let index = 1; index < columns.length; index++) {
    const left = columns[index - 1]
    const right = columns[index]
    let bottom = 0
    for (const hole of holes) {
      if (hole.left >= right || hole.right <= left) continue
      if (bottom < hole.bottom) result.push({ left, right, bottom, top: hole.bottom })
      bottom = Math.max(bottom, hole.top)
    }
    if (bottom < height) result.push({ left, right, bottom, top: height })
  }
  return result
}
