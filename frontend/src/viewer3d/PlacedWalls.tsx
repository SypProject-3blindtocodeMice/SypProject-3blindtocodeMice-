import { useThree } from '@react-three/fiber'
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { PerspectiveCamera, Vector3, type Group } from 'three'
import type { Opening } from '../model/opening'
import { movePolygonCorner, translatePolygonOutline, type PolygonWall } from '../model/polygon-wall'
import { moveWall, previewWallEdit, type Point2, type Wall } from '../model/wall'
import { createPerspectiveFloorDrag } from './floor-drag'
import { usePlanPointer } from './plan-pointer'
import { PolygonOutline, PolygonWallMesh } from './PolygonWall'
import { WallMesh } from './WallMesh'
import { OpeningMarker } from './OpeningMarker'
import { OpeningPlacement, type OpeningPlacementControls } from './OpeningPlacement'

type DragTarget = { id: string; kind: 'straight' | 'polygon' }
  | { id: string; kind: 'corner'; index: number; point: Point2 }

export type WallDragChange = { id: string; kind: 'straight' | 'polygon'; dx: number; dz: number }
  | { id: string; kind: 'corner'; index: number; point: Point2 }

type Drag = {
  pointerId: number
  screenX: number
  screenY: number
  deltaAt: (event: PointerEvent) => Point2 | null
  target: DragTarget
}

type PlacedWallsProps = {
  walls: Wall[]
  polygons: PolygonWall[]
  openings: readonly Opening[]
  selectedOpeningId: string | null
  onSelectOpening?: (id: string) => void
  openingPlacement?: OpeningPlacementControls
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

export function PlacedWalls({ walls, polygons, openings, selectedOpeningId, onSelectOpening, openingPlacement,
  selectedWallId, onSelect, plan, editor }: PlacedWallsProps) {
  const { canvas, pointAt, rayAt, nearestCorner } = usePlanPointer()
  const get = useThree((state) => state.get)
  const meshes = useRef<Group>(null)
  const drag = useRef<Drag | null>(null)
  const [preview, setPreview] = useState<WallDragChange | null>(null)
  const selectedPolygon = polygons.find((wall) => wall.id === selectedWallId)
  const byHost = useMemo(() => {
    const result = new Map<string, Opening[]>()
    for (const opening of openings) {
      const items = result.get(opening.hostWallId)
      if (items) items.push(opening)
      else result.set(opening.hostWallId, [opening])
    }
    return result
  }, [openings])

  const begin = useEffectEvent((event: PointerEvent) => {
    if (!event.isPrimary || event.button !== 0 || event.altKey || event.metaKey || event.shiftKey) return false
    const perspectiveMove = !plan && event.ctrlKey && event.pointerType === 'mouse'
    if (plan ? event.ctrlKey : !perspectiveMove) return false

    function reserve() {
      // Capture the shortcut before OrbitControls can turn Ctrl+left into a pan.
      event.stopImmediatePropagation()
      event.preventDefault()
    }

    if (perspectiveMove) reserve()
    if (!onSelect || editor.disabled || drag.current) return perspectiveMove

    let target: DragTarget
    let deltaAt: Drag['deltaAt']
    if (perspectiveMove) {
      const { camera } = get()
      if (!(camera instanceof PerspectiveCamera) || !selectedWallId) return true
      const wall = walls.find((item) => item.id === selectedWallId)
      const points = selectedPolygon?.outline ?? (wall ? [wall.start, wall.end] : null)
      if (!points?.length) return true
      const anchor = new Vector3()
      for (const point of points) {
        anchor.x += point.x / points.length
        anchor.z += point.z / points.length
      }
      anchor.y = (selectedPolygon?.height ?? wall?.height ?? 0) / 2
      const project = createPerspectiveFloorDrag(camera, anchor, canvas.getBoundingClientRect().height)
      deltaAt = (next) => project(next.clientX - event.clientX, next.clientY - event.clientY)
      target = { id: selectedWallId, kind: selectedPolygon ? 'polygon' : 'straight' }
    } else {
      const start = pointAt(event)
      if (!start) return false
      deltaAt = (next) => {
        const point = pointAt(next)
        return point && { x: point.x - start.x, z: point.z - start.z }
      }
      const corner = selectedPolygon ? nearestCorner(event, selectedPolygon.outline) : -1
      if (selectedPolygon && corner >= 0) {
        target = { id: selectedPolygon.id, kind: 'corner', index: corner, point: selectedPolygon.outline[corner] }
      } else {
        // Touch still pans with one finger. Only a selected corner handle intercepts it.
        if (event.pointerType === 'touch' || !meshes.current) return false
        meshes.current.updateWorldMatrix(true, true)
        const hit = rayAt(event)?.intersectObject(meshes.current, true)[0]
        if (hit?.object.userData.openingId) return false
        const id: unknown = hit?.object.userData.wallId
        if (typeof id !== 'string') return false
        target = { id, kind: polygons.some((wall) => wall.id === id) ? 'polygon' : 'straight' }
      }
    }

    if (!editor.onBegin(target.id)) return perspectiveMove
    if (!perspectiveMove) reserve()
    canvas.setPointerCapture(event.pointerId)
    drag.current = { pointerId: event.pointerId, screenX: event.clientX, screenY: event.clientY, deltaAt, target }
    return true
  })

  function candidate(event: PointerEvent, gesture: Drag): WallDragChange | null {
    if (Math.hypot(event.clientX - gesture.screenX, event.clientY - gesture.screenY) < dragThreshold) return null
    const delta = gesture.deltaAt(event)
    if (!delta) return null
    const { x: dx, z: dz } = delta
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
    let suppressClick = false
    function down(event: PointerEvent) {
      if (event.isPrimary) suppressClick = begin(event)
    }
    function click(event: MouseEvent) {
      if (!suppressClick) return
      suppressClick = false
      // Don't let a captured drag end in a click that changes selection.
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
      {displayedWalls.map((wall) => <group key={wall.id}>
        <WallMesh wall={wall} selected={wall.id === selectedWallId} onSelect={onSelect} openings={byHost.get(wall.id)} />
        {byHost.get(wall.id)?.map((opening) => <OpeningMarker key={opening.id} opening={opening} wall={wall}
          plan={plan} selected={opening.id === selectedOpeningId} onSelect={onSelectOpening} />)}
      </group>)}
      {polygons.map((wall) => <PolygonWallMesh key={wall.id}
        wall={wall.id === movingPolygon?.id && translatedOutline ? { ...wall, outline: translatedOutline } : wall}
        selected={wall.id === selectedWallId} onSelect={onSelect} />)}
    </group>
    {openingPlacement && <OpeningPlacement key={`${plan}:${openingPlacement.tool.kind}:${openingPlacement.tool.move?.id ?? 'new'}`}
      meshes={meshes} plan={plan} walls={walls} openings={openings} controls={openingPlacement} />}
    {plan && onSelect && selectedOutline && <PolygonOutline points={selectedOutline} closed />}
  </>
}
