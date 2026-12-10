import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera, Vector3 } from 'three'
import { createPerspectiveFloorDrag } from '../src/viewer3d/floor-drag.ts'

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} should be ${expected}`)
const origin = new Vector3()

test('a level camera gives stable horizontal and depth movement along the floor', () => {
  const camera = new PerspectiveCamera(90, 1)
  camera.position.set(0, 0, 10)
  camera.lookAt(origin)
  const drag = createPerspectiveFloorDrag(camera, origin, 100)
  const start = camera.position.clone()
  near(drag(10, -5).x, 2)
  near(drag(10, -5).z, -1)
  assert.ok(camera.position.equals(start))
})

test('movement follows the camera orientation and is scaled to the selected wall depth', () => {
  const camera = new PerspectiveCamera(90, 1)
  camera.position.set(10, 0, 0)
  camera.lookAt(origin)
  const drag = createPerspectiveFloorDrag(camera, new Vector3(5, 0, 0), 100)
  near(drag(10, 5).x, 0.5)
  near(drag(10, 5).z, -1)
})
