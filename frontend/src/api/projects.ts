import type { Wall } from '../model/wall'
import type { PolygonWall } from '../model/polygon-wall'
import type { Opening } from '../model/opening'

export type ProjectSummary = { id: string; name: string; revision: number }
type OpenProjectResponse = { project: ProjectSummary; walls: Wall[]; polygonWalls: PolygonWall[]; openings: Opening[] }

export class ApiError extends Error {
  readonly code?: string

  constructor(message: string, code?: string) {
    super(message)
    this.code = code
  }
}

export async function fetchApiResponse(url: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json', ...init?.headers } })
  if (response.ok) return response

  const text = await response.text()
  let problem: { detail?: string; title?: string; code?: string } | null = null
  try { problem = JSON.parse(text) } catch { /* Older endpoints can return plain text. */ }
  const fallback = response.status < 500 && text.length <= 200 ? text : ''
  throw new ApiError(problem?.detail || problem?.title || fallback || `Request failed (${response.status})`, problem?.code)
}

export async function request<T>(url: string, init?: RequestInit): Promise<T> {
  return (await fetchApiResponse(url, init)).json() as Promise<T>
}

export const workspacePath = (workspaceId: string) => `/api/workspaces/${encodeURIComponent(workspaceId)}`
const projectPath = (workspaceId: string, projectId: string) => `${workspacePath(workspaceId)}/projects/${encodeURIComponent(projectId)}`

export const createWorkspace = () => request<{ workspaceId: string }>('/api/workspaces', { method: 'POST' })
export const getProjects = () => request<ProjectSummary[]>('/api/projects')
export const openProject = (workspaceId: string, projectId: string) =>
  request<OpenProjectResponse>(`${projectPath(workspaceId, projectId)}/open`, { method: 'POST' })
export const saveNewProject = (workspaceId: string, name: string) =>
  request<ProjectSummary>(`${workspacePath(workspaceId)}/projects`, { method: 'POST', body: JSON.stringify({ name }) })
export const saveProject = (workspaceId: string, projectId: string, name: string, expectedRevision: number) =>
  request<ProjectSummary>(projectPath(workspaceId, projectId), { method: 'PUT', body: JSON.stringify({ name, expectedRevision }) })
