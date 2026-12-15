import type { CreateWallRequest, UpdateWallRequest, Wall } from '../model/wall'
import { fetchApiResponse, request, workspacePath } from './projects.ts'

const wallsPath = (workspaceId: string) => `${workspacePath(workspaceId)}/walls`
const wallPath = (workspaceId: string, id: string) => `${wallsPath(workspaceId)}/${encodeURIComponent(id)}`

export const getWalls = (workspaceId: string) => request<Wall[]>(wallsPath(workspaceId))
export const createWall = (workspaceId: string, body: CreateWallRequest) => request<Wall>(wallsPath(workspaceId), { method: 'POST', body: JSON.stringify(body) })
export const createWallDraft = (workspaceId: string, body: CreateWallRequest[]) => request<Wall[]>(`${wallsPath(workspaceId)}/draft`, { method: 'POST', body: JSON.stringify(body) })
export const updateWall = (workspaceId: string, id: string, body: UpdateWallRequest) => request<Wall>(wallPath(workspaceId, id), { method: 'PUT', body: JSON.stringify(body) })
export const updateWallAndGetWorkspaceWalls = (workspaceId: string, id: string, body: UpdateWallRequest) =>
  request<Wall[]>(`${wallPath(workspaceId, id)}?includeWorkspaceWalls=true`, { method: 'PUT', body: JSON.stringify(body) })
export async function deleteWall(workspaceId: string, id: string): Promise<void> {
  await fetchApiResponse(wallPath(workspaceId, id), { method: 'DELETE' })
}
export async function clearWalls(workspaceId: string): Promise<void> {
  await fetchApiResponse(wallsPath(workspaceId), { method: 'DELETE' })
}
export const connectWalls = (workspaceId: string, id: string, body: { endpoint: 'start' | 'end'; targetWallId: string; targetEndpoint: 'start' | 'end' }) => request<Wall[]>(`${wallPath(workspaceId, id)}/connections`, { method: 'POST', body: JSON.stringify(body) })
