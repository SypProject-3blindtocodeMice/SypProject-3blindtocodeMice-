using FurnaView.Api.DTOs.Walls;
using FurnaView.Api.Models;

namespace FurnaView.Api.Services;

// Access is serialized by WallWorkspaceStore, including during Save and Open.
internal sealed class PolygonWallService
{
    private const int MaxCorners = 128;
    private const double Epsilon = 1e-10;
    private readonly Dictionary<Guid, PolygonWall> _walls = [];

    public PolygonWall[] GetAll() => _walls.Values.OrderBy(wall => wall.Id).ToArray();
    public PolygonWall? Get(Guid id) => _walls.GetValueOrDefault(id);

    public PolygonWall Create(PolygonWallEdit edit)
    {
        var wall = Validate(Guid.NewGuid(), edit);
        _walls.Add(wall.Id, wall);
        return wall;
    }

    public PolygonWall? Update(Guid id, PolygonWallEdit edit)
    {
        if (!_walls.ContainsKey(id)) return null;
        var wall = Validate(id, edit);
        _walls[id] = wall;
        return wall;
    }

    public bool Delete(Guid id) => _walls.Remove(id);
    public void Clear() => _walls.Clear();

    public void ReplaceAll(IEnumerable<PolygonWall> walls)
    {
        _walls.Clear();
        foreach (var wall in walls) _walls.Add(wall.Id, wall);
    }

    public static PolygonWall Validate(Guid id, PolygonWallEdit edit)
    {
        var name = edit.Name?.Trim();
        if (string.IsNullOrEmpty(name)) throw new WallValidationException("A polygon wall needs a name.");
        if (edit.Height is not double height || !double.IsFinite(height) || height <= 0)
            throw new WallValidationException("Polygon wall height must be positive and finite.");
        if (edit.Outline is not { Length: >= 3 and <= MaxCorners } input)
            throw new WallValidationException($"A polygon wall needs between 3 and {MaxCorners} corners.");

        var outline = new PolygonCorner[input.Length];
        for (var i = 0; i < input.Length; i++)
        {
            if (input[i] is not { X: double x, Z: double z } || !double.IsFinite(x) || !double.IsFinite(z))
                throw new WallValidationException($"Corner {i + 1} needs finite X and Z coordinates.");
            outline[i] = new PolygonCorner(x, z);
        }

        // Check geometry relative to the footprint size, not its position in the plan.
        var minX = outline.Min(point => point.X);
        var minZ = outline.Min(point => point.Z);
        var span = Math.Max(outline.Max(point => point.X) - minX, outline.Max(point => point.Z) - minZ);
        if (!double.IsFinite(span) || span <= 0)
            throw new WallValidationException("The outline must have a finite, nonzero extent.");
        var points = outline.Select(point => new PolygonCorner((point.X - minX) / span, (point.Z - minZ) / span)).ToArray();
        for (var i = 0; i < points.Length; i++)
        {
            for (var j = i + 1; j < points.Length; j++)
            {
                if (Math.Abs(points[i].X - points[j].X) <= Epsilon && Math.Abs(points[i].Z - points[j].Z) <= Epsilon)
                    throw new WallValidationException("The outline cannot have coincident or repeated corners. Do not repeat the first corner.");
            }
        }

        double twiceArea = 0;
        for (var i = 0; i < points.Length; i++)
        {
            var next = (i + 1) % points.Length;
            var a = points[i];
            var b = points[next];
            var c = points[(next + 1) % points.Length];
            if (Orient(a, b, c) == 0 && (a.X - b.X) * (c.X - b.X) + (a.Z - b.Z) * (c.Z - b.Z) > 0)
                throw new WallValidationException("Adjacent outline edges cannot overlap.");
            for (var j = i + 2; j < points.Length; j++)
            {
                var end = (j + 1) % points.Length;
                if (end != i && Intersects(a, b, points[j], points[end]))
                    throw new WallValidationException("The outline edges cannot cross or touch non-adjacent edges.");
            }
            twiceArea += a.X * b.Z - a.Z * b.X;
        }
        if (Math.Abs(twiceArea) <= Epsilon)
            throw new WallValidationException("A polygon wall footprint must enclose a nonzero area.");

        // Preserve the submitted order and winding; never normalize the saved outline.
        return new PolygonWall(id, name, height, Array.AsReadOnly(outline));
    }

    private static int Orient(PolygonCorner a, PolygonCorner b, PolygonCorner c)
    {
        var cross = (b.X - a.X) * (c.Z - a.Z) - (b.Z - a.Z) * (c.X - a.X);
        return cross > Epsilon ? 1 : cross < -Epsilon ? -1 : 0;
    }

    private static bool OnSegment(PolygonCorner a, PolygonCorner b, PolygonCorner p) =>
        p.X >= Math.Min(a.X, b.X) - Epsilon && p.X <= Math.Max(a.X, b.X) + Epsilon
        && p.Z >= Math.Min(a.Z, b.Z) - Epsilon && p.Z <= Math.Max(a.Z, b.Z) + Epsilon;

    private static bool Intersects(PolygonCorner a, PolygonCorner b, PolygonCorner c, PolygonCorner d)
    {
        var abc = Orient(a, b, c);
        var abd = Orient(a, b, d);
        var cda = Orient(c, d, a);
        var cdb = Orient(c, d, b);
        return (abc * abd < 0 && cda * cdb < 0)
            || (abc == 0 && OnSegment(a, b, c)) || (abd == 0 && OnSegment(a, b, d))
            || (cda == 0 && OnSegment(c, d, a)) || (cdb == 0 && OnSegment(c, d, b));
    }
}
