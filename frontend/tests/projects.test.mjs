import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ApiError, createWorkspace, getProjects, openProject, saveNewProject, saveProject } from '../src/api/projects.ts'
import { getWalls } from '../src/api/walls.ts'

test('project requests keep workspace, saved project ID, and revision separate', async (t) => {
  const project = { id: 'one', name: 'Ground floor', revision: 1 }
  const base = '/api/workspaces/tab%2F1/projects'
  const calls = []
  const answers = [{ workspaceId: 'tab/1' }, [project], { project, walls: [] }, project, { ...project, revision: 2 }]
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push([url, init?.method ?? 'GET', init?.body && JSON.parse(init.body)])
    return Response.json(answers.shift())
  })

  const { workspaceId } = await createWorkspace()
  assert.deepEqual(await getProjects(), [project])
  assert.deepEqual(await openProject(workspaceId, project.id), { project, walls: [] })
  assert.deepEqual(await saveNewProject(workspaceId, project.name), project)
  assert.equal((await saveProject(workspaceId, project.id, project.name, project.revision)).revision, 2)
  assert.deepEqual(calls, [
    ['/api/workspaces', 'POST', undefined],
    ['/api/projects', 'GET', undefined],
    [`${base}/one/open`, 'POST', undefined],
    [base, 'POST', { name: project.name }],
    [`${base}/one`, 'PUT', { name: project.name, expectedRevision: 1 }],
  ])
})

test('an expired workspace is reported without retrying against the shared wall API', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({
    title: 'Workspace unavailable', detail: 'Open a saved project.', code: 'workspace_unavailable',
  }, { status: 404 }))
  await assert.rejects(getWalls('expired'), (error) =>
    error instanceof ApiError && error.code === 'workspace_unavailable' && error.message === 'Open a saved project.')
  assert.equal(fetch.mock.callCount(), 1)
  assert.equal(fetch.mock.calls[0].arguments[0], '/api/workspaces/expired/walls')
})
