import type { Opening } from './opening.ts'
import type { PolygonWall } from './polygon-wall.ts'
import type { Wall } from './wall.ts'

// Each edit replaces only the changed collections; snapshots may share unmodified items.
export type WorkspaceGeometry = { walls: Wall[]; polygonWalls: PolygonWall[]; openings: Opening[] }

export const emptyGeometry = (): WorkspaceGeometry => ({ walls: [], polygonWalls: [], openings: [] })

function sameItems<T extends { id: string }>(a: T[], b: T[], equal: (a: T, b: T) => boolean) {
  if (a === b) return true
  if (a.length !== b.length) return false
  const byId = new Map(b.map((item) => [item.id, item]))
  return a.every((item) => {
    const other = byId.get(item.id)
    return other !== undefined && (item === other || equal(item, other))
  })
}

export function sameGeometry(a: WorkspaceGeometry, b: WorkspaceGeometry) {
  return sameItems(a.walls, b.walls, (x, y) => x.name === y.name && x.height === y.height &&
    x.thickness === y.thickness && x.tiltDegrees === y.tiltDegrees &&
    x.startAnchorId === y.startAnchorId && x.endAnchorId === y.endAnchorId &&
    x.start.x === y.start.x && x.start.z === y.start.z && x.end.x === y.end.x && x.end.z === y.end.z) &&
    sameItems(a.polygonWalls, b.polygonWalls, (x, y) => x.name === y.name && x.height === y.height &&
      x.outline.length === y.outline.length && x.outline.every((p, i) => p.x === y.outline[i].x && p.z === y.outline[i].z)) &&
    sameItems(a.openings, b.openings, (x, y) => x.hostWallId === y.hostWallId && x.kind === y.kind &&
      x.offset === y.offset && x.width === y.width && x.height === y.height && x.sillHeight === y.sillHeight)
}
