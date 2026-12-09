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

    [Fact]
    public void RoundTripKeepsIdsAndRelationships()
    {
        var path = Path.Combine(AppContext.BaseDirectory, "Fixtures", "two-room.json");
        var options = new JsonSerializerOptions { PropertyNamingPolicy = JsonNamingPolicy.CamelCase };
        var model = JsonSerializer.Deserialize<BuildingModelSnapshot>(File.ReadAllText(path), options);
        Assert.NotNull(model);

        var roundTripped = JsonSerializer.Deserialize<BuildingModelSnapshot>(
            JsonSerializer.Serialize(model, options), options);
        Assert.NotNull(roundTripped);

        Assert.Equal(model.Id, roundTripped.Id);
        Assert.Equal(model.Floors.Select(f => f.Id), roundTripped.Floors.Select(f => f.Id));
        Assert.Equal(model.Anchors.Select(a => a.Id), roundTripped.Anchors.Select(a => a.Id));
        Assert.Equal(model.Walls.Select(w => w.Id), roundTripped.Walls.Select(w => w.Id));
        Assert.Equal(model.Rooms.Select(r => r.Id), roundTripped.Rooms.Select(r => r.Id));
        Assert.Equal(model.Openings.Select(o => o.Id), roundTripped.Openings.Select(o => o.Id));

        var sharedWallId = model.Rooms[0].Boundary.Select(b => b.WallId)
            .Intersect(model.Rooms[1].Boundary.Select(b => b.WallId)).Single();
        var roundTrippedShared = roundTripped.Rooms[0].Boundary.Select(b => b.WallId)
            .Intersect(roundTripped.Rooms[1].Boundary.Select(b => b.WallId)).Single();
        Assert.Equal(sharedWallId, roundTrippedShared);

        var door = Assert.Single(roundTripped.Openings);
        Assert.Equal(sharedWallId, door.HostWallId);
        Assert.Equal("door", door.Kind);
        Assert.Empty(BuildingModelValidator.Validate(roundTripped));
    }

    [Fact]
    public void InvalidFixtureValuesFailWithClearErrors()
    {
        var path = Path.Combine(AppContext.BaseDirectory, "Fixtures", "two-room.json");
        var options = new JsonSerializerOptions { PropertyNamingPolicy = JsonNamingPolicy.CamelCase };
        var model = JsonSerializer.Deserialize<BuildingModelSnapshot>(File.ReadAllText(path), options)!;
        var wall = model.Walls[0];

        var invalid = model with
        {
            Walls = [wall with { Height = -1, EndAnchorId = Guid.NewGuid() }, .. model.Walls.Skip(1)],
            Openings = [model.Openings[0] with { Kind = "skylight", HostWallId = Guid.NewGuid() }],
        };

        var issues = BuildingModelValidator.Validate(invalid);
        Assert.Contains(issues, i => i.Path == "walls[0].height" && i.Message.Contains("positive finite height"));
        Assert.Contains(issues, i => i.Path == "walls[0].endAnchorId");
        Assert.Contains(issues, i => i.Path == "openings[0].kind" && i.Message.Contains("door"));
        Assert.Contains(issues, i => i.Path == "openings[0].hostWallId");
    }
}
