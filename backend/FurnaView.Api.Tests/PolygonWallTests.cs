using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using FurnaView.Api.DTOs.Projects;
using FurnaView.Api.DTOs.Walls;
using FurnaView.Api.Models;
using FurnaView.Api.Persistence;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace FurnaView.Api.Tests;

public sealed class PolygonWallTests : IDisposable
{
    private readonly DirectoryInfo _directory = Directory.CreateTempSubdirectory("furnaview-polygon-");

    [Fact]
    public async Task MixedProjectSurvivesRestartAndBothWallTypesCanStillBeEdited()
    {
        ProjectSummary saved;
        WallResponse first;
        WallResponse second;
        PolygonWall tapered;
        await using (var app = Factory())
        {
            using var client = app.CreateClient();
            await Migrate(app);
            var tab = await Workspace(client);
            first = await CreateStraight(client, tab, FirstWall(4));
            second = await CreateStraight(client, tab, new("Neighbor", new(4, 0), new(4, 3), 2.5, 0.15));
            Assert.Equal(first.EndAnchorId, second.StartAnchorId);
            var created = await CreatePolygon(client, tab, Tapered(0.2));
            tapered = await EditPolygon(client, tab, created.Id, Tapered(0.35));
            Assert.Equal(created.Id, tapered.Id);
            saved = await SaveNew(client, tab, "Mixed");

            var unsaved = await EditPolygon(client, tab, tapered.Id, Tapered(0.55));
            Assert.NotEqual(tapered.Outline[2], unsaved.Outline[2]);
        }

        await using var restarted = Factory();
        using var after = restarted.CreateClient();
        var reopenedTab = await Workspace(after);
        var opened = await Open(after, reopenedTab, saved.Id);
        Assert.Equal(saved, opened.Project);
        Assert.Equal(new[] { first, second }.OrderBy(wall => wall.Id), opened.Walls);
        AssertSamePolygon(tapered, Assert.Single(opened.PolygonWalls));

        var edited = await EditPolygon(after, reopenedTab, tapered.Id, Tapered(0.5));
        Assert.Equal(tapered.Id, edited.Id);
        using var move = await after.PutAsJsonAsync($"{reopenedTab}/walls/{first.Id}", FirstWall(5));
        Assert.Equal(HttpStatusCode.OK, move.StatusCode);
        AssertSamePolygon(edited, Assert.Single(await Polygons(after, reopenedTab)));

        using var updated = await Save(after, reopenedTab, saved);
        Assert.Equal(HttpStatusCode.OK, updated.StatusCode);
        Assert.Equal(new ProjectSummary(saved.Id, "Mixed", 2), await Json<ProjectSummary>(updated));
        var reopenedAgain = await Open(after, await Workspace(after), saved.Id);
        AssertSamePolygon(edited, Assert.Single(reopenedAgain.PolygonWalls));
        var neighbor = reopenedAgain.Walls.Single(wall => wall.Id == second.Id);
        Assert.Equal(first.EndAnchorId, neighbor.StartAnchorId);
        Assert.Equal(new FloorPoint(5, 0), neighbor.Start);
    }

    [Fact]
    public async Task ConcaveOutlineKeepsOrderAndInvalidEditKeepsLastShape()
    {
        await using var app = Factory();
        using var client = app.CreateClient();
        var tab = await Workspace(client);
        var outline = new PolygonCornerInput?[] { new(0, 0), new(4, 0), new(4, 3), new(2, 1), new(0, 3) };
        Array.Reverse(outline);
        var shape = await CreatePolygon(client, tab, new("Concave", 2.5, outline));
        Assert.Equal(outline.Select(point => new PolygonCorner(point!.X!.Value, point.Z!.Value)), shape.Outline);

        using var invalid = await client.PutAsJsonAsync($"{tab}/polygon-walls/{shape.Id}",
            new PolygonWallEdit("Concave", 2.5, [new(0, 0), new(4, 3), new(4, 0), new(0, 3)]));
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        Assert.Contains("cannot cross", (await Json<JsonElement>(invalid)).GetProperty("detail").GetString());
        AssertSamePolygon(shape, Assert.Single(await Polygons(client, tab)));
    }

