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

From the repository root, using the .NET 10 SDK or newer:

```sh
dotnet tool restore
dotnet ef database update --project backend/FurnaView.Api -- --environment Development
```

The command creates `backend/FurnaView.Api/furnaview.dev.db` if missing and
applies migrations (versioned database schema changes) that have not yet been
applied. Run it again after pulling new migrations. The initial migration creates
`Projects`, `Anchors`, and `Walls`. Projects store a name and a saved revision
(starting at 1). Each straight wall stores its dimensions, tilt, and ordered
endpoint IDs. A shared anchor stores its coordinates once per project, and the
database rejects endpoints that are missing or belong to another project.
The [model schema](../docs/MODEL_SCHEMA.md#what-goes-into-sprint-3-storage)
explains why this migration omits storeys, rooms, openings, polygon walls, and
derived meshes.

The API does not create or migrate databases at startup, and the wall endpoints
still use in-memory storage. Save/Open is separate from this migration.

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

## Wall contract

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
intersection, perpendicularity or other CAD constraints. Anchor positions are
held in memory and are lost when the server restarts. One service-wide lock
protects validation and updates across connected walls.
