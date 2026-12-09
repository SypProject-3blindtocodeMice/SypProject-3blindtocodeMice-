using FurnaView.Api.DTOs.Walls;

namespace FurnaView.Api.DTOs.Projects;

public sealed record CreateWorkspaceResponse(Guid WorkspaceId);
public sealed record ProjectSummary(Guid Id, string Name, long Revision);
public sealed record OpenProjectResponse(ProjectSummary Project, IReadOnlyList<WallResponse> Walls);
public sealed record SaveNewProjectRequest(string? Name);
public sealed record SaveProjectRequest(string? Name, long ExpectedRevision);
