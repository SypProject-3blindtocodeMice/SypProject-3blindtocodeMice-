import { Line } from '@react-three/drei'
import type { ThreeEvent } from '@react-three/fiber'
import { useEffect, useEffectEvent, useMemo, useRef } from 'react'
import { Shape } from 'three'
import type { PolygonWall } from '../model/polygon-wall'
import type { Point2 } from '../model/wall'
import { outlineOverlayY, usePlanPointer } from './plan-pointer'

const clickRadius = 4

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
  return <mesh position={[origin.x, 0, origin.z]} rotation={[-Math.PI / 2, 0, 0]} userData={{ wallId: wall.id }} onClick={onSelect ? select : undefined}>
    <extrudeGeometry args={[shape, options]} />
    <meshStandardMaterial color={selected ? '#ffd180' : '#8296a9'} />
  </mesh>
}

export function PolygonOutline({ points, closed }: { points: readonly Point2[]; closed: boolean }) {
  const positions = points.map(({ x, z }): [number, number, number] => [x, outlineOverlayY, z])
  if (closed && positions.length) positions.push(positions[0])
  return <>
    {positions.length >= 2 && <Line points={positions} color="#84dcff" lineWidth={2} depthTest={false} renderOrder={4} />}
    {points.map(({ x, z }, i) => <mesh key={i} position={[x, outlineOverlayY, z]} renderOrder={5}>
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

  return <PolygonOutline points={outline} closed={false} />
}
