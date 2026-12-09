using FurnaView.Api.DTOs.Walls;
using FurnaView.Api.Services;

namespace FurnaView.Api.Endpoints;

public static class WallEndpoints
{
    extension(IEndpointRouteBuilder app)
    {
        public IEndpointRouteBuilder RegisterWallEndpoints()
        {
            MapWallRoutes(app.MapGroup("/api/walls"));
            MapWallRoutes(app.MapGroup("/api/workspaces/{workspaceId:guid}/walls"));
            MapPolygonRoutes(app.MapGroup("/api/workspaces/{workspaceId:guid}/polygon-walls"));
            return app;
        }
    }

    private static void MapWallRoutes(RouteGroupBuilder group)
    {
        group.MapGet("/", (Delegate)((HttpContext http) => UseWalls(http, service => Results.Ok(service.GetAll()))));
        group.MapGet("/{id:guid}", (Guid id, HttpContext http) => UseWalls(http, service =>
            service.Get(id) is { } wall ? Results.Ok(wall) : Results.NotFound()));
        group.MapPost("/", (CreateWallRequest request, HttpContext http) => UseWalls(http, service =>
        {
            var wall = service.Create(request);
            return Results.Created($"{http.Request.Path.Value?.TrimEnd('/')}/{wall.Id}", wall);
        }));
        group.MapPost("/draft", (CreateWallRequest?[] requests, HttpContext http) =>
            UseWalls(http, service => Results.Ok(service.CreateDraft(requests))));
        group.MapPut("/{id:guid}", (Guid id, UpdateWallRequest request, HttpContext http) => UseWalls(http, service =>
            service.Update(id, request) is { } wall ? Results.Ok(wall) : Results.NotFound()));
        group.MapDelete("/{id:guid}", (Guid id, HttpContext http) => UseWalls(http, service =>
            service.Delete(id) ? Results.NoContent() : Results.NotFound()));
        group.MapDelete("/", (Delegate)ClearWalls);
        group.MapPost("/{id:guid}/connections", (Guid id, ConnectWallRequest request, HttpContext http) => UseWalls(http, service =>
            service.Connect(id, request) is { } walls ? Results.Ok(walls) : Results.NotFound()));
    }

    private static void MapPolygonRoutes(RouteGroupBuilder group)
    {
        group.MapGet("/", (Guid workspaceId, WallWorkspaceStore store, CancellationToken ct) =>
            store.UseAsync(workspaceId, ws => Task.FromResult(Results.Ok(ws.PolygonWalls.GetAll())), ct));
        group.MapGet("/{id:guid}", (Guid workspaceId, Guid id, WallWorkspaceStore store, CancellationToken ct) =>
            store.UseAsync(workspaceId, ws => Task.FromResult(ws.PolygonWalls.Get(id) is { } wall ? Results.Ok(wall) : Results.NotFound()), ct));
        group.MapPost("/", (Guid workspaceId, PolygonWallEdit edit, WallWorkspaceStore store, CancellationToken ct) =>
            store.UseAsync(workspaceId, ws =>
            {
                var wall = ws.PolygonWalls.Create(edit);
                return Task.FromResult(Results.Created($"/api/workspaces/{workspaceId}/polygon-walls/{wall.Id}", wall));
            }, ct));
        group.MapPut("/{id:guid}", (Guid workspaceId, Guid id, PolygonWallEdit edit, WallWorkspaceStore store, CancellationToken ct) =>
            store.UseAsync(workspaceId, ws => Task.FromResult(ws.PolygonWalls.Update(id, edit) is { } wall ? Results.Ok(wall) : Results.NotFound()), ct));
        group.MapDelete("/{id:guid}", (Guid workspaceId, Guid id, WallWorkspaceStore store, CancellationToken ct) =>
            store.UseAsync(workspaceId, ws => Task.FromResult(ws.PolygonWalls.Delete(id) ? Results.NoContent() : Results.NotFound()), ct));
    }

    private static Task<IResult> ClearWalls(HttpContext http)
    {
        if (!http.Request.RouteValues.TryGetValue("workspaceId", out var value))
        {
            http.RequestServices.GetRequiredService<IWallService>().Clear();
            return Task.FromResult(Results.NoContent());
        }
        return http.RequestServices.GetRequiredService<WallWorkspaceStore>()
            .UseAsync(Guid.Parse(value!.ToString()!), workspace =>
            {
                workspace.Walls.Clear();
                workspace.PolygonWalls.Clear();
                return Task.FromResult(Results.NoContent());
            }, http.RequestAborted);
    }

    private static Task<IResult> UseWalls(HttpContext http, Func<IWallService, IResult> action)
    {
        if (!http.Request.RouteValues.TryGetValue("workspaceId", out var value))
            return Task.FromResult(action(http.RequestServices.GetRequiredService<IWallService>()));
        return http.RequestServices.GetRequiredService<WallWorkspaceStore>()
            .UseAsync(Guid.Parse(value!.ToString()!), workspace => Task.FromResult(action(workspace.Walls)), http.RequestAborted);
    }
}
