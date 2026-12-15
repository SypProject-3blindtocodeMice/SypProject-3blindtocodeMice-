import { useThree } from '@react-three/fiber'
import { useMemo } from 'react'
import { Plane, Raycaster, Vector2, Vector3 } from 'three'
import type { Point2 } from '../model/wall'

export const outlineOverlayY = 0.05
const handleRadius = 12

export function usePlanPointer() {
  const canvas = useThree((state) => state.gl.domElement)
  const get = useThree((state) => state.get)
  const tools = useMemo(() => ({
    ray: new Raycaster(), ndc: new Vector2(), plane: new Plane(new Vector3(0, 1, 0)), point: new Vector3(),
  }), [])

  function rayAt(event: PointerEvent): Raycaster | null {
    const rect = canvas.getBoundingClientRect()
    if (!rect.width || !rect.height) return null
    const x = (event.clientX - rect.left) / rect.width
    const y = (event.clientY - rect.top) / rect.height
    if (x < 0 || x > 1 || y < 0 || y > 1) return null
    const { camera } = get()
    camera.updateMatrixWorld()
    tools.ray.setFromCamera(tools.ndc.set(x * 2 - 1, 1 - y * 2), camera)
    return tools.ray
  }

  function pointAt(event: PointerEvent): Point2 | null {
    if (!rayAt(event)?.ray.intersectPlane(tools.plane, tools.point)) return null
    return { x: tools.point.x, z: tools.point.z }
  }

  function nearestCorner(event: PointerEvent, outline: readonly Point2[]): number {
    const rect = canvas.getBoundingClientRect()
    const { camera } = get()
    camera.updateMatrixWorld()
    let distance = handleRadius
    let nearest = -1
    outline.forEach((point, index) => {
      const screen = tools.point.set(point.x, outlineOverlayY, point.z).project(camera)
      const pixels = Math.hypot(rect.left + (screen.x + 1) * rect.width / 2 - event.clientX,
        rect.top + (1 - screen.y) * rect.height / 2 - event.clientY)
      if (pixels < distance) { distance = pixels; nearest = index }
    })
    return nearest
  }

  return { canvas, pointAt, rayAt, nearestCorner }
}
