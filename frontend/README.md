# FurnaView frontend

A building editor with 2D and 3D views, built with React, TypeScript, Vite, Three.js, React Three Fiber, and Drei. The wall API backend is required for loading and saving walls.

## Run locally

Install Node.js 24 and the .NET 10 SDK, then run `npm run dev` from the repository root to start both servers. Alternatively, with the API already running on port 5080, from this directory:

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite, then open the builder. Use **Draw wall** for visual drawing or **+ Add wall by coordinates** for numeric entry. An empty server starts with an empty grid.

## Builder controls

The builder opens in **2D**. The blue button in the bottom-right corner shows the current mode; click it, or focus it with **Tab** and press **Enter** or **Space**, to switch. On small screens it sits above the wall editor. The **?** button in the editor shows controls for the current mode.

### Move around the building

| Action | 2D mouse | 2D touch | 3D mouse | 3D touch |
| --- | --- | --- | --- | --- |
| Pan (slide the view sideways) | Left-drag empty space or right-drag | Drag with one finger away from corner handles | Right-drag | Drag with two fingers |
| Zoom in or out | Mouse wheel | Spread fingers to zoom in; pinch together to zoom out | Mouse wheel | Spread fingers to zoom in; pinch together to zoom out |
| Orbit (look from a different angle) | Disabled | Disabled | Left-drag | Drag with one finger |

**2D** looks straight down without perspective distortion. You can pan and zoom, but you can't rotate or tilt the camera. **3D** also shows the ViewCube in the upper-right: drag it to rotate it independently until you release, or click a face to snap the camera to that view.

For example, pan to a wall in **2D** and switch to **3D** to inspect its height. The view stays centered on the same spot on the floor plan, but each mode remembers its own zoom. Switching doesn't change the walls or clear your selection.

### Draw walls

Click or tap to start a wall, then place points to pin segments. Use **Shift** or **Parallel sides** for a perpendicular pair. Hold **D** and use the arrow keys to adjust height and thickness, or enter exact values in the sidebar. Press **Enter** to save or **Esc** to discard. See the [Wall Pencil guide](../docs/WALL_PENCIL.md) for snapping behavior, the full controls and troubleshooting checks.

### Select and edit walls

Click or tap a wall to open **Wall properties**, or select it from the wall list. Click or tap empty space in the viewport to deselect it.

- In **2D**, left-drag a straight wall or the inside of a polygon wall to move it. On a selected polygon wall, drag a blue corner to reshape the outline (mouse or touch).
- In **3D**, select either wall type, then hold **Ctrl** and left-drag in the viewport to move it along the floor without moving the camera. Regular left- and right-drag still move the camera.
- Shared straight-wall endpoints move together in either view. Press **Esc** to cancel a wall drag.
- Use **Wall properties** to edit the name and height of either wall type, plus the endpoint coordinates, thickness and tilt of straight walls. Polygon thickness is set by its outline. Click **Apply wall edit** to keep the property changes in the workspace.
- Use the project's **Save** or **Save New** to keep your changes for the next time you open it. Switch to **3D** to inspect the changed walls.

The keyboard shortcuts below apply only when a straight wall is selected and focus isn't in a form field.

Use **Undo** and **Redo** in the sidebar for the last 100 placed-object edits, including walls, doors, windows, and wall connections. Outside text fields, use **Ctrl/Cmd+Z** to undo and **Ctrl/Cmd+Shift+Z** or **Ctrl/Cmd+Y** to redo. Finish or cancel active tools and apply or discard property drafts before undoing. History stays in the current tab and resets when you open a project or start a new workspace. Saving doesn't clear history or save it to the project.

Use **Clear all** below the wall list to remove placed objects without changing the grid or camera. Undo restores those objects, but not any unfinished drawing discarded by Clear all.

| Shortcut | Effect on the selected wall |
| --- | --- |
| **← / →** | Move along the X axis by 0.25 m per step |
| **↑ / ↓** | Move along the Z axis by 0.25 m per step |
| **Shift + ← / →** | Turn left or right around the vertical axis by 1° per step |
| **Shift + ↑ / ↓** | Tilt around the base by 1° per step, up to 90° in either direction |

### Place and edit doors and windows

