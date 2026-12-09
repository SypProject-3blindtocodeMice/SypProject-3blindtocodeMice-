using FurnaView.Api.Persistence;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace FurnaView.Api.Tests;

public sealed class ProjectStorageSchemaTests
{
    [Fact]
    public async Task MigratedDatabasePersistsEditableWallsAndSharedAnchorIds()
    {
        await using var connection = await OpenDatabase();
        var projectId = Guid.NewGuid();
        var otherProjectId = Guid.NewGuid();
        var startId = Guid.NewGuid();
        var sharedId = Guid.NewGuid();
        var endId = Guid.NewGuid();
        var firstWall = Wall(projectId, startId, sharedId);
        var secondWall = Wall(projectId, sharedId, endId);
        secondWall.Name = "Side wall";
        secondWall.TiltDegrees = 12;

        await using (var db = ContextFor(connection))
        {
            await db.Database.MigrateAsync();
            Assert.Contains(await db.Database.GetAppliedMigrationsAsync(),
                migration => migration.EndsWith("_InitialProjectStorage", StringComparison.Ordinal));
            db.Projects.AddRange(
                new ProjectRecord { Id = projectId, Name = "Entry sketch" },
                new ProjectRecord { Id = otherProjectId, Name = "Separate sketch" });
            db.Anchors.AddRange(
                Anchor(projectId, startId, 0, 0),
                Anchor(projectId, sharedId, 4, 0),
                Anchor(projectId, endId, 4, 3),
                Anchor(otherProjectId, sharedId, 1, 2));
            db.Walls.AddRange(firstWall, secondWall);
            await db.SaveChangesAsync();
        }

        await using var reopened = ContextFor(connection);
        var project = await reopened.Projects.SingleAsync(row => row.Id == projectId);
        Assert.Equal("Entry sketch", project.Name);
        Assert.Equal(1L, project.Revision);

        var walls = await reopened.Walls.Where(row => row.ProjectId == projectId).ToDictionaryAsync(row => row.Id);
        Assert.Equal(2, walls.Count);
        Assert.Equal(startId, walls[firstWall.Id].StartAnchorId);
        Assert.Equal(sharedId, walls[firstWall.Id].EndAnchorId);
        Assert.Equal(sharedId, walls[secondWall.Id].StartAnchorId);
        Assert.Equal(endId, walls[secondWall.Id].EndAnchorId);
        Assert.Equal("Side wall", walls[secondWall.Id].Name);
        Assert.Equal(2.5, walls[secondWall.Id].Height);
        Assert.Equal(0.15, walls[secondWall.Id].Thickness);
        Assert.Equal(12, walls[secondWall.Id].TiltDegrees);

        var anchors = await reopened.Anchors.Where(row => row.ProjectId == projectId).ToDictionaryAsync(row => row.Id);
        Assert.Equal(3, anchors.Count);
        Assert.Equal((4d, 0d), (anchors[sharedId].X, anchors[sharedId].Z));
    }

    [Theory]
    [InlineData(true, true)]
    [InlineData(false, true)]
    [InlineData(true, false)]
    [InlineData(false, false)]
    public async Task MigrationRejectsEndpointsOutsideTheOwningProject(bool invalidStart, bool existsInAnotherProject)
    {
        await using var connection = await OpenDatabase();
        var projectId = Guid.NewGuid();
        var otherProjectId = Guid.NewGuid();
        var localId = Guid.NewGuid();
        var invalidId = Guid.NewGuid();

        await using (var db = ContextFor(connection))
        {
            await db.Database.MigrateAsync();
            db.Projects.AddRange(
                new ProjectRecord { Id = projectId, Name = "Owner" },
                new ProjectRecord { Id = otherProjectId, Name = "Other" });
            db.Anchors.Add(Anchor(projectId, localId, 0, 0));
            if (existsInAnotherProject)
                db.Anchors.Add(Anchor(otherProjectId, invalidId, 4, 0));
            await db.SaveChangesAsync();
        }

        await using (var db = ContextFor(connection))
        {
            db.Walls.Add(invalidStart ? Wall(projectId, invalidId, localId) : Wall(projectId, localId, invalidId));
            var failure = await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync());
            var sqliteFailure = Assert.IsType<SqliteException>(failure.InnerException);
            Assert.Equal(787, sqliteFailure.SqliteExtendedErrorCode); // SQLITE_CONSTRAINT_FOREIGNKEY
        }

        await using var reopened = ContextFor(connection);
        Assert.False(await reopened.Walls.AnyAsync());
    }

    private static async Task<SqliteConnection> OpenDatabase()
    {
        var connection = new SqliteConnection("Data Source=:memory:;Foreign Keys=True");
        await connection.OpenAsync();
        return connection;
    }

    private static ProjectDbContext ContextFor(SqliteConnection connection) =>
        new(new DbContextOptionsBuilder<ProjectDbContext>().UseSqlite(connection).Options);

    private static ProjectAnchorRecord Anchor(Guid projectId, Guid id, double x, double z) =>
        new() { ProjectId = projectId, Id = id, X = x, Z = z };

    private static ProjectWallRecord Wall(Guid projectId, Guid startId, Guid endId) =>
        new()
        {
            ProjectId = projectId,
            Id = Guid.NewGuid(),
            Name = "Wall",
            StartAnchorId = startId,
            EndAnchorId = endId,
            Height = 2.5,
            Thickness = 0.15,
            TiltDegrees = 0
        };
}
