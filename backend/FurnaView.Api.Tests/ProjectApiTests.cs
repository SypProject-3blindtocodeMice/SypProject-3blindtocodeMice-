using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using FurnaView.Api.DTOs.Projects;
using FurnaView.Api.DTOs.Walls;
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
