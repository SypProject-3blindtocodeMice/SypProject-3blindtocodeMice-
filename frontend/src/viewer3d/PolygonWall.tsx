import { Line } from '@react-three/drei'
import { useThree, type ThreeEvent } from '@react-three/fiber'
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { Plane, Raycaster, Shape, Vector2, Vector3 } from 'three'
import { movePolygonCorner, type PolygonWall } from '../model/polygon-wall'
import type { Point2 } from '../model/wall'

const overlayY = 0.05
const clickRadius = 4
const handleRadius = 12

export function PolygonWallMesh({ wall, selected, onSelect }: {
  wall: PolygonWall; selected: boolean; onSelect?: (id: string) => void
}) {
  const origin = wall.outline[0]
  const shape = useMemo(() => {
    const footprint = new Shape()
    footprint.moveTo(0, 0)
    for (const point of wall.outline.slice(1)) footprint.lineTo(point.x - origin.x, origin.z - point.z)
    footprint.closePath()
    return footprint
  }, [origin, wall.outline])
  const options = useMemo(() => ({ depth: wall.height, bevelEnabled: false }), [wall.height])

  function select(event: ThreeEvent<MouseEvent>) {
    event.stopPropagation()
    onSelect?.(wall.id)
  }

  // Rotating the construction plane maps its depth to +Y and its -Y to plan +Z.
  return <mesh position={[origin.x, 0, origin.z]} rotation={[-Math.PI / 2, 0, 0]} onClick={onSelect ? select : undefined}>
    <extrudeGeometry args={[shape, options]} />
    <meshStandardMaterial color={selected ? '#ffd180' : '#8296a9'} />
  </mesh>
}

function usePlanPointer() {
  const canvas = useThree((state) => state.gl.domElement)
  const get = useThree((state) => state.get)
  const tools = useMemo(() => ({
    ray: new Raycaster(), ndc: new Vector2(), plane: new Plane(new Vector3(0, 1, 0)), point: new Vector3(),
  }), [])

  function pointAt(event: PointerEvent): Point2 | null {
    const rect = canvas.getBoundingClientRect()
    if (!rect.width || !rect.height) return null
    const x = (event.clientX - rect.left) / rect.width
    const y = (event.clientY - rect.top) / rect.height
    if (x < 0 || x > 1 || y < 0 || y > 1) return null
    const { camera } = get()
    camera.updateMatrixWorld()
    tools.ray.setFromCamera(tools.ndc.set(x * 2 - 1, 1 - y * 2), camera)
    if (!tools.ray.ray.intersectPlane(tools.plane, tools.point)) return null
    return { x: tools.point.x, z: tools.point.z }
  }

  function nearestCorner(event: PointerEvent, outline: readonly Point2[]): number {
    const rect = canvas.getBoundingClientRect()
    const { camera } = get()
    camera.updateMatrixWorld()
    let distance = handleRadius
    let nearest = -1
    outline.forEach((point, index) => {
      const screen = tools.point.set(point.x, overlayY, point.z).project(camera)
      const pixels = Math.hypot(rect.left + (screen.x + 1) * rect.width / 2 - event.clientX,
        rect.top + (1 - screen.y) * rect.height / 2 - event.clientY)
      if (pixels < distance) { distance = pixels; nearest = index }
    })
    return nearest
  }

  return { canvas, pointAt, nearestCorner }
}

function Outline({ points, closed }: { points: readonly Point2[]; closed: boolean }) {
  const positions = points.map(({ x, z }): [number, number, number] => [x, overlayY, z])
  if (closed && positions.length) positions.push(positions[0])
  return <>
    {positions.length >= 2 && <Line points={positions} color="#84dcff" lineWidth={2} depthTest={false} renderOrder={4} />}
    {points.map(({ x, z }, i) => <mesh key={i} position={[x, overlayY, z]} renderOrder={5}>
      <sphereGeometry args={[0.085, 12, 8]} />
      <meshBasicMaterial color={i === 0 && !closed ? '#a3ffac' : '#84dcff'} depthTest={false} depthWrite={false} />
    </mesh>)}
  </>
}

