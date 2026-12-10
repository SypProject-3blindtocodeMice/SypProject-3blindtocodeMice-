using FurnaView.Api.DTOs.Walls;
using FurnaView.Api.Models;

namespace FurnaView.Api.DTOs.Projects;

public sealed record CreateWorkspaceResponse(Guid WorkspaceId);
public sealed record ProjectSummary(Guid Id, string Name, long Revision);
public sealed record OpenProjectResponse(ProjectSummary Project, IReadOnlyList<WallResponse> Walls,
    IReadOnlyList<PolygonWall> PolygonWalls, IReadOnlyList<OpeningSnapshot> Openings);
public sealed record SaveNewProjectRequest(string? Name);
public sealed record SaveProjectRequest(string? Name, long ExpectedRevision);
