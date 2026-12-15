import { test } from 'node:test'
import assert from 'node:assert/strict'
import { restoreGeometry } from '../src/api/workspace-geometry.ts'
import { emptyGeometry, sameGeometry } from '../src/model/workspace-geometry.ts'

const wall = (id, x1, z1, x2, z2, startAnchorId, endAnchorId) => ({
  id, name: `Wall ${id}`, start: { x: x1, z: z1 }, end: { x: x2, z: z2 },
  height: 2.5, thickness: 0.15, tiltDegrees: 0, startAnchorId, endAnchorId,
  length: Math.hypot(x2 - x1, z2 - z1),
})
const geometry = {
  walls: [wall('a', 0, 0, 4, 0, 'start', 'join'), wall('b', 4, 0, 4, 3, 'join', 'end')],
  polygonWalls: [{ id: 'p', name: 'Polygon', height: 2, outline: [{ x: 0, z: 0 }, { x: 1, z: 0 }, { x: 0, z: 1 }] }],
  openings: [{ id: 'd', kind: 'door', hostWallId: 'a', offset: 1, width: 0.9, height: 2, sillHeight: 0 }],
}

test('geometry equality ignores collection ordering but checks shared anchor IDs', () => {
  const reordered = structuredClone(geometry)
  reordered.walls.reverse()
  assert.ok(sameGeometry(geometry, reordered))
  reordered.walls[0].startAnchorId = 'distinct'
  assert.ok(!sameGeometry(geometry, reordered))
  assert.ok(!sameGeometry(geometry, emptyGeometry()))
})

test('geometry equality checks properties, polygon corner order and opening position', () => {
  const modified = structuredClone(geometry)
  modified.walls[0].height = 3
  assert.ok(!sameGeometry(geometry, modified))
  modified.walls[0].height = 2.5
  modified.polygonWalls[0].outline.reverse()
  assert.ok(!sameGeometry(geometry, modified))
  modified.polygonWalls[0].outline.reverse()
  modified.openings[0].offset += 1
  assert.ok(!sameGeometry(geometry, modified))
})

test('restoring all geometry sends one workspace-scoped PUT with original IDs', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json(geometry))
  assert.deepEqual(await restoreGeometry('workspace/id', geometry), geometry)
  assert.equal(fetch.mock.callCount(), 1)
  const [url, init] = fetch.mock.calls[0].arguments
  assert.equal(url, '/api/workspaces/workspace%2Fid/geometry')
  assert.equal(init.method, 'PUT')
  assert.deepEqual(JSON.parse(init.body), geometry)
})
