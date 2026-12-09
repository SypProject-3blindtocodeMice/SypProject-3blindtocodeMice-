export type Point2 = { x: number; z: number }
export type SegmentWall = {
  kind?: 'segment' | string
  id: string
  name: string
  start: Point2
  end: Point2
  height: number
  thickness: number
  tiltDegrees: number
  startAnchorId: string
  endAnchorId: string
  length: number
  points?: Point2[] | null
}
export type PolygonWall = {
  kind: 'polygon'
  id: string
  name: string
  start?: null
  end?: null
  height: number
  thickness: number
  tiltDegrees: number
  startAnchorId?: null
  endAnchorId?: null
  length: number
  points: Point2[]
}
export type Wall = SegmentWall | PolygonWall

export const isPolygonWall = (wall: Wall): wall is PolygonWall => wall.kind === 'polygon'

export type CreateWallRequest = { name: string; kind?: 'segment' | 'polygon'; start?: Point2; end?: Point2; height: number; thickness: number; tiltDegrees?: number; points?: Point2[] }
export type UpdateWallRequest = { name: string; kind?: 'segment' | 'polygon'; start?: Point2; end?: Point2; height: number; thickness: number; tiltDegrees?: number; points?: Point2[] }

export type WallDimensions = Pick<Wall, 'height' | 'thickness'>
export const defaultWallDimensions: Readonly<WallDimensions> = { height: 2.5, thickness: 0.15 }

// Match WallService: both dimensions must be finite and strictly positive.
export function parseWallDimension(value: string): number | null {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? number : null
}

export function parseWallDimensions(fields: { height: string; thickness: string }): WallDimensions | null {
  const height = parseWallDimension(fields.height)
  const thickness = parseWallDimension(fields.thickness)
  return height !== null && thickness !== null ? { height, thickness } : null
}

export const endpointSnapDistance = 0.2 // metres; matches WallService
export type WallEndpoint = 'start' | 'end'
export const wallEndpoints = ['start', 'end'] as const

export function wallAtEndpoint(point: Point2, walls: readonly Wall[]): Wall | undefined {
  return walls.find((wall) => !isPolygonWall(wall) && wallEndpoints.some((end) => wall[end].x === point.x && wall[end].z === point.z))
}

const anchorId = (wall: SegmentWall, endpoint: WallEndpoint) => endpoint === 'start' ? wall.startAnchorId : wall.endAnchorId

export function connectedEndpoints(wall: Wall, endpoint: WallEndpoint, walls: Wall[]) {
  if (isPolygonWall(wall)) return []
  const id = anchorId(wall, endpoint)
  return walls.filter((other): other is SegmentWall => !isPolygonWall(other) && other.id !== wall.id).flatMap((other) =>
    wallEndpoints.filter((side) => anchorId(other, side) === id).map((side) => ({ wall: other, endpoint: side })))
}

export function nearestEndpoint(point: Point2, candidates: readonly Point2[]): Point2 | null {
  let closest: Point2 | null = null
  let best = endpointSnapDistance
  for (const candidate of candidates) {
    const distance = Math.hypot(candidate.x - point.x, candidate.z - point.z)
    if (distance <= endpointSnapDistance && (!closest || distance < best)) {
      closest = candidate
      best = distance
    }
  }
  return closest
}

export function snapCandidates(walls: Wall[]): Point2[] {
  const anchors = new Map(walls.filter((w): w is SegmentWall => !isPolygonWall(w)).flatMap((wall) => wallEndpoints.map((side) => [anchorId(wall, side), wall[side]] as const)))
  return [...anchors].sort(([a], [b]) => a.localeCompare(b)).map(([, point]) => point)
}

export function wallFromEndpoints(wall: SegmentWall, start: Point2, end: Point2): SegmentWall {
  return { ...wall, start, end, length: Math.hypot(end.x - start.x, end.z - start.z) }
}

export function moveWall(wall: Wall, dx: number, dz: number): Wall {
  if (isPolygonWall(wall)) return { ...wall, points: wall.points.map(p => ({ x: p.x + dx, z: p.z + dz })) }
  return wallFromEndpoints(wall, { x: wall.start.x + dx, z: wall.start.z + dz }, { x: wall.end.x + dx, z: wall.end.z + dz })
}

export function turnWall(wall: Wall, degrees: number): Wall {
  if (isPolygonWall(wall)) {
    const cx = wall.points.reduce((s, p) => s + p.x, 0) / wall.points.length
    const cz = wall.points.reduce((s, p) => s + p.z, 0) / wall.points.length
    const a = degrees * Math.PI / 180
    return { ...wall, points: wall.points.map(p => { const dx = p.x - cx; const dz = p.z - cz; return { x: cx + dx * Math.cos(a) - dz * Math.sin(a), z: cz + dx * Math.sin(a) + dz * Math.cos(a) } }) }
  }
  const angle = degrees * Math.PI / 180
  const dx = wall.end.x - wall.start.x
  const dz = wall.end.z - wall.start.z
  return wallFromEndpoints(wall, wall.start, { x: wall.start.x + dx * Math.cos(angle) - dz * Math.sin(angle), z: wall.start.z + dx * Math.sin(angle) + dz * Math.cos(angle) })
}

export function tipWall(wall: Wall, degrees: number): Wall {
  return { ...wall, tiltDegrees: Math.max(-90, Math.min(90, wall.tiltDegrees + degrees)) }
}
