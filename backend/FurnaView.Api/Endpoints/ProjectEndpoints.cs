using FurnaView.Api.DTOs.Projects;
using FurnaView.Api.Services;

namespace FurnaView.Api.Endpoints;

public static class ProjectEndpoints
{
    extension(IEndpointRouteBuilder app)
    {
        public IEndpointRouteBuilder RegisterProjectEndpoints()
        {
            app.MapGet("/api/projects", async (ProjectStorageService storage, CancellationToken ct) =>
                Results.Ok(await storage.ListAsync(ct)));
            app.MapPost("/api/workspaces", (WallWorkspaceStore store) =>
                store.Create() is Guid id
                    ? Results.Json(new CreateWorkspaceResponse(id), statusCode: StatusCodes.Status201Created)
                    : Results.Problem(statusCode: StatusCodes.Status503ServiceUnavailable, title: "No workspace available",
                        detail: "Too many editing sessions are active. Try again after an idle workspace expires."));

            var group = app.MapGroup("/api/workspaces/{workspaceId:guid}/projects");
            group.MapPost("/", (Guid workspaceId, SaveNewProjectRequest request, WallWorkspaceStore store,
                ProjectStorageService storage, CancellationToken ct) =>
                store.UseAsync(workspaceId, ws => storage.SaveAsync(ws, request.Name, null, null, ct), ct));
            group.MapPost("/{projectId:guid}/open", (Guid workspaceId, Guid projectId, WallWorkspaceStore store,
                ProjectStorageService storage, CancellationToken ct) =>
                store.UseAsync(workspaceId, ws => storage.OpenAsync(ws, projectId, ct), ct));
            group.MapPut("/{projectId:guid}", (Guid workspaceId, Guid projectId, SaveProjectRequest request, WallWorkspaceStore store,
                ProjectStorageService storage, CancellationToken ct) =>
                store.UseAsync(workspaceId, ws => storage.SaveAsync(ws, request.Name, projectId, request.ExpectedRevision, ct), ct));
            return app;
        }
    }
}
