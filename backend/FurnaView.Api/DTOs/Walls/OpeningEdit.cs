namespace FurnaView.Api.DTOs.Walls;

public sealed record OpeningEdit(string? Kind, Guid HostWallId, double? Offset, double? Width, double? Height, double? SillHeight);
