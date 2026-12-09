using FurnaView.Api.DTOs.Projects;
using FurnaView.Api.Models;
using FurnaView.Api.Persistence;
using Microsoft.EntityFrameworkCore;

namespace FurnaView.Api.Services;

internal sealed class ProjectStorageService(ProjectDbContext db)
{
    // The logical validator needs a storey; Sprint 3 storage uses one implicit ground storey.
    private static readonly Guid GroundId = new("00000000-0000-0000-0000-000000000001");

    public async Task<IReadOnlyList<ProjectSummary>> ListAsync(CancellationToken ct) =>
        await db.Projects.AsNoTracking().OrderBy(row => row.Name).ThenBy(row => row.Id)
            .Select(row => new ProjectSummary(row.Id, row.Name, row.Revision)).ToArrayAsync(ct);

    public async Task<IResult> OpenAsync(WallWorkspace workspace, Guid id, CancellationToken ct)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var project = await db.Projects.AsNoTracking().SingleOrDefaultAsync(row => row.Id == id, ct);
        if (project is null) return ProjectNotFound();

        var anchors = await db.Anchors.AsNoTracking().Where(row => row.ProjectId == id).ToArrayAsync(ct);
        var walls = await db.Walls.AsNoTracking().Where(row => row.ProjectId == id).ToArrayAsync(ct);
        var issues = BuildingModelValidator.Validate(Snapshot(id, project.Name, anchors, walls));
        if (issues.Count > 0) return InvalidModel(issues);

        var byId = anchors.ToDictionary(row => row.Id, row => new Anchor(row.Id, row.X, row.Z));
        var restored = walls.Select(row => new Wall(row.Id, row.Name, byId[row.StartAnchorId], byId[row.EndAnchorId],
            row.Height, row.Thickness, row.TiltDegrees)).ToArray();
        await transaction.CommitAsync(ct);

        workspace.Project = Summary(project);
        return Results.Ok(new OpenProjectResponse(workspace.Project, workspace.Walls.ReplaceAll(restored)));
    }

    public async Task<IResult> SaveAsync(WallWorkspace workspace, string? name, Guid? id, long? expectedRevision, CancellationToken ct)
    {
        if (id is not null && expectedRevision is not > 0)
            return Results.Problem(statusCode: StatusCodes.Status400BadRequest, title: "Expected revision required",
                detail: "Provide the positive saved revision returned by Open or Save.");

        if (id is not null && (workspace.Project is not { } open || open.Id != id || open.Revision != expectedRevision))
            return RevisionConflict("This workspace is not editing that project and revision. Open the saved project before updating it.");

        var projectId = id ?? Guid.NewGuid();
        var wallResponses = workspace.Walls.GetAll();
        if (wallResponses.Any(wall => string.Equals(wall.Kind, "polygon", StringComparison.OrdinalIgnoreCase)))
            return Results.Problem(statusCode: StatusCodes.Status400BadRequest, title: "Unsupported wall kind",
                detail: "Polygon walls cannot be saved to projects yet (project storage schema does not support them).");

        var anchors = wallResponses.SelectMany(wall => new[]
            {
                new ProjectAnchorRecord { ProjectId = projectId, Id = wall.StartAnchorId!.Value, X = wall.Start!.X, Z = wall.Start.Z },
                new ProjectAnchorRecord { ProjectId = projectId, Id = wall.EndAnchorId!.Value, X = wall.End!.X, Z = wall.End.Z }
            }).DistinctBy(row => row.Id).ToArray();
        var walls = wallResponses.Select(wall => new ProjectWallRecord
        {
            ProjectId = projectId, Id = wall.Id, Name = wall.Name,
            StartAnchorId = wall.StartAnchorId!.Value, EndAnchorId = wall.EndAnchorId!.Value,
            Height = wall.Height, Thickness = wall.Thickness, TiltDegrees = wall.TiltDegrees
        }).ToArray();
        var projectName = name?.Trim() ?? "";
        var issues = BuildingModelValidator.Validate(Snapshot(projectId, projectName, anchors, walls));
        if (issues.Count > 0) return InvalidModel(issues);

        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        ProjectRecord project;
        if (id is null)
        {
            project = new ProjectRecord { Id = projectId, Name = projectName };
            db.Projects.Add(project);
        }
        else
        {
            var existing = await db.Projects.SingleOrDefaultAsync(row => row.Id == projectId, ct);
            if (existing is null) return ProjectNotFound();
            if (existing.Revision != expectedRevision)
                return RevisionConflict("A newer version is already saved. Reopen it or use Save New to keep your work separately.");
            project = existing;
            project.Name = projectName;
            project.Revision = checked(project.Revision + 1);

            // Replace the entire snapshot in one transaction, respecting the endpoint foreign keys.
            await db.Walls.Where(row => row.ProjectId == projectId).ExecuteDeleteAsync(ct);
            await db.Anchors.Where(row => row.ProjectId == projectId).ExecuteDeleteAsync(ct);
        }
        db.Anchors.AddRange(anchors);
        db.Walls.AddRange(walls);
        try
        {
            await db.SaveChangesAsync(ct);
            await transaction.CommitAsync(ct);
        }
        catch (DbUpdateConcurrencyException)
        {
            return RevisionConflict("A newer version is already saved. Reopen it or use Save New to keep your work separately.");
        }

        workspace.Project = Summary(project);
        return id is null ? Results.Json(workspace.Project, statusCode: StatusCodes.Status201Created) : Results.Ok(workspace.Project);
    }

    private static BuildingModelSnapshot Snapshot(Guid id, string name, ProjectAnchorRecord[] anchors, ProjectWallRecord[] walls) =>
        new()
        {
            Id = id, Name = name,
            Floors = [new FloorSnapshot { Id = GroundId, Name = "Ground", Elevation = 0 }],
            Anchors = anchors.Select(row => new AnchorSnapshot { Id = row.Id, FloorId = GroundId, X = row.X, Z = row.Z }).ToArray(),
            Walls = walls.Select(row => new StraightWallSnapshot
            {
                Id = row.Id, FloorId = GroundId, Name = row.Name, Kind = "straight",
                StartAnchorId = row.StartAnchorId, EndAnchorId = row.EndAnchorId,
                Height = row.Height, Thickness = row.Thickness, TiltDegrees = row.TiltDegrees
            }).ToArray(),
            Rooms = [], Openings = []
        };

    private static ProjectSummary Summary(ProjectRecord row) => new(row.Id, row.Name, row.Revision);

    private static IResult InvalidModel(IReadOnlyList<ModelValidationIssue> issues) =>
        Results.Problem(statusCode: StatusCodes.Status400BadRequest, title: "Invalid project model",
            detail: $"{issues[0].Path}: {issues[0].Message}",
            extensions: new Dictionary<string, object?> { ["issues"] = issues });

    private static IResult RevisionConflict(string detail) =>
        Results.Problem(statusCode: StatusCodes.Status409Conflict, title: "Project revision conflict", detail: detail);

    private static IResult ProjectNotFound() =>
        Results.Problem(statusCode: StatusCodes.Status404NotFound, title: "Saved project not found");
}
