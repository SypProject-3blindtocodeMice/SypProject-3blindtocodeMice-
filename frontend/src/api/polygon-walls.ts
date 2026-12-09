import type { PolygonWall, PolygonWallEdit } from '../model/polygon-wall.ts'
import { fetchApiResponse, request, workspacePath } from './projects.ts'

const polygonsPath = (workspaceId: string) => `${workspacePath(workspaceId)}/polygon-walls`
const polygonPath = (workspaceId: string, id: string) => `${polygonsPath(workspaceId)}/${encodeURIComponent(id)}`

export const createPolygonWall = (workspaceId: string, body: PolygonWallEdit) =>
  request<PolygonWall>(polygonsPath(workspaceId), { method: 'POST', body: JSON.stringify(body) })

export const updatePolygonWall = (workspaceId: string, id: string, body: PolygonWallEdit) =>
  request<PolygonWall>(polygonPath(workspaceId, id), { method: 'PUT', body: JSON.stringify(body) })

export async function deletePolygonWall(workspaceId: string, id: string): Promise<void> {
  await fetchApiResponse(polygonPath(workspaceId, id), { method: 'DELETE' })
}
