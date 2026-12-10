import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createPolygonWall, deletePolygonWall, updatePolygonWall } from '../src/api/polygon-walls.ts'
import { ApiError, openProject } from '../src/api/projects.ts'
import { movePolygonCorner, translatePolygonOutline } from '../src/model/polygon-wall.ts'

const wall = { id: 'poly/1', name: 'Tapered wall', height: 2.5,
  outline: [{ x: 0, z: 0 }, { x: 4, z: 0 }, { x: 4, z: 0.2 }, { x: 0, z: 0.6 }] }

test('moving an outline corner does not reorder or mutate the accepted outline', () => {
  const point = { x: 4, z: 0.4 }
  const edited = movePolygonCorner(wall.outline, 2, point)
  assert.deepEqual(edited, [wall.outline[0], wall.outline[1], point, wall.outline[3]])
  assert.equal(wall.outline[2].z, 0.2)
})

test('moving an entire polygon keeps corner order, shape and the original outline', () => {
  const outline = [{ x: 0, z: 0 }, { x: 3, z: 0 }, { x: 1, z: 1 }, { x: 0, z: 2 }]
  const moved = translatePolygonOutline(outline, -2, 3)
  assert.deepEqual(moved, [{ x: -2, z: 3 }, { x: 1, z: 3 }, { x: -1, z: 4 }, { x: -2, z: 5 }])
  assert.deepEqual(outline[2], { x: 1, z: 1 })
})

test('polygon mutations use the active tab and Open returns the outline in saved order', async (t) => {
  const { id, ...edit } = wall
  const changed = { ...edit, outline: movePolygonCorner(edit.outline, 2, { x: 4, z: 0.4 }) }
  const project = { id: 'saved', name: 'Mixed walls', revision: 1 }
  const opened = { project, walls: [{ id: 'straight-1' }], polygonWalls: [{ id, ...changed }] }
  const answers = [Response.json(wall), Response.json({ id, ...changed }), Response.json(opened), new Response(null, { status: 204 })]
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push([url, init.method, init.body && JSON.parse(init.body)])
    return answers.shift()
  })

  assert.deepEqual(await createPolygonWall('tab/2', edit), wall)
  assert.deepEqual(await updatePolygonWall('tab/2', id, changed), { id, ...changed })
  assert.deepEqual(await openProject('tab/2', project.id), opened)
  await deletePolygonWall('tab/2', id)
  assert.deepEqual(calls, [
    ['/api/workspaces/tab%2F2/polygon-walls', 'POST', edit],
    ['/api/workspaces/tab%2F2/polygon-walls/poly%2F1', 'PUT', changed],
    ['/api/workspaces/tab%2F2/projects/saved/open', 'POST', undefined],
    ['/api/workspaces/tab%2F2/polygon-walls/poly%2F1', 'DELETE', undefined],
  ])
})

test('polygon edits surface validation errors without retrying another route', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ detail: 'The outline edges cannot cross.' }, { status: 400 }))
  const { id, ...edit } = wall
  await assert.rejects(updatePolygonWall('tab', id, edit), (error) =>
    error instanceof ApiError && error.message === 'The outline edges cannot cross.')
  assert.equal(fetch.mock.callCount(), 1)
})
