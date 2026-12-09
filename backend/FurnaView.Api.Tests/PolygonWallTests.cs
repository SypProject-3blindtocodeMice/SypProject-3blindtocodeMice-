using FurnaView.Api.DTOs.Walls;
using FurnaView.Api.Models;
using FurnaView.Api.Repositories;
using FurnaView.Api.Services;
using Xunit;

namespace FurnaView.Api.Tests;

public sealed class PolygonWallTests
{
    private static WallService Service() => new(new InMemoryWallRepository());

    private static CreateWallRequest Poly(string name = "poly", double height = 3, params (double x, double z)[] pts) =>
        new(name, null, null, height, 0, 0, "polygon", pts.Select(p => new FloorPoint(p.x, p.z)).ToArray());

    [Fact]
    public void AcceptsSimpleNonRectangularPolygon()
    {
        var service = Service();
        var created = service.Create(Poly("tapered", 2.8, (0,0), (4,0), (3,2), (1,2)));
        Assert.Equal("polygon", created.Kind);
        Assert.Equal(2.8, created.Height);
        Assert.Equal(4, created.Points!.Count);
        Assert.Null(created.StartAnchorId);
        Assert.Null(created.EndAnchorId);
        Assert.Equal(0, created.Length);
    }

    [Fact]
    public void RejectsSelfIntersectingRepeatedDegenerateAndInvalid()
    {
        var service = Service();
        Assert.Throws<WallValidationException>(() => service.Create(Poly("bow", 3, (0,0), (2,2), (0,2), (2,0)))); // self-intersection
        Assert.Throws<WallValidationException>(() => service.Create(Poly("repeat", 3, (0,0), (1,0), (1,0), (0,1)))); // repeated/coincident
        Assert.Throws<WallValidationException>(() => service.Create(Poly("line", 3, (0,0), (1,0), (2,0)))); // degenerate
        Assert.Throws<WallValidationException>(() => service.Create(Poly("short", 3, (0,0), (1,0)))); // <3
        Assert.Throws<WallValidationException>(() => service.Create(Poly("nan", 3, (0,0), (1,0), (double.NaN,1))));
        Assert.Throws<WallValidationException>(() => service.Create(Poly("badheight", 0, (0,0), (1,0), (0,1))));
        Assert.Throws<WallValidationException>(() => service.Create(Poly("neg", -1, (0,0), (1,0), (0,1))));
        Assert.Empty(service.GetAll());
    }

    [Fact]
    public void UpdateKeepsIdAndRejectsInvalidWithoutMutating()
    {
        var service = Service();
        var created = service.Create(Poly("p", 3, (0,0), (2,0), (2,1), (0,1)));
        var updated = service.Update(created.Id, new UpdateWallRequest("p2", null, null, 3.5, 0, 0, "polygon",
            [new(0,0), new(3,0), new(2,1), new(0,1)]));
        Assert.NotNull(updated);
        Assert.Equal(created.Id, updated!.Id);
        Assert.Equal("p2", updated.Name);
        Assert.Equal(3.5, updated.Height);
        Assert.Equal(3, updated.Points![1].X);

        // invalid update must not mutate last valid shape
        Assert.Throws<WallValidationException>(() => service.Update(created.Id, new UpdateWallRequest("bad", null, null, 3, 0, 0, "polygon",
            [new(0,0), new(1,1), (new(0,1)), new(1,0)]))); // self-intersect
        var after = service.Get(created.Id)!;
        Assert.Equal("p2", after.Name);
        Assert.Equal(3.5, after.Height);
        Assert.Equal(new FloorPoint(3,0), after.Points![1]);
    }

    [Fact]
    public void RegularWallsKeepSnappingAndSharedAnchorBehavior()
    {
        var service = Service();
        var first = service.Create(new("first", new(0,0), new(4,0), 3, .2));
        var second = service.Create(new("second", new(4,0), new(4,3), 3, .2));
        var connected = service.Connect(first.Id, new("end", second.Id, "start"))!;
        Assert.Equal(connected.Single(w=>w.Id==first.Id).EndAnchorId, connected.Single(w=>w.Id==second.Id).StartAnchorId);
        // polygon exists but does not affect segments
        service.Create(Poly("p", 3, (10,10), (11,10), (10,11)));
        var moved = service.Update(first.Id, new("first", new(0,0), new(5,1), 3, .2))!;
        Assert.Equal(moved.End, service.Get(second.Id)!.Start);
    }
}
