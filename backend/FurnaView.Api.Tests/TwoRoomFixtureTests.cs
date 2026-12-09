using System.Text.Json;
using FurnaView.Api.Models;
using FurnaView.Api.Services;
using Xunit;

namespace FurnaView.Api.Tests;

public sealed class TwoRoomFixtureTests
{
    [Fact]
    public void FixtureLoadsWithTwoClosedRoomsAndOneDoorInTheSharedWall()
    {
        var path = Path.Combine(AppContext.BaseDirectory, "Fixtures", "two-room.json");
        using var stream = File.OpenRead(path);
        var options = new JsonSerializerOptions { PropertyNamingPolicy = JsonNamingPolicy.CamelCase };
        var model = JsonSerializer.Deserialize<BuildingModelSnapshot>(stream, options);
        Assert.NotNull(model);
        Assert.Empty(BuildingModelValidator.Validate(model));

        Assert.Single(model.Floors);
        Assert.Equal(2, model.Rooms.Count);
        var walls = model.Walls.ToDictionary(wall => wall.Id);
        foreach (var room in model.Rooms)
        {
            Assert.Equal(4, room.Boundary.Count);
            var edges = room.Boundary.Select(entry =>
            {
                var wall = walls[entry.WallId];
                return entry.Direction == "forward"
                    ? (Start: wall.StartAnchorId, End: wall.EndAnchorId)
                    : (Start: wall.EndAnchorId, End: wall.StartAnchorId);
            }).ToArray();

            // The final wall must also meet the first, using the same anchor ID.
            Assert.Equal(edges.Length, edges.Select(edge => edge.Start).Distinct().Count());
            for (var i = 0; i < edges.Length; i++)
                Assert.Equal(edges[i].End, edges[(i + 1) % edges.Length].Start);
        }

        var (first, second) = (model.Rooms[0].Boundary, model.Rooms[1].Boundary);
        var sharedWallId = Assert.Single(first.Select(entry => entry.WallId).Intersect(second.Select(entry => entry.WallId)));
        Assert.NotEqual(Assert.Single(first, entry => entry.WallId == sharedWallId).Direction,
            Assert.Single(second, entry => entry.WallId == sharedWallId).Direction);

        var door = Assert.Single(model.Openings);
        Assert.Equal("door", door.Kind);
        Assert.Equal(sharedWallId, door.HostWallId);
    }
}
