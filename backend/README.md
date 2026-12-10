# Backend

Sprint 1 prototype: `FurnaView.Api/` is a .NET 10 ASP.NET Core Minimal API;
`FurnaView.Api.Tests/` contains service, repository and HTTP integration tests.

```sh
dotnet run --project backend/FurnaView.Api --urls http://localhost:5080
dotnet test backend/FurnaView.Api.Tests/FurnaView.Api.Tests.csproj
```

Run these commands from the repository root. Run `npm run dev` in `frontend/`;
Vite proxies `/api` to the local backend on port 5080.

## Development database

FurnaView uses SQLite with Entity Framework Core (EF Core) for project storage.
SQLite is a local database file, so teammates can apply the same schema changes
without running a separate database server or sharing credentials. SQLite is public
domain; EF Core and the `dotnet-ef` tool use the MIT license.

The root `npm run dev` command restores the local .NET tool and updates the
default Development database before starting either server. If the update
fails, neither server starts. Automatic migration is skipped when the backend
uses a custom environment, database connection, or content root.

If you start the API directly with `dotnet run`, or use a custom database,
apply migrations explicitly. From the repository root:

```sh
dotnet tool restore
dotnet ef database update --project backend/FurnaView.Api -- --environment Development
```

The command creates `backend/FurnaView.Api/furnaview.dev.db` if missing and
applies migrations (versioned database schema changes) that have not yet been
applied. Run it again after pulling new migrations if you don't use the root
dev command. The initial migration creates
`Projects`, `Anchors`, and `Walls`. Projects store a name and a saved revision
(starting at 1). Each straight wall stores its dimensions, tilt, and ordered
endpoint IDs. A shared anchor stores its coordinates once per project, and the
database rejects endpoints that are missing or belong to another project.
The `AddProjectPolygonWalls` migration adds `PolygonWalls` and `PolygonCorners`
without changing the original tables. Each corner is stored with its index
within that wall, so Open can restore the outline in the same order.
`AddProjectOpenings` adds door and window cutouts linked to straight walls in
the same project. No storeys, rooms, or derived meshes are stored.

The API itself does not migrate databases at startup, and neither does the
build command. You can edit in memory before provisioning a database, but
project Save/Open needs the schema to be current.

The Development default lives in `FurnaView.Api/appsettings.Development.json`.
Override it with the `ConnectionStrings__ProjectDatabase` environment variable
or pass a one-off value:

```sh
dotnet ef database update --project backend/FurnaView.Api -- --environment Development "--ConnectionStrings:ProjectDatabase=Data Source=furnaview.scratch.db;Foreign Keys=True"
```

Relative file paths resolve from the API content root. For a database outside
the checkout, use an absolute path in an existing writable directory. `.db` files
and their WAL sidecar files are ignored by Git. Do not commit credentials.

**Tests:** Run `dotnet test backend/FurnaView.Api.Tests/FurnaView.Api.Tests.csproj`
from the repository root. No developer database setup is required: the tests
apply migrations to their own temporary file or in-memory SQLite database.

**Hosting later:** A small pilot can run one backend instance with its database
on a persistent local disk and regular backups. Keep the database outside the
public web root. SQLite allows one writer at a time; if multiple backend
instances need to share saved projects, reassess with PostgreSQL rather than
sharing the SQLite file over a network drive. This change does not configure a
deployment.

## Workspaces and saved projects

The builder creates a workspace for each tab and uses only that workspace's
wall and opening routes. Editing, drawing, and Clear All change the workspace, not the
saved project. Use **Save New** to name and create a project, **Save** to
update the current project, and **Browse saved projects → Open** to restore
a saved project in the tab.

| Request | Result |
|---|---|
| `POST /api/workspaces` | `201` with `{ "workspaceId": "…" }` for a new empty workspace. |
| `GET /api/projects` | A list of summaries (`id`, `name`, `revision`), without geometry. |
| `POST /api/workspaces/{workspaceId}/projects` with `{ "name": "…" }` | `201` with the newly saved summary; that project becomes current in the workspace. |
| `POST /api/workspaces/{workspaceId}/projects/{projectId}/open` | `{ project, walls, polygonWalls, openings }` from the saved model, restored by ID without snapping. |
| `PUT /api/workspaces/{workspaceId}/projects/{projectId}` with `{ "name": "…", "expectedRevision": 1 }` | The updated summary with the next revision, or `409` if the revision is stale. |

Save replaces the full validated snapshot, including both wall types and their cutouts, in one transaction. If a
save fails, the previous saved model and working edits remain unchanged. After
a revision conflict, reopen the saved version or use **Save New** to keep your
current edits as a separate project.

