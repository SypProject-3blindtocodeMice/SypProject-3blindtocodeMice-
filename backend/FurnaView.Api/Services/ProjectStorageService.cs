using FurnaView.Api.DTOs.Projects;
using FurnaView.Api.DTOs.Walls;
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
        var openingRows = await db.Openings.AsNoTracking().Where(row => row.ProjectId == id)
            .OrderBy(row => row.Id).ToArrayAsync(ct);
        var openings = openingRows.Select(row => new OpeningSnapshot
        {
            Id = row.Id, HostWallId = row.HostWallId, Kind = row.Kind, Offset = row.Offset,
            Width = row.Width, Height = row.Height, SillHeight = row.SillHeight
        }).ToArray();
        var issues = BuildingModelValidator.Validate(Snapshot(id, project.Name, anchors, walls, openings));
        if (issues.Count > 0) return InvalidModel(issues);

        var byId = anchors.ToDictionary(row => row.Id, row => new Anchor(row.Id, row.X, row.Z));
        var restored = walls.Select(row => new Wall(row.Id, row.Name, byId[row.StartAnchorId], byId[row.EndAnchorId],
            row.Height, row.Thickness, row.TiltDegrees)).ToArray();
        var polygonRows = await db.PolygonWalls.AsNoTracking().Where(row => row.ProjectId == id)
            .OrderBy(row => row.Id).ToArrayAsync(ct);
        var cornerRows = await db.PolygonCorners.AsNoTracking().Where(row => row.ProjectId == id)
            .OrderBy(row => row.Index).ToArrayAsync(ct);
        var cornersByWall = cornerRows.ToLookup(row => row.PolygonWallId);
        var polygons = new List<PolygonWall>(polygonRows.Length);
        var usedIds = walls.Select(row => row.Id).ToHashSet();
        for (var i = 0; i < polygonRows.Length; i++)
        {
            var row = polygonRows[i];
            var corners = cornersByWall[row.Id].ToArray();
            try
            {
                if (!usedIds.Add(row.Id)) throw new WallValidationException("A wall ID must be unique within the project.");
                if (corners.Where((corner, index) => corner.Index != index).Any())
                    throw new WallValidationException("The saved corner order has a gap.");
                polygons.Add(PolygonWallService.Validate(row.Id, new PolygonWallEdit(row.Name, row.Height,
                    corners.Select(corner => new PolygonCornerInput(corner.X, corner.Z)).ToArray())));
            }
            catch (WallValidationException invalid)
            {
                return InvalidModel([new ModelValidationIssue($"polygonWalls[{i}]", invalid.Message)]);
            }
        }
        // Check the builder's stricter opening rules even if a database was edited outside the API.
        var restoredWalls = restored.Select(WallService.Map).ToDictionary(wall => wall.Id);
        var checkedOpenings = new OpeningService();
        for (var i = 0; i < openings.Length; i++)
        {
            var opening = openings[i];
            try
            {
                checkedOpenings.Restore(opening, restoredWalls[opening.HostWallId]);
            }
            catch (WallValidationException invalid)
            {
                return InvalidModel([new ModelValidationIssue($"openings[{i}]", invalid.Message)]);
            }
        }
        await transaction.CommitAsync(ct);

        workspace.Project = Summary(project);
        workspace.PolygonWalls.ReplaceAll(polygons);
        workspace.Openings.ReplaceAll(openings);
        return Results.Ok(new OpenProjectResponse(workspace.Project, workspace.Walls.ReplaceAll(restored), polygons, openings));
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
        var polygons = workspace.PolygonWalls.GetAll(); // Already validated under the same workspace lock.
        var openings = workspace.Openings.GetAll();
        var anchors = wallResponses.SelectMany(wall => new[]
            {
                new ProjectAnchorRecord { ProjectId = projectId, Id = wall.StartAnchorId, X = wall.Start.X, Z = wall.Start.Z },
                new ProjectAnchorRecord { ProjectId = projectId, Id = wall.EndAnchorId, X = wall.End.X, Z = wall.End.Z }
            }).DistinctBy(row => row.Id).ToArray();
        var walls = wallResponses.Select(wall => new ProjectWallRecord
        {
            ProjectId = projectId, Id = wall.Id, Name = wall.Name,
            StartAnchorId = wall.StartAnchorId, EndAnchorId = wall.EndAnchorId,
            Height = wall.Height, Thickness = wall.Thickness, TiltDegrees = wall.TiltDegrees
        }).ToArray();
        var projectName = name?.Trim() ?? "";
        var issues = BuildingModelValidator.Validate(Snapshot(projectId, projectName, anchors, walls, openings));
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

            // Replace the entire snapshot in one transaction. Openings and polygon corners cascade with their walls.
            await db.Walls.Where(row => row.ProjectId == projectId).ExecuteDeleteAsync(ct);
            await db.Anchors.Where(row => row.ProjectId == projectId).ExecuteDeleteAsync(ct);
            await db.PolygonWalls.Where(row => row.ProjectId == projectId).ExecuteDeleteAsync(ct);
        }
        db.Anchors.AddRange(anchors);
        db.Walls.AddRange(walls);
        db.Openings.AddRange(openings.Select(opening => new ProjectOpeningRecord
        {
            ProjectId = projectId, Id = opening.Id, HostWallId = opening.HostWallId, Kind = opening.Kind,
            Offset = opening.Offset, Width = opening.Width, Height = opening.Height, SillHeight = opening.SillHeight
        }));
        db.PolygonWalls.AddRange(polygons.Select(wall => new ProjectPolygonWallRecord
        {
            ProjectId = projectId, Id = wall.Id, Name = wall.Name, Height = wall.Height
        }));
        db.PolygonCorners.AddRange(polygons.SelectMany(wall => wall.Outline.Select((point, index) => new ProjectPolygonCornerRecord
        {
            ProjectId = projectId, PolygonWallId = wall.Id, Index = index, X = point.X, Z = point.Z
        })));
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

    private static BuildingModelSnapshot Snapshot(Guid id, string name, ProjectAnchorRecord[] anchors,
        ProjectWallRecord[] walls, OpeningSnapshot[] openings) =>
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
            Rooms = [], Openings = openings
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