export function PolygonDrawing({ outline, disabled, onPoint, onClose }: {
  outline: readonly Point2[]; disabled: boolean; onPoint: (point: Point2) => void; onClose: () => void
}) {
  const { canvas, pointAt, nearestCorner } = usePlanPointer()
  const gesture = useRef<PointerEvent | null>(null)
  const active = useRef(new Set<number>())
  const place = useEffectEvent((event: PointerEvent) => {
    if (disabled || document.elementFromPoint(event.clientX, event.clientY) !== canvas) return
    if (outline.length >= 3 && nearestCorner(event, outline) === 0) onClose()
    else {
      const point = pointAt(event)
      if (point) onPoint(point)
    }
  })

  useEffect(() => {
    function down(event: PointerEvent) {
      active.current.add(event.pointerId)
      gesture.current = active.current.size === 1 && event.button === 0 && !event.altKey && !event.ctrlKey && !event.metaKey ? event : null
    }
    function move(event: PointerEvent) {
      const start = gesture.current
      if (start?.pointerId === event.pointerId && Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) > clickRadius)
        gesture.current = null
    }
    function up(event: PointerEvent) {
      active.current.delete(event.pointerId)
      move(event)
      if (gesture.current?.pointerId !== event.pointerId) return
      gesture.current = null
      place(event)
    }
    function cancel(event: PointerEvent) {
      active.current.delete(event.pointerId)
      if (gesture.current?.pointerId === event.pointerId) gesture.current = null
    }
    function wheel() { gesture.current = null }
    function reset() { wheel(); active.current.clear() }
    canvas.addEventListener('pointerdown', down)
    canvas.addEventListener('wheel', wheel, { passive: true })
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('blur', reset)
    return () => {
      canvas.removeEventListener('pointerdown', down)
      canvas.removeEventListener('wheel', wheel)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('blur', reset)
    }
  }, [canvas])

  return <Outline points={outline} closed={false} />
}

export function PolygonCornerEditor({ wall, disabled, onDragging, onCommit }: {
  wall: PolygonWall; disabled: boolean
  onDragging: (dragging: boolean) => void
  onCommit: (index: number, point: Point2) => void
}) {
  const { canvas, pointAt, nearestCorner } = usePlanPointer()
  const drag = useRef<{ pointerId: number; index: number; start: Point2; down: Point2 } | null>(null)
  const [preview, setPreview] = useState<{ index: number; point: Point2 } | null>(null)
  const begin = useEffectEvent((event: PointerEvent) => {
    if (disabled || drag.current || event.button !== 0 || !event.isPrimary
      || event.altKey || event.ctrlKey || event.metaKey) return
    const index = nearestCorner(event, wall.outline)
    if (index < 0) return
    const down = pointAt(event)
    if (!down) return
    // This gesture edits a handle rather than panning the view.
    event.stopImmediatePropagation()
    event.preventDefault()
    canvas.setPointerCapture(event.pointerId)
    drag.current = { pointerId: event.pointerId, index, start: wall.outline[index], down }
    onDragging(true)
  })

  const candidate = (event: PointerEvent) => {
    const gesture = drag.current
    if (!gesture || gesture.pointerId !== event.pointerId) return null
    const point = pointAt(event)
    return point && { index: gesture.index, point: {
      x: gesture.start.x + (point.x - gesture.down.x), z: gesture.start.z + (point.z - gesture.down.z),
    } }
  }
  const move = useEffectEvent((event: PointerEvent) => {
    if (event.pointerId === drag.current?.pointerId) setPreview(candidate(event))
  })
  const finish = useEffectEvent((event?: PointerEvent, commit = false) => {
    const gesture = drag.current
    if (!gesture || (event && gesture.pointerId !== event.pointerId)) return
    const change = commit && event && candidate(event)
    drag.current = null
    if (canvas.hasPointerCapture(gesture.pointerId)) canvas.releasePointerCapture(gesture.pointerId)
    setPreview(null)
    onDragging(false)
    if (change && (change.point.x !== gesture.start.x || change.point.z !== gesture.start.z))
      onCommit(change.index, change.point)
  })

  useEffect(() => {
    const down = (event: PointerEvent) => begin(event)
    const track = (event: PointerEvent) => move(event)
    const up = (event: PointerEvent) => finish(event, true)
    const cancel = (event: PointerEvent) => finish(event)
    const blur = () => finish()
    canvas.addEventListener('pointerdown', down, true)
    canvas.addEventListener('lostpointercapture', cancel)
    window.addEventListener('pointermove', track)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('blur', blur)
    return () => {
      canvas.removeEventListener('pointerdown', down, true)
      canvas.removeEventListener('lostpointercapture', cancel)
      window.removeEventListener('pointermove', track)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('blur', blur)
      finish()
    }
  }, [canvas])

  return <Outline points={preview ? movePolygonCorner(wall.outline, preview.index, preview.point) : wall.outline} closed />
}
