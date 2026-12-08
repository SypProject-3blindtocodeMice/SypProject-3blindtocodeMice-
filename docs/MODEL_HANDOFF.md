# FurnaView — Model handoff

Sprint 3 [#14](https://github.com/SypProject-3blindtocodeMice/SypProject-3blindtocodeMice-/issues/14). **Draft for team review:** section 1 describes `dev`; the later sections describe planned module boundaries, not shipped APIs or a database/file schema. Team sign-off is tracked in [#15](https://github.com/SypProject-3blindtocodeMice/SypProject-3blindtocodeMice-/issues/15).

The backend owns the editable building model. The editor sends changes, the viewer draws that model, and analysis reads a validated snapshot of it. A drawing preview, a 3D mesh, and a simulation result are not alternate versions of the building.

## 1. What crosses the boundaries today

The editor uses `{ x, z }` plan points in metres. The ground plane is `Y = 0`, with positive `Y` up. Straight-wall points mark the ordered start and end of the centreline. Height is measured along the wall's local up axis before tilt; thickness is centred on the centreline. Tilt is sent in degrees. `length` is the derived horizontal centreline length, not an editable input.

| Boundary | Input | Output |
|---|---|---|
| Editor → backend: read | `GET /api/walls` or `GET /api/walls/{id}` | `200` with `WallResponse[]` or one `WallResponse`, respectively. |
| Editor → backend: create | `POST /api/walls` with one `WallEdit`, or `POST /api/walls/draft` with `WallEdit[]` for a finished stroke | `201` with one `WallResponse`, or `200` with the created `WallResponse[]`. A rejected draft adds no walls. |
| Editor → backend: update | `PUT /api/walls/{id}` with `WallEdit` | `200` with the updated `WallResponse` only. Neighbours may have moved too, so the builder reloads the wall list. |
| Editor → backend: connect | `POST /api/walls/{id}/connections` with `{ endpoint, targetWallId, targetEndpoint }`; both endpoint names are `"start"` or `"end"` | `200` with the full `WallResponse[]`. A connection changes an anchor reference, not a wall ID. |
| Editor → backend: remove | `DELETE /api/walls/{id}` or `DELETE /api/walls` | `204` with no body on success. Clear All currently clears the whole in-memory collection. |
| Editor → viewer | `Wall[]` (frontend name for `WallResponse[]`), `view`, `selectedWallId`, and a separate transient drawing preview if active | Top-down or perspective view of the same model. Each committed wall is drawn as a box with a derived pose; selection reports a wall ID, not mesh coordinates. No joined wall solids, floor slabs, or room geometry are returned. |

`WallEdit` is shorthand here for the backend's `CreateWallRequest` and `UpdateWallRequest`: `{ name, start: { x, z }, end: { x, z }, height, thickness, tiltDegrees }`. The backend defaults omitted tilt to `0` for both requests; the frontend update type requires it.

Illustrative `WallResponse`:

```json
{
  "id": "ef0da919-cd09-4e1b-845b-2212888c9f00",
  "name": "North wall",
  "start": { "x": 0, "z": 0 },
  "end": { "x": 4, "z": 0 },
  "height": 2.5,
  "thickness": 0.15,
  "tiltDegrees": 0,
  "startAnchorId": "c1652f67-db75-4af6-b790-29fb2c228191",
  "endAnchorId": "45766da1-3a4b-4ce0-9816-4f4ee2678ed4",
  "length": 4
}
```

The backend keeps one anchor object per live shared endpoint. Two wall responses can repeat an endpoint's coordinates, but **equal anchor IDs, not equal coordinates, establish the connection**. Current value checks include a nonblank name, finite coordinates, positive finite dimensions, tilt within ±90°, and a finite length of at least `0.000001 m`, including after snapping. Moving a shared anchor must not collapse another wall. The `0.2 m` endpoint snapping radius is an editing aid, not a tolerance for room closure.

Wall validation failures return `400` problem details with title `Invalid wall` and a reason; missing wall lookups and missing connection targets return `404`. The editor can display optimistic changes while an edit is pending; those changes are not confirmed by the backend yet. A failed update triggers an attempt to reload the authoritative walls. A stroke becomes part of the backend model only after its draft request succeeds. The model on `dev` is shared in process, not isolated by tab or project, and does not survive a restart.

Source: [wall routes](../backend/FurnaView.Api/Endpoints/WallEndpoints.cs), [request/response types](../backend/FurnaView.Api/DTOs/Walls/WallDtos.cs), [wall validation and mutations](../backend/FurnaView.Api/Services/WallService.cs), [error mapping](../backend/FurnaView.Api/Services/WallExceptionHandler.cs), [builder](../frontend/src/pages/builder-page.tsx), and [3D scene](../frontend/src/viewer3d/Scene.tsx).

## 2. Planned: validate for the operation being performed

| Check | Input → output | What it gates |
|---|---|---|
| **Model integrity** | Candidate edit or complete semantic snapshot → acceptance or issues such as missing fields, invalid values, duplicate IDs, and missing references | Accepting edits and saving/reopening in Sprint 3. Rejection does not replace the last accepted state. |
| **Geometry readiness** | Integrity-valid model → geometry diagnostics and resolved room boundaries/measurements where supported | Tasks that need closed, unambiguous rooms. A gap or unsupported junction can block room calculations without blocking Save. |
| **Simulation readiness** | Model with the required geometry + scenario + selected engine → engine-specific issues or approved run inputs | Running analysis. A closed room alone is not enough: e.g. a carbon dioxide (CO₂) model needs ventilation assumptions as well as occupancy and volume. |

For example, two connected walls with an open end can be **integrity-valid and drawable** even though they do not enclose a room and cannot be passed to a room-based solver. Conversely, an endpoint pointing to an anchor that does not exist is an integrity error, not merely a warning about simulation.

## 3. Planned: workspaces, snapshots, and additional geometry

| Boundary | Semantic input | Expected output |
|---|---|---|
| Editor → working model | `workspaceId` plus a committed edit; unfinished strokes, hover, and camera state stay in the tab | Accepted working-model changes including affected entities, or validation issues. Each editor tab has its own bounded backend workspace; edits affect that workspace, not the database. |
| Working model → Save | The complete committed workspace snapshot, project name, and (for an existing project) `projectId` with the expected saved revision | Saved project ID and new revision, or a rejection without a partial write. A stale save must fail atomically without discarding the user's working edits. |
| Open → working model | Selected `projectId` and the target tab workspace | Saved model restored for editing, with the project ID and revision on which the workspace is based. A failed Open leaves the working model unchanged. |
| Working model → viewer | A view of the accepted semantic entities, optionally with a separate editor preview | Drawables and selection by entity ID. Drawing or regenerating a mesh must not change the building or its IDs. |

The snapshot boundary refers to **editable data**, not the current `WallResponse[]` verbatim. Each straight-wall endpoint references an anchor by ID, and each referenced anchor's position is stored once. Restore those IDs before resolving references; do not replay wall-creation commands or snap again. Project ID, workspace ID, saved revision, and entity ID have distinct jobs. Save/Open does not store meshes, selection, unfinished strokes, or derived lengths. Native project files and database mappings are separate representations of the semantic data, not outputs defined by this issue.

- **Straight walls:** keep the existing centreline, shared endpoints, height, thickness, and tilt inputs. A rendered box is not a room boundary.
- **Polygon walls ([#83](https://github.com/SypProject-3blindtocodeMice/SypProject-3blindtocodeMice-/issues/83)):** the separate tool supplies an ordered plan outline and height; the viewer extrudes it vertically. A valid outline is simple, closed, and straight-edged, without holes or self-intersections. Editing its corners keeps its wall ID. Do not invent a centreline for it or automatically reshape its neighbours. Polygon tilt and hosted openings are not part of #83; its Save/Open verification depends on persistence.
- **Floors, rooms, and openings (planned):** preserve their own identities rather than representing them as walls. For example, a room can reference its boundary walls and a door or window can reference its host wall. Shared endpoints describe connectivity, not the physical faces that bound a room. [#16](https://github.com/SypProject-3blindtocodeMice/SypProject-3blindtocodeMice-/issues/16) defines the schema; #14 does not settle junction handling, room lifecycle, or opening placement. [#78](https://github.com/SypProject-3blindtocodeMice/SypProject-3blindtocodeMice-/issues/78) does not store floors, rooms, or openings in Sprint 3.

## 4. Planned: analysis and result display

These are logical shapes, not endpoint names or required JSON properties. They cover the specification's model review, 3D exploration, and analysis flow (REQ_003–REQ_007).

| Boundary | Input | Output |
|---|---|---|
| Validated model + scenario → analysis | Exact immutable building snapshot with revision identity; room IDs, air volumes and relevant connections; fixed scenario inputs such as starting CO₂, occupancy schedule, outdoor conditions, explicit or estimated ventilation flow, run duration and time step | Readiness issues, or a run tied to those immutable inputs. An open window by itself does not give a flow rate. |
| Analysis → results view | A completed result with run ID, model/snapshot identity, scenario inputs, engine ID/version, assumptions, warnings, and typed room series such as `{ roomId, metric: "co2", unit: "ppm", points: [{ timeSeconds, value }] }` | A chart or room overlay keyed by room ID on the matching model revision. After a geometry edit, show old results as historical rather than colouring the new model as if it had been rerun. |

Failed or cancelled runs must not modify the building or replace a completed result. Room averages are not spatial airflow fields. Use seconds for time, parts per million (`ppm`) for CO₂, and cubic metres per hour (`m³/h`) at the flow handoff; a solver using seconds converts the flow to `m³/s` before calculating. This design does not add Sprint 3 version history or analysis storage.

Related: [architecture](ARCHITECTURE.md), [simulation design](SIMULATION.md), and [team decision register](team/DECISION_REGISTER.md).
