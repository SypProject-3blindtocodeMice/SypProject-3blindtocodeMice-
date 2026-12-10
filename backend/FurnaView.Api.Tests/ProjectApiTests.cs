using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using FurnaView.Api.DTOs.Projects;
using FurnaView.Api.DTOs.Walls;
using FurnaView.Api.Models;
using FurnaView.Api.Persistence;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace FurnaView.Api.Tests;

public sealed class ProjectApiTests : IDisposable
{
    private readonly DirectoryInfo _directory = Directory.CreateTempSubdirectory("furnaview-project-api-");

    [Fact]
    public async Task RestartRestoresSavedWallIdsAndSharedAnchorsButNotUnsavedEdits()
    {
        Guid oldWorkspace;
        ProjectSummary saved;
        WallResponse first;
        WallResponse second;
        await using (var app = Factory())
        {
            using var client = app.CreateClient();
            await Migrate(app);
            oldWorkspace = await NewWorkspace(client);
            first = await CreateWall(client, oldWorkspace, Wall("First", 0, 0, 4, 0));
            second = await CreateWall(client, oldWorkspace, Wall("Second", 4, 0, 4, 3));
            saved = await SaveNew(client, oldWorkspace, " Ground floor ");
            Assert.Equal("Ground floor", saved.Name);
            Assert.Equal(1L, saved.Revision);
            Assert.Equal(first.EndAnchorId, second.StartAnchorId);
            using var clear = await client.DeleteAsync($"{Workspace(oldWorkspace)}/walls");
            Assert.Equal(HttpStatusCode.NoContent, clear.StatusCode);
            Assert.Empty(await Walls(client, oldWorkspace));
        }

        await using var restarted = Factory();
        using var after = restarted.CreateClient();
        using var missing = await after.GetAsync($"{Workspace(oldWorkspace)}/walls");
        Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);
        Assert.Equal("workspace_unavailable", (await Json<JsonElement>(missing)).GetProperty("code").GetString());
        Assert.Equal(saved, Assert.Single(await Projects(after)));

        var workspace = await NewWorkspace(after);
        var reopened = await Open(after, workspace, saved.Id);
        Assert.Equal(saved, reopened.Project);
        Assert.Equal(new[] { first, second }.OrderBy(row => row.Id), reopened.Walls);

