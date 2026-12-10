using FurnaView.Api.DTOs.Walls;
using FurnaView.Api.Models;

namespace FurnaView.Api.Services;

internal static class WorkspaceGeometryRestore
{
    // Called under the workspace lock. Validate the entire snapshot before changing any live collection.
    public static WorkspaceGeometry Apply(WallWorkspace workspace, WorkspaceGeometryEdit edit)
    {
        if (edit.Walls is null || edit.PolygonWalls is null || edit.Openings is null)
            throw new WallValidationException("Provide walls, polygonWalls and openings, even when empty.");

        var wallIds = new HashSet<Guid>();
        var anchors = new Dictionary<Guid, Anchor>();
        Anchor ResolveAnchor(Guid id, FloorPoint point)
        {
            if (id == Guid.Empty)
                throw new WallValidationException("An anchor ID cannot be empty.");
            if (!anchors.TryGetValue(id, out var anchor))
                anchors.Add(id, anchor = new Anchor(id, point.X, point.Z));
            else if (anchor.X != point.X || anchor.Z != point.Z)
                throw new WallValidationException("A shared anchor must have the same coordinates on every wall.");
            return anchor;
        }

        var walls = edit.Walls.Select(wall =>
        {
            if (wall is null || wall.Id == Guid.Empty || !wallIds.Add(wall.Id))
                throw new WallValidationException("A wall ID must be nonempty and unique.");
            WallService.Validate(wall.Name, wall.Start, wall.End, wall.Height, wall.Thickness, wall.TiltDegrees);
            return new Wall(wall.Id, wall.Name.Trim(), ResolveAnchor(wall.StartAnchorId, wall.Start),
                ResolveAnchor(wall.EndAnchorId, wall.End), wall.Height, wall.Thickness, wall.TiltDegrees);
        }).ToArray();

        var polygons = edit.PolygonWalls.Select(polygon =>
        {
            if (polygon is null || polygon.Id == Guid.Empty || !wallIds.Add(polygon.Id))
                throw new WallValidationException("A wall ID must be nonempty and unique.");
            return PolygonWallService.Validate(polygon.Id, new PolygonWallEdit(polygon.Name, polygon.Height, polygon.Outline));
        }).ToArray();

        var hosts = walls.Select(WallService.Map).ToDictionary(wall => wall.Id);
        var openingValidator = new OpeningService();
        foreach (var opening in edit.Openings)
        {
            if (opening is null || !hosts.TryGetValue(opening.HostWallId, out var host))
                throw new WallValidationException("Each opening needs a straight host wall in the snapshot.");
            openingValidator.Restore(opening, host);
        }

        var openings = openingValidator.GetAll();
        var restoredWalls = workspace.Walls.ReplaceAll(walls);
        workspace.PolygonWalls.ReplaceAll(polygons);
        workspace.Openings.ReplaceAll(openings);
        return new WorkspaceGeometry(restoredWalls, workspace.PolygonWalls.GetAll(), openings);
    }
}
