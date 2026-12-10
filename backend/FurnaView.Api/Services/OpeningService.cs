using FurnaView.Api.DTOs.Walls;
using FurnaView.Api.Models;

namespace FurnaView.Api.Services;

// All calls are made under the owning workspace's lock.
internal sealed class OpeningService
{
    private const int MaxPerWall = 64;
    private readonly Dictionary<Guid, OpeningSnapshot> _openings = new();

    public OpeningSnapshot[] GetAll() => _openings.Values.OrderBy(opening => opening.Id).ToArray();

    public OpeningSnapshot Create(OpeningEdit edit, WallResponse? wall)
    {
        var opening = Parse(Guid.NewGuid(), edit);
        Validate(opening, wall);
        _openings.Add(opening.Id, opening);
        return opening;
    }

    public OpeningSnapshot? Update(Guid id, OpeningEdit edit, WallResponse? wall)
    {
        if (!_openings.TryGetValue(id, out var current)) return null;
        if (current.HostWallId != edit.HostWallId || current.Kind != edit.Kind)
            throw new WallValidationException("An opening must keep its type and host wall.");
        var opening = Parse(id, edit);
        Validate(opening, wall);
        return _openings[id] = opening;
    }

    public bool Delete(Guid id) => _openings.Remove(id);

    public void DeleteForWall(Guid wallId)
    {
        foreach (var opening in _openings.Values.Where(item => item.HostWallId == wallId).ToArray())
            _openings.Remove(opening.Id);
    }

    public void ReplaceAll(IEnumerable<OpeningSnapshot> openings)
    {
        _openings.Clear();
        foreach (var opening in openings) _openings.Add(opening.Id, opening);
    }

    public void Restore(OpeningSnapshot opening, WallResponse wall)
    {
        if (opening.Id == Guid.Empty || _openings.ContainsKey(opening.Id))
            throw new WallValidationException("An opening ID must be nonempty and unique.");
        ValidateDimensions(opening.Offset, opening.SillHeight, opening.Width, opening.Height);
        Validate(opening, wall);
        _openings.Add(opening.Id, opening);
    }

    public void CheckHostEdit(Guid wallId, string name, double length, double height, double tilt)
    {
        foreach (var opening in _openings.Values.Where(item => item.HostWallId == wallId))
        {
            if (tilt != 0)
                throw new WallValidationException($"Remove the openings from \"{name}\" before tilting it.");
            if (!Fits(opening, length, height))
                throw new WallValidationException($"This change would make an opening on \"{name}\" extend past the wall. Move or resize the opening first.");
        }
    }

    private static OpeningSnapshot Parse(Guid id, OpeningEdit edit)
    {
        if (edit.Kind is not ("door" or "window"))
            throw new WallValidationException("Opening type must be 'door' or 'window'.");
        ValidateDimensions(edit.Offset, edit.SillHeight, edit.Width, edit.Height);
        return new OpeningSnapshot
        {
            Id = id, HostWallId = edit.HostWallId, Kind = edit.Kind, Offset = edit.Offset!.Value,
            Width = edit.Width!.Value, Height = edit.Height!.Value, SillHeight = edit.SillHeight!.Value
        };
    }

    private void Validate(OpeningSnapshot opening, WallResponse? wall)
    {
        if (wall is null || wall.TiltDegrees != 0)
            throw new WallValidationException("Choose an upright straight wall for the opening.");
        if (opening.Kind is not ("door" or "window"))
            throw new WallValidationException("Opening type must be 'door' or 'window'.");
        if (opening.Kind == "door" && opening.SillHeight != 0)
            throw new WallValidationException("A door must start at floor level.");
        if (!Fits(opening, wall.Length, wall.Height))
            throw new WallValidationException("The opening must fit within the wall.");
        var others = _openings.Values.Where(other => other.Id != opening.Id && other.HostWallId == wall.Id);
        if (others.Any(other => Overlap(other, opening)))
            throw new WallValidationException("Openings on the same wall cannot overlap.");
        if (others.Count() >= MaxPerWall)
            throw new WallValidationException($"A wall can have at most {MaxPerWall} openings.");
    }

    private static void ValidateDimensions(double? offset, double? sill, double? width, double? height)
    {
        if (!Nonnegative(offset) || !Nonnegative(sill) ||
            !Nonnegative(width) || !Nonnegative(height) || width == 0 || height == 0)
            throw new WallValidationException("Width and height must be positive, and offset and sill height must be nonnegative.");
    }

    private static bool Nonnegative(double? value) => value is double number && double.IsFinite(number) && number >= 0;
    private static bool Fits(OpeningSnapshot opening, double length, double height) =>
        opening.Offset + opening.Width - length <= OpeningSnapshot.FitTolerance &&
        opening.SillHeight + opening.Height - height <= OpeningSnapshot.FitTolerance;
    private static bool Overlap(OpeningSnapshot a, OpeningSnapshot b) =>
        b.Offset + b.Width - a.Offset > OpeningSnapshot.FitTolerance &&
        a.Offset + a.Width - b.Offset > OpeningSnapshot.FitTolerance &&
        b.SillHeight + b.Height - a.SillHeight > OpeningSnapshot.FitTolerance &&
        a.SillHeight + a.Height - b.SillHeight > OpeningSnapshot.FitTolerance;
}
