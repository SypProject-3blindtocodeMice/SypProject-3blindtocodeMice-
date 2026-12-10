namespace FurnaView.Api.Persistence;

public sealed class ProjectRecord
{
    public required Guid Id { get; init; }
    public required string Name { get; set; }
    public long Revision { get; set; } = 1;
}

public sealed class ProjectAnchorRecord
{
    public required Guid ProjectId { get; init; }
    public required Guid Id { get; init; }
    public required double X { get; set; }
    public required double Z { get; set; }
}

public sealed class ProjectWallRecord
{
    public required Guid ProjectId { get; init; }
    public required Guid Id { get; init; }
    public required string Name { get; set; }
    public required Guid StartAnchorId { get; set; }
    public required Guid EndAnchorId { get; set; }
    public required double Height { get; set; }
    public required double Thickness { get; set; }
    public required double TiltDegrees { get; set; }
}

public sealed class ProjectOpeningRecord
{
    public required Guid ProjectId { get; init; }
    public required Guid Id { get; init; }
    public required Guid HostWallId { get; init; }
    public required string Kind { get; init; }
    public required double Offset { get; init; }
    public required double Width { get; init; }
    public required double Height { get; init; }
    public required double SillHeight { get; init; }
}

public sealed class ProjectPolygonWallRecord
{
    public required Guid ProjectId { get; init; }
    public required Guid Id { get; init; }
    public required string Name { get; init; }
    public required double Height { get; init; }
}

public sealed class ProjectPolygonCornerRecord
{
    public required Guid ProjectId { get; init; }
    public required Guid PolygonWallId { get; init; }
    public required int Index { get; init; }
    public required double X { get; init; }
    public required double Z { get; init; }
}
