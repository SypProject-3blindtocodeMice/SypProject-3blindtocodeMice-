using FurnaView.Api.Models;

namespace FurnaView.Api.DTOs.Walls;

internal sealed record WorkspaceGeometryEdit(
    WallResponse?[]? Walls, PolygonWallSnapshotEdit?[]? PolygonWalls, OpeningSnapshot?[]? Openings);

internal sealed record PolygonWallSnapshotEdit(Guid Id, string? Name, double? Height, PolygonCornerInput?[]? Outline);

internal sealed record WorkspaceGeometry(
    IReadOnlyList<WallResponse> Walls, IReadOnlyList<PolygonWall> PolygonWalls, IReadOnlyList<OpeningSnapshot> Openings);
