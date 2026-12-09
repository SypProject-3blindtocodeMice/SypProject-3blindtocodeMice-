# FurnaView — Model units, coordinates, and IDs

Sprint 3 model convention ([#13](https://github.com/SypProject-3blindtocodeMice/SypProject-3blindtocodeMice-/issues/13)). This document separates current builder behavior from requirements for future storage and analysis. Team sign-off is tracked in [#15](https://github.com/SypProject-3blindtocodeMice/SypProject-3blindtocodeMice-/issues/15).

## Units

Use the following units at the model handoff. Convert inputs from other units explicitly; do not infer units from the size of a number.

| Quantity | Unit | Example |
|---|---|---|
| Positions, lengths, heights, thicknesses, and opening offsets | metres (`m`) | A 150 mm wall is `0.15` m thick. |
| Floor area and room volume | square metres (`m²`) and cubic metres (`m³`) | A 12 m² room at a constant 2.5 m clear height has 30 m³ of air volume. |
| Analysis duration, time step, and elapsed result time | seconds (`s`) | A five-minute step is `300` s. |
| Carbon dioxide (CO₂) concentration | parts per million by volume (`ppm`) | Enter `800` in a ppm field, not `0.0008` (the equivalent volume fraction). |
| Volumetric airflow | cubic metres per hour (`m³/h`) | 72 m³/h becomes 0.02 m³/s in equations that integrate in seconds. |
| Wall tilt in the builder API | degrees (`tiltDegrees`) | The renderer converts degrees to radians at its boundary. |

Analysis units define a handoff, not a claim that the current builder runs a simulation. For the planned solver, convert flow from m³/h to m³/s by dividing by 3,600 before using a time step in seconds. Convert ppm to a volume fraction by dividing by 1,000,000 when an equation expects a fraction.

## Model coordinates

- Use a **right-handed** coordinate system. `X` and `Z` are horizontal; positive `Y` is up. The current builder draws on the ground plane at `Y = 0`, so its plan points are `{ x, z }`.
- Plan and 3D views use the same positions. For example, the plan point `{ "x": 2, "z": -1 }` maps to the 3D point `(2, 0, -1)`, and its distance from the origin is `√5` metres. The top-down camera displays `−Z` toward the top of the view; that does not make `−Z` geographic north.
- A floor-plan image's pixel coordinates are not model coordinates. A future importer must explicitly map pixel positions, scale, and orientation to model metres. If building north is needed, record it separately from the model axes.
- Today's straight-wall endpoints lie on the centreline. `length` is the horizontal distance between them and is derived. A wall from `(0, 0)` to `(3, 4)` in plan has a length of `5` m regardless of tilt. This describes the current editor, not a restriction on future polygon wall footprints.

## Identity and shared anchors

- Use stable UUIDs (universally unique identifiers). The current C# wall and anchor models use `Guid`; in JSON represent an ID as a hyphenated string, for example `8f14e45f-ea12-4c28-9a88-47f741d1bedd`. IDs are not names, array positions, coordinates, or renderer IDs.
- Moving, renaming, or resizing a wall does not change its wall ID. Creating a distinct wall gives it a new ID. Keep object identity separate from the revision of the saved project.
- Connected straight-wall endpoints refer to the **same anchor ID**, such as wall A's `endAnchorId` and wall B's `startAnchorId`. Equal coordinates alone do not prove a connection. Moving an existing anchor retains its ID; an endpoint reconnected by snapping or a manual connection refers to the target anchor's ID.
- **Save/Open requirement, not yet implemented:** preserve wall and anchor IDs and restore one anchor per saved ID, then resolve endpoint references to those anchors. Reopening must not run snapping again or generate replacement IDs for the saved walls and anchors. Derived meshes do not establish identity.

Current code references: [backend wall and anchor model](../backend/FurnaView.Api/Models/Wall.cs), [wall edit and connection behavior](../backend/FurnaView.Api/Services/WallService.cs), [top-down camera](../frontend/src/viewer3d/Scene.tsx), and [3D wall orientation and tilt](../frontend/src/viewer3d/wall-pose.ts).
