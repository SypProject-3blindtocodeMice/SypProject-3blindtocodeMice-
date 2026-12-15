namespace FurnaView.Api.Models;

public sealed record PolygonCorner(double X, double Z);

public sealed record PolygonWall(Guid Id, string Name, double Height, IReadOnlyList<PolygonCorner> Outline);
