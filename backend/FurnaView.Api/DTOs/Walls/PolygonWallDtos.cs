namespace FurnaView.Api.DTOs.Walls;

// Nullable inputs distinguish missing values from valid coordinates at zero.
public sealed record PolygonCornerInput(double? X, double? Z);

public sealed record PolygonWallEdit(string? Name, double? Height, PolygonCornerInput?[]? Outline);
