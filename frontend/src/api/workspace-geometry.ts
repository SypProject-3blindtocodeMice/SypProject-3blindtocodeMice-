import type { WorkspaceGeometry } from '../model/workspace-geometry.ts'
import { request, workspacePath } from './projects.ts'

export const restoreGeometry = (workspaceId: string, snapshot: WorkspaceGeometry) =>
  request<WorkspaceGeometry>(`${workspacePath(workspaceId)}/geometry`, { method: 'PUT', body: JSON.stringify(snapshot) })
