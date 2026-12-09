namespace FurnaView.Api.Models;

// The floor is XZ in metres; Y is vertical. Anchors are shared objects when endpoints connect.
public sealed class Anchor(Guid id, double x, double z)
{
    public Anchor(double x, double z) : this(Guid.NewGuid(), x, z) { }

    public Guid Id { get; } = id;
    public double X { get; set; } = x;
    public double Z { get; set; } = z;
}

public sealed class Wall
{
    public const string SegmentKind = "segment";
    public const string PolygonKind = "polygon";

    public Wall(Guid id, string name, Anchor start, Anchor end, double height, double thickness, double tiltDegrees)
        : this(id, name, SegmentKind, start, end, height, thickness, tiltDegrees, null) { }

    public Wall(Guid id, string name, string kind, Anchor? start, Anchor? end, double height, double thickness, double tiltDegrees, IReadOnlyList<Anchor>? points)
    {
        Id = id;
        Name = name;
        Kind = kind;
        Start = start;
        End = end;
        Height = height;
        Thickness = thickness;
        TiltDegrees = tiltDegrees;
        Points = points;
    }

    public Guid Id { get; }
    public string Name { get; set; }
    public string Kind { get; }
    public Anchor? Start { get; set; }
    public Anchor? End { get; set; }
    public double Height { get; set; }
    public double Thickness { get; set; }
    public double TiltDegrees { get; set; }
    public IReadOnlyList<Anchor>? Points { get; set; }

    public bool IsPolygon => Kind == PolygonKind;

    public double Length
    {
        get
        {
            if (IsPolygon || Start is null || End is null) return 0;
            return Math.Sqrt(Math.Pow(End.X - Start.X, 2) + Math.Pow(End.Z - Start.Z, 2));
        }
    }
}
