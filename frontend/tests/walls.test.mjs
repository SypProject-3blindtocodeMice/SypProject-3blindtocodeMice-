import { test } from 'node:test'
import assert from 'node:assert/strict'
import { connectedEndpoints, moveWall, nearestEndpoint, previewWallEdit, snapCandidates, turnWall, tipWall, wallAtEndpoint } from '../src/model/wall.ts'
import { emptyDraft, placePoint } from '../src/model/wall-draft.ts'
import { clearWalls, createWall, createWallDraft, getWalls, updateWall, updateWallAndGetWorkspaceWalls, connectWalls, deleteWall } from '../src/api/walls.ts'

const fixture = { id: 'a', name: 'A', start: { x: 0, z: 0 }, end: { x: 4, z: 0 }, length: 4, height: 2.5, thickness: 0.15, tiltDegrees: 0, startAnchorId: 's', endAnchorId: 'e' }

test('moving and turning a wall preserve its dimensions and do not mutate other walls', () => {
  const moved = moveWall(fixture, 1, 2)
  assert.deepEqual(moved.start, { x: 1, z: 2 })
  assert.deepEqual(moved.end, { x: 5, z: 2 })
  const turned = turnWall(fixture, 90)
  assert.ok(Math.abs(turned.end.x) < 1e-10)
  assert.equal(turned.end.z, 4)
  assert.equal(turned.length, 4)
  assert.deepEqual(fixture.start, { x: 0, z: 0 })
  assert.equal(tipWall(fixture, 200).tiltDegrees, 90)
})

test('drag preview moves connected anchors but not unrelated coincident endpoints', () => {
  const neighbor = { ...fixture, id: 'b', start: fixture.end, end: { x: 4, z: 3 }, startAnchorId: 'e', endAnchorId: 'n', length: 3 }
  const unrelated = { ...neighbor, id: 'c', startAnchorId: 'u' }
  const next = moveWall(fixture, 2, 1)
  const preview = previewWallEdit([fixture, neighbor, unrelated], next)
  assert.equal(preview[0], next)
  assert.equal(preview[1].start, next.end)
  assert.equal(preview[1].end, neighbor.end)
  assert.equal(preview[1].length, Math.hypot(2, 2))
  assert.equal(preview[2], unrelated)
  assert.equal(neighbor.start, fixture.end)
})

test('endpoint snapping chooses the nearest endpoint within range', () => {
  assert.equal(nearestEndpoint({ x: 3.94, z: 0 }, [{ x: 3.8, z: 0 }, fixture.end]), fixture.end)
  assert.equal(nearestEndpoint({ x: 3.7, z: 0 }, [fixture.end]), null)
})

test('a floor snap supplies the existing wall dimensions to a new draft segment', () => {
  const existing = { ...fixture, height: 3.2, thickness: 0.24 }
  const snap = nearestEndpoint({ x: 3.94, z: 0 }, snapCandidates([existing]))
  const { height, thickness } = wallAtEndpoint(snap, [existing])
  const start = placePoint(emptyDraft, { x: 4, z: 3 }, false)
  const placed = placePoint(start, snap, false, [], { height, thickness })
  assert.deepEqual(placed.segments[0], { start: start.tip, end: existing.end, height: 3.2, thickness: 0.24 })
  assert.equal(wallAtEndpoint(start.tip, [existing]), undefined)
})

test('connection readout shows every shared anchor and ignores coincident unconnected walls', () => {
  const b = { ...fixture, id: 'b', start: fixture.end, startAnchorId: 'e', endAnchorId: 'other' }
  const c = { ...b, id: 'c', startAnchorId: 'another', endAnchorId: 'e' }
  const coincident = { ...b, id: 'd', startAnchorId: 'unconnected' }
  assert.deepEqual(connectedEndpoints(fixture, 'start', [fixture, b, c, coincident]), [])
  assert.deepEqual(connectedEndpoints(fixture, 'end', [fixture, b, c, coincident]), [
    { wall: b, endpoint: 'start' }, { wall: c, endpoint: 'end' },
  ])
})

test('wall API uses DTOs and the expected routes and methods', async () => {
  const original = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, init) => {
    calls.push({ url, method: init?.method ?? 'GET', body: init?.body && JSON.parse(init.body) })
    if (init?.method === 'DELETE') return new Response(null, { status: 204 })
    return { ok: true, json: async () => url.endsWith('/connections') || url.endsWith('/draft') || init?.method === undefined ? [fixture] : fixture }
  }
  try {
    const workspace = 'tab'
    assert.deepEqual(await getWalls(workspace), [fixture])
    assert.equal((await createWall(workspace, fixture)).id, 'a')
    await updateWall(workspace, 'a', fixture)
    await connectWalls(workspace, 'a', { endpoint: 'end', targetWallId: 'b', targetEndpoint: 'start' })
    await deleteWall(workspace, 'a')
    assert.deepEqual(await createWallDraft(workspace, [fixture]), [fixture])
    await clearWalls(workspace)
    const base = '/api/workspaces/tab/walls'
    assert.deepEqual(calls.map(({ url, method }) => [url, method]), [
      [base, 'GET'], [base, 'POST'], [`${base}/a`, 'PUT'], [`${base}/a/connections`, 'POST'],
      [`${base}/a`, 'DELETE'], [`${base}/draft`, 'POST'], [base, 'DELETE'],
    ])
    assert.equal(calls[2].body.end.x, 4)
    assert.deepEqual(calls[5].body, [fixture])
  } finally { globalThis.fetch = original }
})

test('API errors reject instead of treating invalid results as success', async () => {
  const original = globalThis.fetch
  globalThis.fetch = async () => ({ ok: false, status: 400, text: async () => 'Invalid wall' })
  try {
    await assert.rejects(getWalls('tab'), /Invalid wall/)
    await assert.rejects(clearWalls('tab'), /Invalid wall/)
  }
  finally { globalThis.fetch = original }
})

test('wall edits can return all affected workspace walls without another request', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json([fixture]))
  assert.deepEqual(await updateWallAndGetWorkspaceWalls('tab', 'a', fixture), [fixture])
  assert.equal(fetch.mock.callCount(), 1)
  assert.equal(fetch.mock.calls[0].arguments[0], '/api/workspaces/tab/walls/a?includeWorkspaceWalls=true')
  assert.equal(fetch.mock.calls[0].arguments[1].method, 'PUT')
})
