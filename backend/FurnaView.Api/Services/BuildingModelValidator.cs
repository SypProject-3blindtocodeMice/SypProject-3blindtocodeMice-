using FurnaView.Api.Models;

namespace FurnaView.Api.Services;

public sealed record ModelValidationIssue(string Path, string Message);

public static class BuildingModelValidator
{
    private const double MinimumWallLength = 0.000001;

    // Checks model integrity, not whether the rooms are ready for analysis.
    // JSON deserialization rejects omitted required properties before this step.
    public static IReadOnlyList<ModelValidationIssue> Validate(BuildingModelSnapshot? model)
    {
        var issues = new List<ModelValidationIssue>();
        void Report(string path, string message) => issues.Add(new(path, message));

        if (model is null)
        {
            Report("$", "A building model is required.");
            return issues;
        }

        void Name(string? value, string path)
        {
            if (string.IsNullOrWhiteSpace(value)) Report(path, "A nonblank name is required.");
        }

        void Finite(double value, string path)
        {
            if (!double.IsFinite(value)) Report(path, "Expected a finite number.");
        }

        void Floor(Guid id, string path, IReadOnlyDictionary<Guid, FloorSnapshot> floors)
        {
            if (!floors.ContainsKey(id)) Report(path, "Expected a reference to a floor in this model.");
        }

        if (model.Id == Guid.Empty) Report("id", "A nonempty ID is required.");
        Name(model.Name, "name");

        var floors = CheckEntities(model.Floors, "floors", floor => floor.Id, (floor, path) =>
        {
            Name(floor.Name, $"{path}.name");
            Finite(floor.Elevation, $"{path}.elevation");
        }, Report);

        var anchors = CheckEntities(model.Anchors, "anchors", anchor => anchor.Id, (anchor, path) =>
        {
            Floor(anchor.FloorId, $"{path}.floorId", floors);
            Finite(anchor.X, $"{path}.x");
            Finite(anchor.Z, $"{path}.z");
        }, Report);

        double? WallLength(StraightWallSnapshot wall) =>
            anchors.TryGetValue(wall.StartAnchorId, out var start) && anchors.TryGetValue(wall.EndAnchorId, out var end)
                ? double.Hypot(end.X - start.X, end.Z - start.Z)
                : null;

        var walls = CheckEntities(model.Walls, "walls", wall => wall.Id, (wall, path) =>
        {
            Name(wall.Name, $"{path}.name");
            Floor(wall.FloorId, $"{path}.floorId", floors);
            if (wall.Kind != "straight") Report($"{path}.kind", "Only straight walls are supported here.");
            if (!Positive(wall.Height)) Report($"{path}.height", "Expected a positive finite height.");
            if (!Positive(wall.Thickness)) Report($"{path}.thickness", "Expected a positive finite thickness.");
            if (!double.IsFinite(wall.TiltDegrees) || wall.TiltDegrees is < -90 or > 90)
                Report($"{path}.tiltDegrees", "Tilt must be between -90 and 90 degrees.");

            void Endpoint(Guid id, string field)
            {
                if (!anchors.TryGetValue(id, out var anchor))
                    Report($"{path}.{field}", "Expected a reference to an anchor in this model.");
                else if (anchor.FloorId != wall.FloorId)
                    Report($"{path}.{field}", "The anchor and wall must be on the same floor.");
            }

            Endpoint(wall.StartAnchorId, "startAnchorId");
            Endpoint(wall.EndAnchorId, "endAnchorId");
            if (WallLength(wall) is double length && (!double.IsFinite(length) || length < MinimumWallLength))
                Report($"{path}.endAnchorId", "Wall endpoints must be a finite distance of at least 0.000001 m apart.");
        }, Report);

        CheckEntities(model.Rooms, "rooms", room => room.Id, (room, path) =>
        {
            Name(room.Name, $"{path}.name");
            Floor(room.FloorId, $"{path}.floorId", floors);
            if (room.ClearHeight is double height && !Positive(height))
                Report($"{path}.clearHeight", "Expected a positive finite clear height.");

            CheckEntries(room.Boundary, $"{path}.boundary", (entry, entryPath) =>
            {
                if (!walls.TryGetValue(entry.WallId, out var wall) || wall.Kind != "straight")
                    Report($"{entryPath}.wallId", "Expected a reference to a straight wall in this model.");
                else if (wall.FloorId != room.FloorId)
                    Report($"{entryPath}.wallId", "The boundary wall and room must be on the same floor.");
                if (entry.Direction is not ("forward" or "reverse"))
                    Report($"{entryPath}.direction", "Expected 'forward' or 'reverse'.");
            }, Report);
        }, Report);

        CheckEntities(model.Openings, "openings", opening => opening.Id, (opening, path) =>
        {
            if (opening.Kind is not ("door" or "window" or "vent"))
                Report($"{path}.kind", "Expected 'door', 'window', or 'vent'.");

            var validWidth = Positive(opening.Width);
            var validHeight = Positive(opening.Height);
            var validOffset = Nonnegative(opening.Offset);
            var validSill = Nonnegative(opening.SillHeight);
            if (!validWidth) Report($"{path}.width", "Expected a positive finite width.");
            if (!validHeight) Report($"{path}.height", "Expected a positive finite height.");
            if (!validOffset) Report($"{path}.offset", "Expected a nonnegative finite offset.");
            if (!validSill) Report($"{path}.sillHeight", "Expected a nonnegative finite sill height.");

            if (!walls.TryGetValue(opening.HostWallId, out var host) || host.Kind != "straight")
            {
                Report($"{path}.hostWallId", "Expected a reference to a straight host wall in this model.");
                return;
            }

            if (validOffset && validWidth && WallLength(host) is double length
                && double.IsFinite(length) && length >= MinimumWallLength && opening.Offset + opening.Width - length > OpeningSnapshot.FitTolerance)
                Report($"{path}.width", "The opening extends beyond the end of its host wall.");
            if (validSill && validHeight && Positive(host.Height) && opening.SillHeight + opening.Height - host.Height > OpeningSnapshot.FitTolerance)
                Report($"{path}.height", "The opening extends above its host wall.");
        }, Report);

        return issues;
    }

    private static bool Positive(double value) => double.IsFinite(value) && value > 0;
    private static bool Nonnegative(double value) => double.IsFinite(value) && value >= 0;

    private static Dictionary<Guid, T> CheckEntities<T>(
        IReadOnlyList<T>? entries, string path, Func<T, Guid> idOf,
        Action<T, string> check, Action<string, string> report) where T : class
    {
        var index = new Dictionary<Guid, T>();
        CheckEntries(entries, path, (entry, entryPath) =>
        {
            var id = idOf(entry);
            if (id == Guid.Empty) report($"{entryPath}.id", "A nonempty ID is required.");
            else if (!index.TryAdd(id, entry)) report($"{entryPath}.id", "Duplicate ID in this collection.");
            check(entry, entryPath);
        }, report);
        return index;
    }

    private static void CheckEntries<T>(
        IReadOnlyList<T>? entries, string path, Action<T, string> check, Action<string, string> report) where T : class
    {
        if (entries is null)
        {
            report(path, "A collection is required; it can be empty.");
            return;
        }

        for (var i = 0; i < entries.Count; i++)
        {
            var entryPath = $"{path}[{i}]";
            if (entries[i] is { } entry) check(entry, entryPath);
            else report(entryPath, "An entry cannot be null.");
        }
    }
}
