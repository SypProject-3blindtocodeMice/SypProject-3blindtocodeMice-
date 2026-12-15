import { Vector3, type PerspectiveCamera } from 'three'
import type { Point2 } from '../model/wall'

export function createPerspectiveFloorDrag(camera: PerspectiveCamera, anchor: Vector3, viewportHeight: number) {
  camera.updateMatrixWorld()
  const depth = Math.max(1, -anchor.clone().applyMatrix4(camera.matrixWorldInverse).z)
  const metresPerPixel = 2 * depth / (Math.max(1, viewportHeight) * camera.projectionMatrix.elements[5])
  const right = new Vector3().setFromMatrixColumn(camera.matrixWorld, 0).setY(0).normalize()
  const down = new Vector3(-right.z, 0, right.x)
  const screenUp = new Vector3().setFromMatrixColumn(camera.matrixWorld, 1)
  if (screenUp.dot(down) > 1e-6) down.negate()

  // Use fixed, camera-relative floor axes so even a side view has stable
  // movement, where pointer rays may be nearly parallel to the floor.
  return (pixelsX: number, pixelsY: number): Point2 => ({
    x: (pixelsX * right.x + pixelsY * down.x) * metresPerPixel,
    z: (pixelsX * right.z + pixelsY * down.z) * metresPerPixel,
  })
}