    [Theory]
    [InlineData("[{\"x\":0,\"z\":0},{\"x\":4,\"z\":0}]", "2.5")] // too few
    [InlineData("[{\"x\":0,\"z\":0},{\"x\":4,\"z\":0},{\"x\":0,\"z\":3},{\"x\":0,\"z\":0}]", "2.5")] // repeated
    [InlineData("[{\"x\":0,\"z\":0},{\"x\":4,\"z\":0},{\"x\":0,\"z\":3},{\"x\":0.000000000001,\"z\":0}]", "2.5")] // coincident
    [InlineData("[{\"x\":0,\"z\":0},{\"x\":4,\"z\":0},{\"x\":2,\"z\":0}]", "2.5")] // no area
    [InlineData("[{\"x\":0,\"z\":0},{\"x\":4,\"z\":0},{\"x\":2,\"z\":0},{\"x\":0,\"z\":3}]", "2.5")] // overlapping edges
    [InlineData("[{\"x\":0,\"z\":0},{\"x\":4,\"z\":0},{\"x\":4,\"z\":3},{\"x\":2,\"z\":0},{\"x\":0,\"z\":3}]", "2.5")] // non-adjacent touch
    [InlineData("[{\"z\":2},{\"x\":4,\"z\":0},{\"x\":0,\"z\":3}]", "2.5")] // missing X
    [InlineData("[{\"x\":1e999,\"z\":0},{\"x\":4,\"z\":0},{\"x\":0,\"z\":3}]", "2.5")] // non-finite X
    [InlineData("[{\"x\":0,\"z\":0},{\"x\":4,\"z\":0},{\"x\":0,\"z\":3}]", "0")]
    [InlineData("[{\"x\":0,\"z\":0},{\"x\":4,\"z\":0},{\"x\":0,\"z\":3}]", "-1")]
    [InlineData("[{\"x\":0,\"z\":0},{\"x\":4,\"z\":0},{\"x\":0,\"z\":3}]", "null")]
    public async Task InvalidCreateLeavesWorkspaceEmpty(string outline, string height)
    {
        await using var app = Factory();
        using var client = app.CreateClient();
        var tab = await Workspace(client);
        using var body = new StringContent($$"""{"name":"Rejected","height":{{height}},"outline":{{outline}}}""", Encoding.UTF8, "application/json");
        using var response = await client.PostAsync($"{tab}/polygon-walls", body);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Empty(await Polygons(client, tab));
    }

    [Fact]
    public async Task StaleSaveAndClearKeepOtherProjectsAndTabsIsolated()
    {
        await using var app = Factory();
        using var client = app.CreateClient();
        await Migrate(app);
        var left = await Workspace(client);
        var right = await Workspace(client);
        var original = await CreatePolygon(client, left, Tapered(0.2));
        Assert.Empty(await Polygons(client, right));
        var firstProject = await SaveNew(client, left, "Original");
        var copy = await SaveNew(client, left, "Copy");
        AssertSamePolygon(original, Assert.Single((await Open(client, right, copy.Id)).PolygonWalls));
        var updated = await EditPolygon(client, left, original.Id, Tapered(0.4));
        using var saved = await Save(client, left, copy);
        Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
        var next = await Json<ProjectSummary>(saved);
        using var stale = await Save(client, right, copy);
        Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);
        AssertSamePolygon(original, Assert.Single(await Polygons(client, right)));

        await CreateStraight(client, left, FirstWall(4));
        using var clear = await client.DeleteAsync($"{left}/walls");
        Assert.Equal(HttpStatusCode.NoContent, clear.StatusCode);
        Assert.Empty(await Polygons(client, left));
        Assert.Empty((await client.GetFromJsonAsync<WallResponse[]>($"{left}/walls"))!);
        var third = await Workspace(client);
        AssertSamePolygon(updated, Assert.Single((await Open(client, third, copy.Id)).PolygonWalls));
        AssertSamePolygon(original, Assert.Single((await Open(client, third, firstProject.Id)).PolygonWalls));