Workspaces live in memory, expire after two idle hours, and are limited to
128 per API instance. An expired or unknown workspace returns `404` with
`code: "workspace_unavailable"`; it cannot access or change the legacy shared
wall store. After a restart, open a saved project in a new workspace: unsaved
edits do not survive. This prototype does not have accounts or access control;
workspace IDs isolate editing sessions, not users' permissions.

## Wall contract

The routes below show the legacy shared prototype API. Substitute
`/api/workspaces/{workspaceId}/walls` for `/api/walls` to make the same
requests in an isolated workspace. The builder does not access the legacy API.

`GET /api/walls`, `GET /api/walls/{id}`, `POST /api/walls`, and
`PUT /api/walls/{id}` exchange JSON DTOs, not the internal `Wall` class.
`POST /api/walls/draft` accepts an array of create requests and validates the
whole draft before storing any walls. See the [Wall Pencil guide](../docs/WALL_PENCIL.md#implementation-and-api)
for the batch contract and automatic snapping rules.
`DELETE /api/walls` clears the current wall model and returns `204 No Content`,
even when there are no walls.
`POST /api/walls/{id}/connections` accepts
`{ "endpoint": "start", "targetWallId": "<guid>", "targetEndpoint": "end" }`
and returns all updated walls. A create request looks like:

```json
{"name":"North wall","start":{"x":0,"z":0},"end":{"x":4,"z":0},"height":2.5,"thickness":0.15}
```

Coordinates and dimensions use **metres**. `X` and `Z` form the local floor
plane, `Y` points up, and the floor has `Y=0`. A wall runs horizontally from
`start` to `end`, rises by `height` and has `thickness` across its centerline.
The client derives mesh center as the midpoint and yaw from the endpoint vector;
the domain stores neither redundant center/length nor a Three.js transform.
Response `length` is derived; `startAnchorId` and `endAnchorId` identify shared
endpoints. Tilt is visual-only rotation about the base, limited to ±90°.

Connecting snaps the chosen endpoint onto a target wall endpoint, sharing its
anchor identity. Moving a wall through PUT moves its shared anchors, hence also
the attached endpoints of neighboring walls. The server rejects moves or
connections that collapse any wall; it does not solve room closure, wall
intersection, perpendicularity or other CAD constraints. A lock per wall model
protects validation and updates across connected walls.

For workspace wall updates, add `?includeWorkspaceWalls=true` to the wall `PUT`
to return all straight walls, including snapped and connected changes, from that
same request. Without the option, the response is the updated wall only.

### Undo and redo

`PUT /api/workspaces/{workspaceId}/geometry` accepts `walls`, `polygonWalls`,
and `openings` arrays in the same shapes returned by Project Open. Send all
three arrays even if empty. It validates and replaces workspace geometry in
one operation, preserving object IDs and shared anchors without re-snapping.
The response contains the restored arrays. It does not change the open
project's name, saved revision, or stored data.

### Polygon walls

The separate **Polygon wall** tool draws on the 2D plan. Place at least three
corners, set the height, and click the first corner or choose **Finish outline**.
Select the wall and drag a blue corner in 2D to change its outline. Both views
draw the accepted outline; no corners are attached to neighboring walls.

The workspace-only collection `/api/workspaces/{workspaceId}/polygon-walls`
supports `GET` and `POST`; add `/{id}` for `GET`, `PUT`, or `DELETE`. Create
and edit accept, for example:

```json
{"name":"Tapered wall","height":2.5,"outline":[{"x":0,"z":0},{"x":4,"z":0},{"x":4,"z":0.2},{"x":0,"z":0.6}]}
```

The response adds a stable `id`. The outline closes implicitly from the last
corner to the first: do not repeat it. The backend accepts one simple outline
of 3–128 corners and a positive height; it rejects missing values, coincident
corners, crossing or overlapping edges, and degenerate outlines. Failed edits
leave the last accepted wall unchanged. `DELETE /api/workspaces/{workspaceId}/walls`
clears both wall types and their openings in one operation; the legacy shared
route continues to handle straight walls only.

### Door and window openings

`GET` and `POST` use `/api/workspaces/{workspaceId}/openings`. Add `/{id}` for
`PUT` or `DELETE`. Create and edit accept, for example:

```json
{"hostWallId":"<guid>","kind":"window","offset":1.4,"width":1.2,"height":0.9,"sillHeight":0.9}
```

The response adds a stable `id`. `offset` measures the distance along the
wall from its start to the opening's near edge. `sillHeight` is the distance
from the base to the opening's bottom and must be zero for doors. Cutouts
must fit on upright straight walls without overlapping. An edit cannot change
the host or kind. Deleting a wall also deletes its openings. Wall edits
(including changes carried through shared endpoints) fail if they would make
an existing cutout invalid.
