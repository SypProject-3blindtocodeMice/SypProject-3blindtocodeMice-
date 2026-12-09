import type { Point2 } from './wall.ts'

export const polygonCornerLimit = 128

export type PolygonWallEdit = {
  name: string
  height: number
  outline: readonly Point2[]
}

export type PolygonWall = PolygonWallEdit & { id: string }

export function movePolygonCorner(outline: readonly Point2[], index: number, point: Point2): Point2[] {
  return outline.map((corner, i) => i === index ? point : corner)
}