        using var emptied = await Save(client, left, next);
        Assert.Equal(HttpStatusCode.OK, emptied.StatusCode);
        Assert.Empty((await Open(client, third, copy.Id)).PolygonWalls);
        AssertSamePolygon(original, Assert.Single((await Open(client, third, firstProject.Id)).PolygonWalls));
    }

    [Fact]
    public async Task PolygonWriteFailureRollsBackMixedProjectReplacement()
    {
        await using var app = Factory();
        using var client = app.CreateClient();
        await Migrate(app);
        var tab = await Workspace(client);
        var straight = await CreateStraight(client, tab, FirstWall(4));
        var polygon = await CreatePolygon(client, tab, Tapered(0.2));
        var saved = await SaveNew(client, tab, "Mixed");
        using var edited = await client.PutAsJsonAsync($"{tab}/walls/{straight.Id}", FirstWall(5));
        Assert.Equal(HttpStatusCode.OK, edited.StatusCode);
        var rejected = await EditPolygon(client, tab, polygon.Id, Tapered(0.4));
        await using (var scope = app.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ProjectDbContext>();
            await db.Database.ExecuteSqlRawAsync("""
                CREATE TRIGGER RejectPolygonCorner BEFORE INSERT ON PolygonCorners WHEN NEW."Index" = 2 AND NEW.Z > 4.3
                BEGIN SELECT RAISE(ABORT, 'test polygon write failure'); END;
                """);
        }
        using var failed = await Save(client, tab, saved);
        Assert.Equal(HttpStatusCode.InternalServerError, failed.StatusCode);
        AssertSamePolygon(rejected, Assert.Single(await Polygons(client, tab)));
        var reopened = await Open(client, await Workspace(client), saved.Id);
        Assert.Equal(saved, reopened.Project);
        Assert.Equal(straight, Assert.Single(reopened.Walls));
        AssertSamePolygon(polygon, Assert.Single(reopened.PolygonWalls));
    }

    [Fact]
    public async Task AdditiveMigrationPreservesAStraightWallProject()
    {
        await using var app = Factory();
        using var client = app.CreateClient();
        var project = Guid.NewGuid();
        var start = Guid.NewGuid();
        var end = Guid.NewGuid();
        var wall = Guid.NewGuid();
        await using (var scope = app.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ProjectDbContext>();
            await db.GetService<IMigrator>().MigrateAsync("20261209095426_InitialProjectStorage");
            db.Projects.Add(new ProjectRecord { Id = project, Name = "Before polygon", Revision = 3 });
            db.Anchors.AddRange(new ProjectAnchorRecord { ProjectId = project, Id = start, X = 0, Z = 0 },
                new ProjectAnchorRecord { ProjectId = project, Id = end, X = 4, Z = 0 });
            db.Walls.Add(new ProjectWallRecord { ProjectId = project, Id = wall, Name = "First", StartAnchorId = start,
                EndAnchorId = end, Height = 2.5, Thickness = 0.15, TiltDegrees = 0 });
            await db.SaveChangesAsync();
            await db.Database.MigrateAsync();
        }
        var opened = await Open(client, await Workspace(client), project);
        Assert.Equal(new ProjectSummary(project, "Before polygon", 3), opened.Project);
        Assert.Empty(opened.PolygonWalls);
        var restored = Assert.Single(opened.Walls);
        Assert.Equal((wall, start, end), (restored.Id, restored.StartAnchorId, restored.EndAnchorId));
    }

    private WebApplicationFactory<Program> Factory() =>
        new TestFactory($"Data Source={Path.Combine(_directory.FullName, "projects.db")};Foreign Keys=True;Pooling=False");

    private sealed class TestFactory(string connectionString) : WebApplicationFactory<Program>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder) =>
            builder.ConfigureAppConfiguration((_, config) => config.AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["ConnectionStrings:ProjectDatabase"] = connectionString
            }));
    }

    private static async Task Migrate(WebApplicationFactory<Program> app)
    {
        await using var scope = app.Services.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<ProjectDbContext>().Database.MigrateAsync();
    }

    private static async Task<string> Workspace(HttpClient client)
    {
        using var response = await client.PostAsync("/api/workspaces", null);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return $"/api/workspaces/{(await Json<CreateWorkspaceResponse>(response)).WorkspaceId}";
    }

    private static CreateWallRequest FirstWall(double length) => new("First", new(0, 0), new(length, 0), 2.5, 0.15);
    private static PolygonWallEdit Tapered(double width) => new("Tapered wall", 2.7,
        [new(1, 4), new(5, 4), new(5, 4 + width), new(1, 5)]);

    private static async Task<WallResponse> CreateStraight(HttpClient client, string tab, CreateWallRequest edit)
    {
        using var response = await client.PostAsJsonAsync($"{tab}/walls", edit);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return await Json<WallResponse>(response);
    }

    private static async Task<PolygonWall> CreatePolygon(HttpClient client, string tab, PolygonWallEdit edit)
    {
        using var response = await client.PostAsJsonAsync($"{tab}/polygon-walls", edit);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var wall = await Json<PolygonWall>(response);
        Assert.Equal($"{tab}/polygon-walls/{wall.Id}", response.Headers.Location?.OriginalString);
        return wall;
    }

    private static async Task<PolygonWall> EditPolygon(HttpClient client, string tab, Guid id, PolygonWallEdit edit)
    {
        using var response = await client.PutAsJsonAsync($"{tab}/polygon-walls/{id}", edit);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return await Json<PolygonWall>(response);
    }

    private static async Task<ProjectSummary> SaveNew(HttpClient client, string tab, string name)
    {
        using var response = await client.PostAsJsonAsync($"{tab}/projects", new SaveNewProjectRequest(name));
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return await Json<ProjectSummary>(response);
    }

    private static Task<HttpResponseMessage> Save(HttpClient client, string tab, ProjectSummary project) =>
        client.PutAsJsonAsync($"{tab}/projects/{project.Id}", new SaveProjectRequest(project.Name, project.Revision));

    private static async Task<OpenProjectResponse> Open(HttpClient client, string tab, Guid id)
    {
        using var response = await client.PostAsync($"{tab}/projects/{id}/open", null);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return await Json<OpenProjectResponse>(response);
    }

    private static async Task<PolygonWall[]> Polygons(HttpClient client, string tab) =>
        (await client.GetFromJsonAsync<PolygonWall[]>($"{tab}/polygon-walls"))!;

    private static void AssertSamePolygon(PolygonWall expected, PolygonWall actual)
    {
        Assert.Equal((expected.Id, expected.Name, expected.Height), (actual.Id, actual.Name, actual.Height));
        Assert.Equal(expected.Outline.ToArray(), actual.Outline.ToArray());
    }

    private static async Task<T> Json<T>(HttpResponseMessage response) => (await response.Content.ReadFromJsonAsync<T>())!;

    public void Dispose() => _directory.Delete(recursive: true);
}
