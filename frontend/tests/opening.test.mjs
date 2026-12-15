import assert from 'node:assert/strict'
import test from 'node:test'
import { openingAt, openingProblem, solidWallPanels } from '../src/model/opening.ts'

const wall = { id: 'wall', length: 6, height: 3, tiltDegrees: 0 }

test('plan windows keep their chosen sill while spatial picking positions them vertically', () => {
  const planWindow = openingAt(wall, 'window', 3, null)
  assert.equal(planWindow.offset, 2.4)
  assert.equal(planWindow.sillHeight, 0.9)
  assert.equal(openingAt(wall, 'window', 3, 2.15).sillHeight, 1.7)
  assert.equal(openingAt(wall, 'door', 1, 2.8).sillHeight, 0)
  const edgeWindow = openingAt(wall, 'window', 6, 3)
  assert.equal(edgeWindow.offset + edgeWindow.width, wall.length)
  assert.equal(edgeWindow.sillHeight + edgeWindow.height, wall.height)
  assert.equal(openingProblem(edgeWindow, wall, []), null)
})

test('opening validation blocks overlaps, out of bounds and tilted hosts but allows touching', () => {
  const window = { ...openingAt(wall, 'window', 3, null), id: 'window' }
  assert.match(openingProblem(window, wall, [window]), /overlap/)
  assert.equal(openingProblem(window, wall, [window], window.id), null)
  assert.equal(openingProblem({ ...window, offset: 3.6 }, wall, [window]), null)
  assert.equal(openingProblem({ ...window, sillHeight: 1.8 }, wall, [window]), null)
  assert.match(openingProblem({ ...window, offset: 5 }, wall, []), /fit/)
  assert.match(openingProblem(window, { ...wall, tiltDegrees: 1 }, []), /upright/)
})

test('wall panels remove the full rectangular openings, including floor and wall-end cutouts', () => {
  const door = openingAt(wall, 'door', 0.1, null)
  const window = openingAt(wall, 'window', 3, 2)
  const stacked = { ...window, sillHeight: 0.25, height: 0.5 }
  const panels = solidWallPanels(wall.length, wall.height, [door, window, stacked])
  const pointsInSolid = (x, y) => panels.some(p => x > p.left && x < p.right && y > p.bottom && y < p.top)
  assert.equal(pointsInSolid(0.1, 0.1), false)
  assert.equal(pointsInSolid(0.1, 2.5), true)
  assert.equal(pointsInSolid(3, 0.5), false)
  assert.equal(pointsInSolid(3, 1), true)
  assert.equal(pointsInSolid(3, 2), false)
  const area = panels.reduce((sum, p) => sum + (p.right - p.left) * (p.top - p.bottom), 0)
  assert.ok(Math.abs(area - (18 - door.width * door.height - window.width * window.height - stacked.width * stacked.height)) < 1e-10)
  assert.deepEqual(solidWallPanels(3, 3, []), [{ left: 0, right: 3, bottom: 0, top: 3 }])
})
