namespace FurnaView.Api.Models;

// Logical model from MODEL_SCHEMA.md, independent of the wall API and database mapping.
public sealed record BuildingModelSnapshot
{
    public required Guid Id { get; init; }
    public required string Name { get; init; }
    public required IReadOnlyList<FloorSnapshot> Floors { get; init; }
    public required IReadOnlyList<AnchorSnapshot> Anchors { get; init; }
    public required IReadOnlyList<StraightWallSnapshot> Walls { get; init; }
    public required IReadOnlyList<RoomSnapshot> Rooms { get; init; }
    public required IReadOnlyList<OpeningSnapshot> Openings { get; init; }
}

public sealed record FloorSnapshot
{
    public required Guid Id { get; init; }
    public required string Name { get; init; }
    public required double Elevation { get; init; }
}

public sealed record AnchorSnapshot
{
    public required Guid Id { get; init; }
    public required Guid FloorId { get; init; }
    public required double X { get; init; }
    public required double Z { get; init; }
}

public sealed record StraightWallSnapshot
{
    public required Guid Id { get; init; }
    public required Guid FloorId { get; init; }
    public required string Name { get; init; }
    public required string Kind { get; init; }
    public required Guid StartAnchorId { get; init; }
    public required Guid EndAnchorId { get; init; }
    public required double Height { get; init; }
    public required double Thickness { get; init; }
    public required double TiltDegrees { get; init; }
}

public sealed record RoomSnapshot
{
    public required Guid Id { get; init; }
    public required Guid FloorId { get; init; }
    public required string Name { get; init; }
    public required IReadOnlyList<RoomBoundaryRefSnapshot> Boundary { get; init; }
    public double? ClearHeight { get; init; }
}

public sealed record RoomBoundaryRefSnapshot
{
    public required Guid WallId { get; init; }
    public required string Direction { get; init; }
}

public sealed record OpeningSnapshot
{
    // Decimal editor inputs and wall translations can introduce sub-nanometre roundoff.
    internal const double FitTolerance = 1e-9;

    public required Guid Id { get; init; }
    public required Guid HostWallId { get; init; }
    public required string Kind { get; init; }
    public required double Offset { get; init; }
    public required double Width { get; init; }
    public required double Height { get; init; }
    public required double SillHeight { get; init; }
}
