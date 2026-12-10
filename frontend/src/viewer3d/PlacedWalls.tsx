import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { Group } from 'three'
import { movePolygonCorner, translatePolygonOutline, type PolygonWall } from '../model/polygon-wall'
import { moveWall, previewWallEdit, type Point2, type Wall } from '../model/wall'
import { usePlanPointer } from './plan-pointer'
import { PolygonOutline, PolygonWallMesh } from './PolygonWall'
import { WallMesh } from './WallMesh'

type DragTarget = { id: string; kind: 'straight' | 'polygon' }
  | { id: string; kind: 'corner'; index: number; point: Point2 }

export type WallDragChange = { id: string; kind: 'straight' | 'polygon'; dx: number; dz: number }
  | { id: string; kind: 'corner'; index: number; point: Point2 }

type Drag = {
  pointerId: number
  screenX: number
  screenY: number
  start: Point2
  target: DragTarget
}

type PlacedWallsProps = {
  walls: Wall[]
  polygons: PolygonWall[]
  selectedWallId: string | null
  onSelect?: (id: string) => void
  plan: boolean
  editor: {
    disabled: boolean
    onBegin: (id: string) => boolean
    onEnd: (change: WallDragChange | null) => void
  }
}

const dragThreshold = 4

export function PlacedWalls({ walls, polygons, selectedWallId, onSelect, plan, editor }: PlacedWallsProps) {
  const { canvas, pointAt, rayAt, nearestCorner } = usePlanPointer()
  const meshes = useRef<Group>(null)
  const drag = useRef<Drag | null>(null)
  const [preview, setPreview] = useState<WallDragChange | null>(null)
  const selectedPolygon = polygons.find((wall) => wall.id === selectedWallId)

  const begin = useEffectEvent((event: PointerEvent) => {
    if (!onSelect || editor.disabled || drag.current || !event.isPrimary || event.button !== 0
      || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false
    const start = pointAt(event)
    if (!start) return false

    let target: DragTarget
    const corner = selectedPolygon ? nearestCorner(event, selectedPolygon.outline) : -1
    if (selectedPolygon && corner >= 0) {
      target = { id: selectedPolygon.id, kind: 'corner', index: corner, point: selectedPolygon.outline[corner] }
    } else {
      // Touch still pans with one finger. Only a selected corner handle intercepts it.
      if (event.pointerType === 'touch' || !meshes.current) return false
      meshes.current.updateWorldMatrix(true, true)
      const hit = rayAt(event)?.intersectObject(meshes.current, true)[0]
      const id: unknown = hit?.object.userData.wallId
      if (typeof id !== 'string') return false
      target = { id, kind: polygons.some((wall) => wall.id === id) ? 'polygon' : 'straight' }
    }

    if (!editor.onBegin(target.id)) return false
    // Reserve the gesture before the camera's pan listener handles pointerdown.
    event.stopImmediatePropagation()
    event.preventDefault()
    canvas.setPointerCapture(event.pointerId)
    drag.current = { pointerId: event.pointerId, screenX: event.clientX, screenY: event.clientY, start, target }
    return true
  })

  function candidate(event: PointerEvent, gesture: Drag): WallDragChange | null {
    if (Math.hypot(event.clientX - gesture.screenX, event.clientY - gesture.screenY) < dragThreshold) return null
    const point = pointAt(event)
    if (!point) return null
    const dx = point.x - gesture.start.x
    const dz = point.z - gesture.start.z
    const { id, kind } = gesture.target
    if (kind === 'corner') {
      const { index, point: original } = gesture.target
      return { id, kind, index, point: { x: original.x + dx, z: original.z + dz } }
    }
    return { id, kind, dx, dz }
  }

  const move = useEffectEvent((event: PointerEvent) => {
    if (drag.current?.pointerId === event.pointerId) setPreview(candidate(event, drag.current))
  })

  const finish = useEffectEvent((event?: PointerEvent, apply = false) => {
    const gesture = drag.current
    if (!gesture || (event && gesture.pointerId !== event.pointerId)) return
    const change = apply && event ? candidate(event, gesture) : null
    drag.current = null
    if (canvas.hasPointerCapture(gesture.pointerId)) canvas.releasePointerCapture(gesture.pointerId)
    setPreview(null)
    editor.onEnd(change)
  })

  useEffect(() => {
    if (!plan) return
    let suppressClick = false
    function down(event: PointerEvent) {
      if (event.isPrimary) suppressClick = begin(event)
    }
    function click(event: MouseEvent) {
      if (!suppressClick) return
      suppressClick = false
      // The press already selected the wall. Don't let a click after release deselect it.
      event.stopImmediatePropagation()
    }
    const track = (event: PointerEvent) => move(event)
    const up = (event: PointerEvent) => finish(event, true)
    const cancel = (event: PointerEvent) => finish(event)
    const blur = () => finish()
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || !drag.current) return
      event.preventDefault()
      finish()
    }
    canvas.addEventListener('pointerdown', down, true)
    canvas.addEventListener('click', click, true)
    canvas.addEventListener('lostpointercapture', cancel)
    window.addEventListener('pointermove', track)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('blur', blur)
    window.addEventListener('keydown', escape)
    return () => {
      canvas.removeEventListener('pointerdown', down, true)
      canvas.removeEventListener('click', click, true)
      canvas.removeEventListener('lostpointercapture', cancel)
      window.removeEventListener('pointermove', track)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('blur', blur)
      window.removeEventListener('keydown', escape)
      finish()
    }
  }, [canvas, plan])

  const movingWall = preview?.kind === 'straight' ? walls.find((wall) => wall.id === preview.id) : undefined
  const displayedWalls = movingWall && preview?.kind === 'straight'
    ? previewWallEdit(walls, moveWall(movingWall, preview.dx, preview.dz)) : walls
  const movingPolygon = preview?.kind === 'polygon' ? polygons.find((wall) => wall.id === preview.id) : undefined
  const translatedOutline = movingPolygon && preview?.kind === 'polygon'
    ? translatePolygonOutline(movingPolygon.outline, preview.dx, preview.dz) : null
  const selectedOutline = selectedPolygon && (preview?.id !== selectedPolygon.id ? selectedPolygon.outline
    : preview.kind === 'corner' ? movePolygonCorner(selectedPolygon.outline, preview.index, preview.point)
      : translatedOutline ?? selectedPolygon.outline)

  return <>
    <group ref={meshes}>
      {displayedWalls.map((wall) => <WallMesh key={wall.id} wall={wall} selected={wall.id === selectedWallId} onSelect={onSelect} />)}
      {polygons.map((wall) => <PolygonWallMesh key={wall.id}
        wall={wall.id === movingPolygon?.id && translatedOutline ? { ...wall, outline: translatedOutline } : wall}
        selected={wall.id === selectedWallId} onSelect={onSelect} />)}
    </group>
    {plan && onSelect && selectedOutline && <PolygonOutline points={selectedOutline} closed />}
  </>
}
