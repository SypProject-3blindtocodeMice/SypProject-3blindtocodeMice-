import { useThree } from '@react-three/fiber'
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { Plane, Raycaster, Vector2, Vector3 } from 'three'
import { nearestEndpoint, type Point2 } from '../model/wall'
import { viewCubePointerDowns } from './viewcube'

type Props = {
  points: Point2[]
  height: number
  onAddPoint: (point: Point2, close: boolean) => void
}

export function PolygonDrawing({ points, height, onAddPoint }: Props) {
  const canvas = useThree((state) => state.gl.domElement)
  const get = useThree((state) => state.get)
  const [hover, setHover] = useState<Point2 | null>(null)
  const cursor = useRef<Vector2 | null>(null)
  const gesture = useRef<{ down: PointerEvent; moved: boolean } | null>(null)
  const active = useRef(new Set<number>())
  const { ray, floor, hit } = useMemo(() => ({ ray: new Raycaster(), floor: new Plane(new Vector3(0, 1, 0)), hit: new Vector3() }), [])

  function project(ndc: Vector2): Point2 | null {
    const { camera } = get()
    camera.updateMatrixWorld()
    ray.setFromCamera(ndc, camera)
    if (!ray.ray.intersectPlane(floor, hit) || hit.distanceTo(ray.ray.origin) > camera.far) return null
    const raw = { x: hit.x, z: hit.z }
    const grid = { x: Math.round(hit.x * 4) / 4, z: Math.round(hit.z * 4) / 4 }
    const first = points[0]
    if (first && Math.hypot(raw.x - first.x, raw.z - first.z) <= 0.3) return first
    return nearestEndpoint(raw, [grid]) ?? grid
  }
  function pointerPosition(event: PointerEvent) {
    const rect = canvas.getBoundingClientRect()
    const x = (event.clientX - rect.left) / rect.width
    const y = (event.clientY - rect.top) / rect.height
    return x >= 0 && x <= 1 && y >= 0 && y <= 1 ? new Vector2(x * 2 - 1, 1 - y * 2) : null
  }
  const place = useEffectEvent((event: PointerEvent) => {
    const ndc = pointerPosition(event)
    const point = ndc && project(ndc)
    if (!point || document.elementFromPoint(event.clientX, event.clientY) !== canvas) return
    const first = points[0]
    const close = !!first && points.length >= 3 && point.x === first.x && point.z === first.z
    onAddPoint(point, close)
  })

  useEffect(() => {
    function down(event: PointerEvent) { active.current.add(event.pointerId); gesture.current = active.current.size === 1 && event.button === 0 && !event.ctrlKey && !event.metaKey && !event.altKey ? { down: event, moved: false } : null }
    function trackHover(event: PointerEvent) { cursor.current = pointerPosition(event) }
    function trackDrag(event: PointerEvent) { const c = gesture.current; if (c?.down.pointerId === event.pointerId && Math.hypot(event.clientX-c.down.clientX, event.clientY-c.down.clientY) > 4) c.moved = true }
    function up(event: PointerEvent) { active.current.delete(event.pointerId); const c = gesture.current; if (event.pointerType==='touch') cursor.current=null; if (c?.down.pointerId!==event.pointerId) return; gesture.current=null; if (event.button===0 && !c.moved && !viewCubePointerDowns.has(c.down) && Math.hypot(event.clientX-c.down.clientX,event.clientY-c.down.clientY)<=4) place(event) }
    function cancel(event: PointerEvent) { active.current.delete(event.pointerId); if (gesture.current?.down.pointerId===event.pointerId) gesture.current=null; cursor.current=null }
    function leave() { cursor.current = null }
    function wheel() { gesture.current = null }
    function blur() { cursor.current=null; gesture.current=null; active.current.clear() }
    canvas.addEventListener('pointerdown', down); canvas.addEventListener('pointermove', trackHover); canvas.addEventListener('pointerleave', leave); canvas.addEventListener('wheel', wheel, { passive: true })
    window.addEventListener('pointerup', up); window.addEventListener('pointermove', trackDrag); window.addEventListener('pointercancel', cancel); window.addEventListener('blur', blur)
    return () => { canvas.removeEventListener('pointerdown', down); canvas.removeEventListener('pointermove', trackHover); canvas.removeEventListener('pointerleave', leave); canvas.removeEventListener('wheel', wheel); window.removeEventListener('pointerup', up); window.removeEventListener('pointermove', trackDrag); window.removeEventListener('pointercancel', cancel); window.removeEventListener('blur', blur) }
  }, [canvas])

  useEffect(() => {
    const id = window.setInterval(() => { const p = cursor.current ? project(cursor.current) : null; setHover(p) }, 30)
    return () => window.clearInterval(id)
  })

  const preview = hover ? [...points, hover] : points
  return <group>
    {preview.map((p, i) => i > 0 && <line key={i}><bufferGeometry attach="geometry" setFromPoints={[new Vector3(preview[i-1].x,0.03,preview[i-1].z), new Vector3(p.x,0.03,p.z)]} /><lineBasicMaterial color="#84dcff" /></line>)}
    {points.length >= 3 && hover && points[0].x===hover.x && points[0].z===hover.z && <mesh position={[points[0].x,0.03,points[0].z]}><sphereGeometry args={[0.16,12,8]} /><meshBasicMaterial color="#a3ffac" /></mesh>}
    {points.map((p, i) => <mesh key={i} position={[p.x,0.03,p.z]}><sphereGeometry args={[0.09,12,8]} /><meshBasicMaterial color={i===0 ? '#ffd180' : '#84dcff'} /></mesh>)}
    {hover && !(points[0] && hover.x===points[0].x && hover.z===points[0].z) && <mesh position={[hover.x,0.03,hover.z]}><sphereGeometry args={[0.085,12,8]} /><meshBasicMaterial color="#84dcff" /></mesh>}
  </group>
}
