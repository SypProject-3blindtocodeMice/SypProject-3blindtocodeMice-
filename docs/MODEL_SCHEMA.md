# FurnaView — Semantic building model schema

Draft for [#16](https://github.com/SypProject-3blindtocodeMice/SypProject-3blindtocodeMice-/issues/16) and team review under [#15](https://github.com/SypProject-3blindtocodeMice/SypProject-3blindtocodeMice-/issues/15). This is a logical schema for the editable building. It is not a public API, a native project file format, or a database migration. Field names illustrate the contract rather than requiring identical names in every mapping.

## Entities and fields

All IDs below are stable UUIDs (universally unique identifiers). Each collection is keyed by its entity ID within the project and entity type. References are typed by the field that holds them (`wallId` cannot resolve to a room). Coordinates are metres on a right-handed X/Z plan with Y up; a storey's `elevation` is its Y position. Fields are required unless marked optional. A collection can be empty, and collection order has no meaning unless stated otherwise.

| Entity or value | Fields | Meaning |
|---|---|---|
| Building model | `id`, `name`, `floors[]`, `anchors[]`, `walls[]`, `rooms[]`, `openings[]` | One semantic model. The saved project revision identifies a particular saved state; it is not an entity ID and is tracked separately from the geometry. |
| `Floor` | `id`, `name`, `elevation` | A storey, not a physical slab. Other entities belong to it directly or through their host. The current wall editor uses one implicit storey at Y = 0. |
| `Anchor` | `id`, `floorId`, `x`, `z` | A shared plan point for straight-wall endpoints. Two different anchors can have the same coordinates without being connected. |
| `StraightWall` | `id`, `floorId`, `name`, `kind: "straight"`, `startAnchorId`, `endAnchorId`, `height`, `thickness`, `tiltDegrees` | Ordered centreline endpoints. Thickness is centred on the centreline. Height is measured before tilt; tilt is in degrees. Length is computed from the two anchors, not stored as editable data. |
| `PolygonWall` ([#83](https://github.com/SypProject-3blindtocodeMice/SypProject-3blindtocodeMice-/issues/83)) | `id`, `floorId`, `name`, `kind: "polygon"`, `outline[]` of `{ x, z }`, `height` | The ordered outline is the editable footprint. It closes from the last vertex to the first, without a repeated closing vertex. The wall is vertical; it has no centreline, shared-anchor fields, tilt, or independent thickness. |
| `Room` (planned) | `id`, `floorId`, `name`, `boundary[]` of `RoomBoundaryRef`, optional `clearHeight` | A named space. Boundary entries run in perimeter order for the initial straight-wall room use case. If supplied, `clearHeight` is the proposed usable height of the room, not automatically the height of any particular wall. Area, volume, and adjacency are derived, not independently editable. |
| `RoomBoundaryRef` (initial straight-wall use case) | `wallId`, `direction: "forward"` or `"reverse"` | Traverse that wall from start to end (`forward`) or end to start (`reverse`). This expresses topology; it does not select or compute an inside face. No polygon-edge room mapping is defined here. |
| `Opening` | `id`, `hostWallId`, `kind: "door"`, `"window"`, or `"vent"`, `offset`, `width`, `height`, `sillHeight` | Placement shape for a straight-wall host: `offset` is the distance from the ordered start to the opening's near edge; `sillHeight` is the distance above the base in the wall's local height direction. An opening inherits the host's floor. The builder supports door and window cutouts on upright straight walls, but not vents or polygon hosts. Open/closed behavior is not implemented. |

## Relationships and validation

- **Storey ownership:** each anchor, wall, and room references an existing floor in this building. Both anchors of a straight wall belong to its floor. Its distinct endpoint IDs must resolve to two points at least `0.000001 m` apart, with finite distance. Restore shared anchors by ID, never by snapping coordinates.
- **Room boundaries:** every room boundary entry resolves to an existing supported wall on the room's floor. Two rooms can refer to the same wall ID, traversing it in opposite directions where both traverse that whole wall. Do not duplicate the wall for the second room. An empty or open boundary may be an unfinished room; geometry validation, not referential integrity, decides whether it encloses usable space. There is no separately authored polygon competing with those boundary references.
- **Opening placement:** `hostWallId` resolves to an existing straight wall in the same model. Sizes are positive and finite; offsets are finite and nonnegative. For the defined placement, `offset + width` must fit within centreline length and `sillHeight + height` within wall height. Tilted-wall cutouts and the behavior of an opening when its host is reversed, shortened, split, or deleted are not defined by this schema. A host edit must not leave a dangling or out-of-bounds opening in an accepted snapshot.
- **Builder opening rules:** Doors start at floor level; cutouts cannot overlap or be placed on tilted walls. Edits preserve offsets relative to the host's start, and invalid host edits are rejected. Deleting the host deletes its openings.
- **Intrinsic geometry:** floor elevations and plan coordinates must be finite; wall dimensions and any supplied clear height must be positive finite values. Straight-wall tilt remains finite and within ±90°. For a polygon wall the outline itself is stored geometry, so it must have at least three distinct finite vertices, form a simple closed straight-edged outline with nonzero area, and have no holes or self-intersections. This is different from requiring multiple walls to close a room, which is not an integrity check.
- **Integrity versus readiness:** reject missing required fields, blank names, duplicate IDs within a collection, dangling or wrong-floor references, and invalid entity values. Do not reject an otherwise valid building just because its walls cannot yet make a closed room or because scenario inputs are missing. Junction rules, physical inside faces, numeric geometry tolerances beyond the existing straight-wall minimum, room identity on split/merge, and analysis readiness are separate work.

## Example: an unfinished model with valid reference structure

This example shows a storey, two connected walls, one draft room boundary, and a door. The `endAnchorId` of the first wall is the `startAnchorId` of the second. The door references the first wall, not either anchor. The room has no computed area or volume because these walls do not enclose it. This is an illustration of the logical fields, not the closed two-room fixture from [#18](https://github.com/SypProject-3blindtocodeMice/SypProject-3blindtocodeMice-/issues/18).

```json
{
  "id": "8f14e45f-ea12-4c28-9a88-47f741d1bedd",
  "name": "Entry sketch",
  "floors": [
    { "id": "642be367-301c-4c20-99de-000000000001", "name": "Ground", "elevation": 0 }
  ],
  "anchors": [
    { "id": "642be367-301c-4c20-99de-000000000002", "floorId": "642be367-301c-4c20-99de-000000000001", "x": 0, "z": 0 },
    { "id": "642be367-301c-4c20-99de-000000000003", "floorId": "642be367-301c-4c20-99de-000000000001", "x": 4, "z": 0 },
    { "id": "642be367-301c-4c20-99de-000000000004", "floorId": "642be367-301c-4c20-99de-000000000001", "x": 4, "z": 3 }
  ],
  "walls": [
    {
      "id": "642be367-301c-4c20-99de-000000000005", "floorId": "642be367-301c-4c20-99de-000000000001",
      "name": "Entry wall", "kind": "straight",
      "startAnchorId": "642be367-301c-4c20-99de-000000000002", "endAnchorId": "642be367-301c-4c20-99de-000000000003",
      "height": 2.5, "thickness": 0.15, "tiltDegrees": 0
    },
    {
      "id": "642be367-301c-4c20-99de-000000000006", "floorId": "642be367-301c-4c20-99de-000000000001",
      "name": "Side wall", "kind": "straight",
      "startAnchorId": "642be367-301c-4c20-99de-000000000003", "endAnchorId": "642be367-301c-4c20-99de-000000000004",
      "height": 2.5, "thickness": 0.15, "tiltDegrees": 0
    }
  ],
  "rooms": [
    {
      "id": "642be367-301c-4c20-99de-000000000007", "floorId": "642be367-301c-4c20-99de-000000000001",
      "name": "Entry",
      "boundary": [
        { "wallId": "642be367-301c-4c20-99de-000000000005", "direction": "forward" },
        { "wallId": "642be367-301c-4c20-99de-000000000006", "direction": "forward" }
      ]
    }
  ],
  "openings": [
    {
      "id": "642be367-301c-4c20-99de-000000000008", "hostWallId": "642be367-301c-4c20-99de-000000000005",
      "kind": "door", "offset": 1, "width": 0.9, "height": 2.05, "sillHeight": 0
    }
  ]
}
```

## What goes into Sprint 3 storage

[#78](https://github.com/SypProject-3blindtocodeMice/SypProject-3blindtocodeMice-/issues/78) and [#80](https://github.com/SypProject-3blindtocodeMice/SypProject-3blindtocodeMice-/issues/80) start with project metadata and the builder's straight walls and shared anchors. There is no need to store an explicit floor row for the existing one-storey builder: the initial persistence mapping can use the implicit ground plane and omit `floorId` from persisted walls and anchors. It must still enforce project ownership for wall/anchor references. Floors, rooms, and openings are not part of that migration. Polygon persistence is a separate #83 acceptance check dependent on Save/Open; it does not make #80 responsible for implementing polygon geometry.

The [current wall model](../backend/FurnaView.Api/Models/Wall.cs) holds endpoint objects, and the [current HTTP response](../backend/FurnaView.Api/DTOs/Walls/WallDtos.cs) repeats coordinates on walls for convenient rendering. Neither is the snapshot storage shape: store each anchor once, preserve the ordered wall references, and derive response coordinates and lengths when loading. Do not persist meshes or renderer state. The logical schema does not prescribe tables, file encodings, or an import/export feature.
