import { test } from 'node:test'
import assert from 'node:assert/strict'
import { latestId, remapSelectedId, RestoreError, restoreWalls, sameWalls, toDraftRequests, updateAliases } from '../src/model/wall-history.ts'

const wall = (id, start, end, startAnchorId, endAnchorId, extra = {}) => ({
  id, name: `Wall ${id}`, start, end, height: 2.5, thickness: 0.15, tiltDegrees: 0, startAnchorId, endAnchorId,
  length: Math.hypot(end.x - start.x, end.z - start.z), ...extra,
})
const a = wall('a', { x: 0, z: 0 }, { x: 4, z: 0 }, 'p', 'b')
const b = wall('b', { x: 4, z: 0 }, { x: 4, z: 3 }, 'b', 'q', { tiltDegrees: 10 })

// A fake backend that behaves like WallService: new IDs, and exactly equal points share an anchor.
function fakeApi() {
  const calls = []
  let next = 0
  return {
    calls,
    async clearWalls() { calls.push('clear') },
    async createWallDraft(requests) {
      calls.push('draft')
      const anchors = new Map()
      const anchor = (p) => anchors.get(`${p.x},${p.z}`) ?? anchors.set(`${p.x},${p.z}`, `anchor-${next++}`).get(`${p.x},${p.z}`)
      return requests.map((r) => wall(`new-${next++}`, r.start, r.end, anchor(r.start), anchor(r.end), { name: r.name, tiltDegrees: r.tiltDegrees, height: r.height, thickness: r.thickness }))
    },
  }
}

test('draft requests keep geometry, dimensions, tilt and name but drop IDs', () => {
  const [request] = toDraftRequests([b])
  assert.deepEqual(request, { name: 'Wall b', start: { x: 4, z: 0 }, end: { x: 4, z: 3 }, height: 2.5, thickness: 0.15, tiltDegrees: 10 })
})

test('draft requests do not share objects with the snapshot', () => {
  const [request] = toDraftRequests([a])
  request.start.x = 99
  assert.equal(a.start.x, 0)
})

test('restoring clears first and then recreates every wall', async () => {
  const api = fakeApi()
  const restored = await restoreWalls([a, b], api)
  assert.deepEqual(api.calls, ['clear', 'draft'])
  assert.equal(restored.length, 2)
  assert.ok(sameWalls([a, b], restored))
})

test('restoring keeps connected walls connected', async () => {
  const [newA, newB] = await restoreWalls([a, b], fakeApi())
  assert.equal(newA.endAnchorId, newB.startAnchorId)
})

test('restoring an empty snapshot only clears', async () => {
  const api = fakeApi()
  assert.deepEqual(await restoreWalls([], api), [])
  assert.deepEqual(api.calls, ['clear'])
})

// Makes the next `count` draft requests fail with `error`.
function failDrafts(api, count, error = new Error('network')) {
  const real = api.createWallDraft
  api.createWallDraft = async (requests) => {
    if (count-- > 0) { api.calls.push('fail'); throw error }
    return real(requests)
  }
  return api
}
const fast = { retryDelayMs: 0 }

test('restoring retries the draft once if it fails', async () => {
  const api = failDrafts(fakeApi(), 1)
  assert.equal((await restoreWalls([a], api, fast)).length, 1)
  assert.deepEqual(api.calls, ['clear', 'fail', 'draft'])
})

test('if clearing fails, nothing else is sent and the error is passed on', async () => {
  const api = fakeApi()
  api.clearWalls = async () => { api.calls.push('clear-fail'); throw new Error('offline') }
  await assert.rejects(restoreWalls([a], api, { ...fast, current: [b] }), /offline/)
  assert.deepEqual(api.calls, ['clear-fail'])
})

test('if restoring fails twice, the current walls are put back', async () => {
  const api = failDrafts(fakeApi(), 2)
  const error = await restoreWalls([a], api, { ...fast, current: [a, b] }).catch((e) => e)
  assert.ok(error instanceof RestoreError)
  assert.equal(error.message, 'network')
  assert.ok(sameWalls(error.rolledBack, [a, b]))
  assert.deepEqual(api.calls, ['clear', 'fail', 'fail', 'draft'])
})

test('putting back an empty wall list counts as a successful rollback', async () => {
  const api = failDrafts(fakeApi(), 2)
  const error = await restoreWalls([a], api, { ...fast, current: [] }).catch((e) => e)
  assert.deepEqual(error.rolledBack, [])
})

test('if putting the walls back fails too, rolledBack is null', async () => {
  const api = failDrafts(fakeApi(), 4)
  const error = await restoreWalls([a], api, { ...fast, current: [b] }).catch((e) => e)
  assert.ok(error instanceof RestoreError)
  assert.equal(error.rolledBack, null)
})

test('errors that cannot be fixed by trying again are not retried', async () => {
  const expired = new Error('workspace expired')
  const api = failDrafts(fakeApi(), 1, expired)
  const error = await restoreWalls([a], api, { ...fast, shouldRetry: (e) => e !== expired }).catch((e) => e)
  assert.equal(error.cause, expired)
  assert.deepEqual(api.calls, ['clear', 'fail'])
})

test('the selected wall is found again after its ID changed', async () => {
  const restored = await restoreWalls([a, b], fakeApi())
  assert.equal(remapSelectedId('b', [a, b], restored, new Map()), restored[1].id)
  assert.equal(remapSelectedId(null, [a, b], restored, new Map()), null)
  assert.equal(remapSelectedId('gone', [a, b], restored, new Map()), null)
})

test('the selected wall survives undo followed by redo', async () => {
  const api = fakeApi()
  const before = [a, b]
  const after = [a, { ...b, height: 3 }]

  const undone = await restoreWalls(before, api)
  const selected = remapSelectedId('b', before, undone, new Map())
  let aliases = updateAliases(new Map(), before, undone)
  assert.equal(selected, undone[1].id)
  const redone = await restoreWalls(after, api)
  assert.equal(remapSelectedId(selected, after, redone, aliases), redone[1].id)
  aliases = updateAliases(aliases, after, redone)
  assert.equal(latestId(aliases, 'b'), redone[1].id)
  assert.equal(latestId(aliases, undone[1].id), redone[1].id)
})

test('sameWalls ignores IDs and order but notices real changes', () => {
  const renamedIds = [wall('x', b.start, b.end, 'k', 'm', { name: b.name, tiltDegrees: 10 }), wall('y', a.start, a.end, 'n', 'k', { name: a.name })]
  assert.ok(sameWalls([a, b], renamedIds))
  assert.ok(!sameWalls([a, b], [a]))
  assert.ok(!sameWalls([a, b], [a, { ...b, height: 3 }]))
})

test('sameWalls notices when walls are disconnected', () => {
  const split = [a, { ...b, startAnchorId: 'other' }]
  assert.ok(!sameWalls([a, b], split))
})