        using var moved = await after.PutAsJsonAsync($"{Workspace(workspace)}/walls/{first.Id}",
            Wall("First", 0, 0, 5, 0));
        Assert.Equal(HttpStatusCode.OK, moved.StatusCode);
        var joined = (await Walls(after, workspace)).Single(wall => wall.Id == second.Id);
        Assert.Equal(first.EndAnchorId, joined.StartAnchorId);
        Assert.Equal(new FloorPoint(5, 0), joined.Start);
    }

    [Fact]
    public async Task WorkspaceGeometryRestorePreservesIdsConnectionsAndSavedRevision()
    {
        await using var app = Factory();
        using var client = app.CreateClient();
        await Migrate(app);
        var workspace = await NewWorkspace(client);
        var path = Workspace(workspace);
        var first = await CreateWall(client, workspace, Wall("Host", 0, 0, 5, 0));
        var connected = await CreateWall(client, workspace, Wall("Connected", 5, 0, 5, 3));
        var separate = (await CreateWall(client, workspace, Wall("Separate", 5, 0, 8, 0))) with { StartAnchorId = Guid.NewGuid() };
        var door = await CreateOpening(client, workspace, new("door", first.Id, 1, 0.9, 2, 0));
        var window = await CreateOpening(client, workspace, new("window", first.Id, 3, 1, 1, 1));
        var polygon = new PolygonWall(Guid.NewGuid(), "Polygon", 2.7, [new(0, 0), new(1, 0), new(0, 1)]);
        var snapshot = new GeometryResult([first, connected, separate], [polygon], [door, window]);
        var saved = await SaveNew(client, workspace, "Original");

        using var cleared = await client.PutAsJsonAsync($"{path}/geometry", new GeometryResult([], [], []));
        Assert.Equal(HttpStatusCode.OK, cleared.StatusCode);
        Assert.Empty(await Walls(client, workspace));
        Assert.Empty(await Openings(client, workspace));
        var otherWorkspace = await NewWorkspace(client);
        var stillSaved = await Open(client, otherWorkspace, saved.Id);
        Assert.Equal(saved, stillSaved.Project);
        Assert.Equal(3, stillSaved.Walls.Count);
        Assert.Empty(stillSaved.PolygonWalls);

        using var restored = await client.PutAsJsonAsync($"{path}/geometry", snapshot);
        Assert.Equal(HttpStatusCode.OK, restored.StatusCode);
        var geometry = await Json<GeometryResult>(restored);
        Assert.Equal(snapshot.Walls.OrderBy(wall => wall.Id), geometry.Walls);
        Assert.Equal(polygon.Outline, Assert.Single(geometry.PolygonWalls).Outline);
        Assert.Equal(polygon.Id, Assert.Single(geometry.PolygonWalls).Id);
        Assert.Equal(snapshot.Openings.OrderBy(item => item.Id), geometry.Openings);
        using var repeat = await client.PutAsJsonAsync($"{path}/geometry", snapshot);
        Assert.Equal(HttpStatusCode.OK, repeat.StatusCode);

        using var moved = await client.PutAsJsonAsync($"{path}/walls/{first.Id}?includeWorkspaceWalls=true", Wall("Host", 0, 0, 6, 0));
        Assert.Equal(HttpStatusCode.OK, moved.StatusCode);
        var walls = await Json<WallResponse[]>(moved);
        Assert.Equal(new FloorPoint(6, 0), walls.Single(wall => wall.Id == connected.Id).Start);
        Assert.Equal(separate, walls.Single(wall => wall.Id == separate.Id));
        using var updated = await Update(client, workspace, saved, "Updated");
        Assert.Equal(HttpStatusCode.OK, updated.StatusCode);
        Assert.Equal(2, (await Json<ProjectSummary>(updated)).Revision);
    }

    [Fact]
    public async Task InvalidWorkspaceGeometryIsRejectedWithoutReplacingAnyObjects()
    {
        await using var app = Factory();
        using var client = app.CreateClient();
        var workspace = await NewWorkspace(client);
        var path = Workspace(workspace);
        var host = await CreateWall(client, workspace, Wall("Host", 0, 0, 5, 0));
        var neighbor = await CreateWall(client, workspace, Wall("Neighbor", 5, 0, 5, 3));
        var door = await CreateOpening(client, workspace, new("door", host.Id, 1, 0.9, 2, 0));
        using var created = await client.PostAsJsonAsync($"{path}/polygon-walls", new PolygonWallEdit("Polygon", 2.7, [new(0, 0), new(1, 0), new(0, 1)]));
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var polygon = await Json<PolygonWall>(created);
        var replacement = host with { Name = "Should not be applied" };
        var candidate = new GeometryResult([replacement, neighbor], [polygon], [door]);
        object[] invalid =
        [
            new { walls = Array.Empty<WallResponse>() },
            candidate with { Walls = [replacement, neighbor with { Start = new FloorPoint(6, 0) }] },
            candidate with { PolygonWalls = [polygon with { Id = host.Id }] },
            candidate with { PolygonWalls = [polygon with { Outline = [new(0, 0), new(0, 0), new(1, 1)] }] },
            candidate with { Openings = [door with { Width = -0.5 }] },
            candidate with { Openings = [door with { HostWallId = polygon.Id }] },
            candidate with { Openings = [door, door with { Id = Guid.NewGuid(), Offset = 1.1 }] },
            candidate with { Openings = [door, door with { Offset = 3 }] }
        ];
        foreach (var edit in invalid)
        {
            using var refused = await client.PutAsJsonAsync($"{path}/geometry", edit);
            Assert.Equal(HttpStatusCode.BadRequest, refused.StatusCode);
            Assert.Equal(new[] { host, neighbor }.OrderBy(wall => wall.Id), await Walls(client, workspace));
            Assert.Equal(door, Assert.Single(await Openings(client, workspace)));
            Assert.Equal(polygon.Id, Assert.Single((await client.GetFromJsonAsync<PolygonWall[]>($"{path}/polygon-walls"))!).Id);
        }
    }

    [Fact]
    public async Task SaveNewAndUpdateKeepProjectsAndWorkspaceEditsIsolated()
    {
        await using var app = Factory();
        using var client = app.CreateClient();
        await Migrate(app);
        var left = await NewWorkspace(client);
        var right = await NewWorkspace(client);
        var wall = await CreateWall(client, left, Wall("First", 0, 0, 4, 0));
        Assert.Empty(await Walls(client, right));
        Assert.Empty((await client.GetFromJsonAsync<WallResponse[]>("/api/walls"))!);
        Assert.Empty(await Projects(client)); // Editing has not written to SQLite.

        var original = await SaveNew(client, left, "Original");
        var copy = await SaveNew(client, left, "Separate copy");
        Assert.NotEqual(original.Id, copy.Id);
        Assert.Equal(wall, Assert.Single((await Open(client, right, original.Id)).Walls));
        using var moved = await client.PutAsJsonAsync($"{Workspace(left)}/walls/{wall.Id}", Wall("Moved", 0, 0, 6, 0));
        Assert.Equal(HttpStatusCode.OK, moved.StatusCode);
        using var saved = await Update(client, left, copy, "Updated copy");
        Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
        Assert.Equal(new ProjectSummary(copy.Id, "Updated copy", 2), await Json<ProjectSummary>(saved));
        Assert.Equal(2, (await Projects(client)).Length);
        Assert.Equal(wall, Assert.Single(await Walls(client, right)));
        Assert.Equal(original, (await Open(client, right, original.Id)).Project);
        Assert.Equal(wall, Assert.Single(await Walls(client, right)));
        var reopenedCopy = await Open(client, right, copy.Id);
        Assert.Equal(6d, Assert.Single(reopenedCopy.Walls).Length);

        using var clear = await client.DeleteAsync($"{Workspace(left)}/walls");
        Assert.Equal(HttpStatusCode.NoContent, clear.StatusCode);
        using var saveEmpty = await Update(client, left, reopenedCopy.Project, "Empty copy");
        Assert.Equal(HttpStatusCode.OK, saveEmpty.StatusCode);
        Assert.Empty((await Open(client, right, copy.Id)).Walls);
        Assert.Equal(wall, Assert.Single((await Open(client, right, original.Id)).Walls));
    }

    [Fact]
    public async Task StaleAndInvalidSavesAndFailedOpenDoNotReplaceWorkingEditsOrSavedVersion()
    {
        await using var app = Factory();
        using var client = app.CreateClient();
        await Migrate(app);
        var first = await NewWorkspace(client);
        var second = await NewWorkspace(client);
        var initial = await SaveNew(client, first, "Example");
        await Open(client, second, initial.Id);
        var firstWall = await CreateWall(client, first, Wall("Kept", 0, 0, 4, 0));
        var secondWall = await CreateWall(client, second, Wall("Draft", 1, 0, 5, 0));
        using var badOpen = await client.PostAsync($"{Workspace(second)}/projects/{Guid.NewGuid()}/open", null);
        Assert.Equal(HttpStatusCode.NotFound, badOpen.StatusCode);
        using var invalid = await Update(client, second, initial, " ");
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        Assert.Equal(initial, Assert.Single(await Projects(client)));
        Assert.Equal(secondWall, Assert.Single(await Walls(client, second)));

        using var ok = await Update(client, first, initial, "Kept");
        Assert.Equal(HttpStatusCode.OK, ok.StatusCode);
        using var stale = await Update(client, second, initial, "Stale");
        Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);
        Assert.Equal(secondWall, Assert.Single(await Walls(client, second)));
        var persisted = await Open(client, first, initial.Id);
        Assert.Equal(new ProjectSummary(initial.Id, "Kept", 2), persisted.Project);
        Assert.Equal(firstWall, Assert.Single(persisted.Walls));
        var salvaged = await SaveNew(client, second, "Saved separately");
        Assert.Equal(secondWall, Assert.Single((await Open(client, first, salvaged.Id)).Walls));
    }

    [Fact]
    public async Task WriteFailureRollsBackSnapshotReplacement()
    {
        await using var app = Factory();
        using var client = app.CreateClient();
        await Migrate(app);
        var workspace = await NewWorkspace(client);
        var wall = await CreateWall(client, workspace, Wall("Kept", 0, 0, 4, 0));
        var saved = await SaveNew(client, workspace, "Original");
        var added = await CreateWall(client, workspace, Wall("Rejected", 4, 0, 4, 3));

        // Force a failure after the replacement has deleted the old stored walls and anchors.
        await using (var scope = app.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ProjectDbContext>();
            await db.Database.ExecuteSqlRawAsync("""
                CREATE TRIGGER RejectWall BEFORE INSERT ON Walls WHEN NEW.Name = 'Rejected'
                BEGIN SELECT RAISE(ABORT, 'test write failure'); END;
                """);
        }

        using var failed = await Update(client, workspace, saved, "Not committed");
        Assert.Equal(HttpStatusCode.InternalServerError, failed.StatusCode);
        Assert.Contains(added, await Walls(client, workspace));
        var otherWorkspace = await NewWorkspace(client);
        var reopened = await Open(client, otherWorkspace, saved.Id);
        Assert.Equal(saved, reopened.Project);
        Assert.Equal(wall, Assert.Single(reopened.Walls));
    }

    [Fact]
    public async Task DoorAndWindowPersistWhileOpeningEditsAndDeletionsStayInTheWorkspaceUntilSaved()
    {
        await using var app = Factory();
        using var client = app.CreateClient();
        await Migrate(app);
        var editor = await NewWorkspace(client);
        var reader = await NewWorkspace(client);
        var host = await CreateWall(client, editor, Wall("Facade", 0, 0, 6, 0) with { Height = 3 });
        var doorEdit = new OpeningEdit("door", host.Id, 0.5, 0.9, 2, 0);
        var windowEdit = new OpeningEdit("window", host.Id, 3, 1.2, 1, 0.9);
        var door = await CreateOpening(client, editor, doorEdit);
        var window = await CreateOpening(client, editor, windowEdit);
        Assert.Empty(await Openings(client, reader));
        var project = await SaveNew(client, editor, "Openings");

        using var edit = await client.PutAsJsonAsync($"{Workspace(editor)}/openings/{window.Id}",
            windowEdit with { Offset = 4, SillHeight = 1.1 });
        Assert.Equal(HttpStatusCode.OK, edit.StatusCode);
        var movedWindow = await Json<OpeningSnapshot>(edit);
        Assert.Equal(window with { Offset = 4, SillHeight = 1.1 }, movedWindow);
        using var delete = await client.DeleteAsync($"{Workspace(editor)}/openings/{door.Id}");
        Assert.Equal(HttpStatusCode.NoContent, delete.StatusCode);
        Assert.Equal(new[] { door, window }.OrderBy(item => item.Id), (await Open(client, reader, project.Id)).Openings);

        using var save = await Update(client, editor, project, project.Name);
        Assert.Equal(HttpStatusCode.OK, save.StatusCode);
        Assert.Equal(movedWindow, Assert.Single((await Open(client, reader, project.Id)).Openings));
        using var deleteHost = await client.DeleteAsync($"{Workspace(editor)}/walls/{host.Id}");
        Assert.Equal(HttpStatusCode.NoContent, deleteHost.StatusCode);
        Assert.Empty(await Openings(client, editor));
        Assert.Equal(movedWindow, Assert.Single(await Openings(client, reader)));
        using var clear = await client.DeleteAsync($"{Workspace(reader)}/walls");
        Assert.Equal(HttpStatusCode.NoContent, clear.StatusCode);
        Assert.Empty(await Openings(client, reader));
    }

    [Fact]
    public async Task InvalidOpeningsAndHostChangesAreRejectedWithoutMutatingSharedAnchors()
    {
        await using var app = Factory();
        using var client = app.CreateClient();
        var workspace = await NewWorkspace(client);
        var neighbor = await CreateWall(client, workspace, Wall("Neighbor", 0, 0, 4, 0));
        var host = await CreateWall(client, workspace, Wall("Host", 4, 0, 8, 0));
        var target = await CreateWall(client, workspace, Wall("Short connection", 5.2, 0, 5.2, 3));
        var tilted = await CreateWall(client, workspace, Wall("Tilted", 0, 5, 4, 5) with { TiltDegrees = 10 });
        Assert.Equal(neighbor.EndAnchorId, host.StartAnchorId);
        using var polygonResult = await client.PostAsJsonAsync($"{Workspace(workspace)}/polygon-walls",
            new PolygonWallEdit("Polygon", 2.5, [new(0, 0), new(1, 0), new(0, 1)]));
        var polygon = await Json<PolygonWall>(polygonResult);
        var edit = new OpeningEdit("window", host.Id, 2.8, 1.2, 1, 1.5);
        var opening = await CreateOpening(client, workspace, edit);
        var route = $"{Workspace(workspace)}/openings";
        foreach (var invalid in new[]
        {
            edit, edit with { HostWallId = tilted.Id }, edit with { HostWallId = polygon.Id },
            edit with { HostWallId = Guid.NewGuid() }, edit with { Width = 1.3 },
            edit with { Offset = null }, edit with { Kind = "door" }, edit with { SillHeight = 1.6 },
        })
        {
            using var rejected = await client.PostAsJsonAsync(route, invalid);
            Assert.Equal(HttpStatusCode.BadRequest, rejected.StatusCode);
        }
        using var moveOut = await client.PutAsJsonAsync($"{route}/{opening.Id}", edit with { Offset = 4 });
        Assert.Equal(HttpStatusCode.BadRequest, moveOut.StatusCode);
        Assert.Equal(opening, Assert.Single(await Openings(client, workspace)));
        using var shorten = await client.PutAsJsonAsync($"{Workspace(workspace)}/walls/{neighbor.Id}",
            Wall("Neighbor", 0, 0, 5.2, 0));
        Assert.Equal(HttpStatusCode.BadRequest, shorten.StatusCode);
        Assert.Contains("Host", (await Json<JsonElement>(shorten)).GetProperty("detail").GetString());
        using var connect = await client.PostAsJsonAsync($"{Workspace(workspace)}/walls/{host.Id}/connections",
            new ConnectWallRequest("start", target.Id, "start"));
        Assert.Equal(HttpStatusCode.BadRequest, connect.StatusCode);
        using var tip = await client.PutAsJsonAsync($"{Workspace(workspace)}/walls/{host.Id}",
            Wall("Host", 4, 0, 8, 0) with { TiltDegrees = 1 });
        Assert.Equal(HttpStatusCode.BadRequest, tip.StatusCode);
        Assert.Equal(new[] { neighbor, host, target, tilted }.OrderBy(item => item.Id), await Walls(client, workspace));

        using var translate = await client.PutAsJsonAsync($"{Workspace(workspace)}/walls/{host.Id}",
            Wall("Host", 4.5, 1, 8.5, 1));
        Assert.Equal(HttpStatusCode.OK, translate.StatusCode);
        Assert.Equal(opening, Assert.Single(await Openings(client, workspace)));
        var connected = (await Walls(client, workspace)).Single(wall => wall.Id == neighbor.Id);
        Assert.Equal(new FloorPoint(4.5, 1), connected.End);
    }

    [Fact]
    public async Task IdleWorkspaceExpiresWithoutFallingBackToSharedWalls()
    {
        var clock = new TestClock();
        await using var app = Factory(clock);
        using var client = app.CreateClient();
        var workspace = await NewWorkspace(client);
        await CreateWall(client, workspace, Wall("Workspace only", 0, 0, 4, 0));
        using var legacy = await client.PostAsJsonAsync("/api/walls", Wall("Legacy only", 0, 0, 4, 0));
        Assert.Equal(HttpStatusCode.Created, legacy.StatusCode);

        clock.Now += TimeSpan.FromHours(2);
        using var expired = await client.DeleteAsync($"{Workspace(workspace)}/walls");
        Assert.Equal(HttpStatusCode.NotFound, expired.StatusCode);
        Assert.Equal("workspace_unavailable", (await Json<JsonElement>(expired)).GetProperty("code").GetString());
        Assert.Equal("Legacy only", Assert.Single((await client.GetFromJsonAsync<WallResponse[]>("/api/walls"))!).Name);
        Assert.Empty(await Walls(client, await NewWorkspace(client)));
    }

    private WebApplicationFactory<Program> Factory(TimeProvider? time = null) =>
        new ProjectFactory($"Data Source={Path.Combine(_directory.FullName, "projects.db")};Foreign Keys=True;Pooling=False", time);

    private sealed class ProjectFactory(string connectionString, TimeProvider? time) : WebApplicationFactory<Program>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.ConfigureAppConfiguration((_, config) => config.AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["ConnectionStrings:ProjectDatabase"] = connectionString
            }));
            if (time is not null) builder.ConfigureServices(services => services.AddSingleton(time));
        }
    }

    private sealed class TestClock : TimeProvider
    {
        public DateTimeOffset Now { get; set; } = DateTimeOffset.UtcNow;
        public override DateTimeOffset GetUtcNow() => Now;
    }

    private static async Task Migrate(WebApplicationFactory<Program> app)
    {
        await using var scope = app.Services.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<ProjectDbContext>().Database.MigrateAsync();
    }

    private static string Workspace(Guid id) => $"/api/workspaces/{id}";
    private sealed record GeometryResult(WallResponse[] Walls, PolygonWall[] PolygonWalls, OpeningSnapshot[] Openings);
    private static CreateWallRequest Wall(string name, double x1, double z1, double x2, double z2) =>
        new(name, new(x1, z1), new(x2, z2), 2.5, 0.15);

    private static async Task<Guid> NewWorkspace(HttpClient client)
    {
        using var response = await client.PostAsync("/api/workspaces", null);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return (await Json<CreateWorkspaceResponse>(response)).WorkspaceId;
    }

    private static async Task<WallResponse> CreateWall(HttpClient client, Guid workspace, CreateWallRequest wall)
    {
        using var response = await client.PostAsJsonAsync($"{Workspace(workspace)}/walls", wall);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var created = await Json<WallResponse>(response);
        Assert.Equal($"{Workspace(workspace)}/walls/{created.Id}", response.Headers.Location?.OriginalString);
        return created;
    }

    private static async Task<OpeningSnapshot> CreateOpening(HttpClient client, Guid workspace, OpeningEdit opening)
    {
        using var response = await client.PostAsJsonAsync($"{Workspace(workspace)}/openings", opening);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return await Json<OpeningSnapshot>(response);
    }

    private static async Task<OpeningSnapshot[]> Openings(HttpClient client, Guid workspace) =>
        (await client.GetFromJsonAsync<OpeningSnapshot[]>($"{Workspace(workspace)}/openings"))!;

    private static async Task<ProjectSummary> SaveNew(HttpClient client, Guid workspace, string name)
    {
        using var response = await client.PostAsJsonAsync($"{Workspace(workspace)}/projects", new SaveNewProjectRequest(name));
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return await Json<ProjectSummary>(response);
    }

    private static Task<HttpResponseMessage> Update(HttpClient client, Guid workspace, ProjectSummary project, string name) =>
        client.PutAsJsonAsync($"{Workspace(workspace)}/projects/{project.Id}", new SaveProjectRequest(name, project.Revision));

    private static async Task<OpenProjectResponse> Open(HttpClient client, Guid workspace, Guid project)
    {
        using var response = await client.PostAsync($"{Workspace(workspace)}/projects/{project}/open", null);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return await Json<OpenProjectResponse>(response);
    }

    private static async Task<ProjectSummary[]> Projects(HttpClient client) =>
        (await client.GetFromJsonAsync<ProjectSummary[]>("/api/projects"))!;

    private static async Task<WallResponse[]> Walls(HttpClient client, Guid workspace) =>
        (await client.GetFromJsonAsync<WallResponse[]>($"{Workspace(workspace)}/walls"))!;

    private static async Task<T> Json<T>(HttpResponseMessage response) =>
        (await response.Content.ReadFromJsonAsync<T>())!;

    public void Dispose() => _directory.Delete(recursive: true);
}
