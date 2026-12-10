import { fetchApiResponse, request, workspacePath } from './projects'
import type { Opening, OpeningEdit } from '../model/opening'

const path = (workspace: string, id?: string) =>
  `${workspacePath(workspace)}/openings${id ? `/${encodeURIComponent(id)}` : ''}`

export const createOpening = (workspace: string, opening: OpeningEdit) =>
  request<Opening>(path(workspace), { method: 'POST', body: JSON.stringify(opening) })
export const updateOpening = (workspace: string, id: string, opening: OpeningEdit) =>
  request<Opening>(path(workspace, id), { method: 'PUT', body: JSON.stringify(opening) })
export const deleteOpening = (workspace: string, id: string) =>
  fetchApiResponse(path(workspace, id), { method: 'DELETE' })