1. In either view, choose **Add Door** or **Add Window** and point at an upright straight wall. Hold **D** and use **↑/↓** to change height or **←/→** to change width. The preview updates without moving the mouse. Release **D** and click to place, or enter exact dimensions in the sidebar. Doors start at the floor. In **3D**, the pointer sets a window's height; in **2D**, set its sill height (how high the bottom is above the floor) in the sidebar.
2. Select the opening in the viewport or from the sidebar list. Use **Move in view** to pick another spot on the same wall (the preview resize shortcut still works), or enter exact dimensions and position and choose **Apply opening edit**. Use **Delete opening** to remove it. Press **Esc** to cancel placement or moving.
3. Use **Save** or **Save New** to keep the openings with your project. Openings move with their wall. They cannot overlap, and wall edits that would leave a cutout out of bounds are rejected.

These are rectangular cutouts through upright straight walls. In 3D, doors show a wood panel and handle, and windows show a frame with translucent glass. These finishes are visual only: polygon and tilted walls, door swings, and simulation behavior are not supported.

Run `npm run typecheck` for a TypeScript check and `npm run build` for a production build.

## Where things live

- `index.html` and `src/main.tsx`: browser and React entry points.
- `src/pages/builder-page.tsx`: builder layout, view mode, and wall selection and editing state.
- `src/components/view_toggler/view-toggler.tsx`: 2D / 3D toggle button.
- `src/components/builder/controls-help.tsx`: on-screen mouse, touch, and keyboard reference.
- `src/api/`: backend communication and API request/response types.
- `src/model/wall.ts`: wall geometry and interaction helpers.
- `src/model/opening.ts`: door/window placement, validation, and geometry for the solid parts around cutouts.
- `src/viewer3d/Scene.tsx`: renders the same walls in both modes, switches cameras, and carries the floor-plan center across modes.
- `src/viewer3d/viewcube.tsx`: camera-following ViewCube, independent rotation and face-click camera snapping.
- `src/viewer3d/WallMesh.tsx`: derives selectable geometry from each wall; does not own its position.
- `src/viewer3d/GroundGrid.tsx`: XZ ground grid and origin markers.
- `src/viewer3d/CameraControls.tsx`: 3D orbit, pan, and zoom controls.
- `src/viewer3d/sceneConfig.ts`: initial camera and grid settings.

### How the camera controls work

1. **One mode value controls the builder.** `BuilderPage` starts with `view` set to `2D`. The toggle displays that value and asks `BuilderPage` to change it on click. The scene uses the new value to choose a camera, and the **?** menu uses it to show the right gestures. The walls and their selection are separate state, so changing the view doesn't reload the walls or affect editing.
2. **The same scene is seen through two different cameras.** In 2D, the orthographic camera points straight down and shows objects at the same scale regardless of distance from the camera. It starts with 24 m visible along the shorter side of the viewport; the longer side shows more of the plan rather than stretching it. In 3D, the perspective camera makes distant objects look smaller, which helps show depth and height.
3. **The input mapping changes, not the model.** Both cameras use `OrbitControls`, a library component that handles mouse and touch gestures. In 2D, left-drag is mapped to panning instead of orbiting, and rotation is disabled. A two-finger gesture can pan by moving both fingers together or zoom by changing the distance between them. The inactive camera's controls stay mounted but don't respond to input.

**What gets carried over when switching?** Each camera has a *target*, the point it's looking at. The floor uses the X and Z axes; Y is height. If you pan until the target is at X = 6 m and Z = −3 m in 2D, the 3D camera moves to look at that same floor location. The code moves both the incoming camera and its target by the same horizontal offset. Moving only the target would swivel the camera; copying the outgoing camera's position would put the 3D camera directly overhead. Neither happens, so the destination mode keeps its own angle, height, and zoom.

**Why doesn't resizing reset 2D zoom?** The viewport dimensions determine the camera's starting visible area. Scrolling or pinching changes a separate zoom factor. When the window changes size, the code recalculates the visible area's proportions but leaves that zoom factor alone. The 3D camera's proportions are also updated while 2D is active, so its view and ViewCube are positioned correctly when you switch back.

Walls can be connected by endpoints, but this is not a validated room or complete building model. Unsaved workspace edits are stored in memory and are lost when the backend restarts.
