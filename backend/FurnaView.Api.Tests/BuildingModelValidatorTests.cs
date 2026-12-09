using System.Text.Json;
using System.Text.Json.Nodes;
using FurnaView.Api.Models;
using FurnaView.Api.Services;
using Xunit;

namespace FurnaView.Api.Tests;

public sealed class BuildingModelValidatorTests
{
    private static readonly JsonSerializerOptions Json = new() { PropertyNamingPolicy = JsonNamingPolicy.CamelCase };

    [Fact]
    public void AcceptsUnfinishedRoomAndAnOpeningThatFitsExactly()
    {
        var model = ReadDraft();
        Assert.Empty(BuildingModelValidator.Validate(model));
        Assert.Empty(BuildingModelValidator.Validate(model with
        {
            Rooms = [model.Rooms[0] with { Boundary = [] }],
        }));
    }

    [Fact]
    public void AcceptsEmptyEntityCollections()
    {
        var model = ReadDraft() with { Floors = [], Anchors = [], Walls = [], Rooms = [], Openings = [] };
        Assert.Empty(BuildingModelValidator.Validate(model));
    }

    [Theory]
    [InlineData(null, "name")]
    [InlineData(null, "anchors")]
    [InlineData("floors", "elevation")]
    [InlineData("anchors", "x")]
    [InlineData("anchors", "z")]
    [InlineData("walls", "startAnchorId")]
    [InlineData("walls", "height")]
    [InlineData("walls", "tiltDegrees")]
    [InlineData("rooms", "boundary")]
    [InlineData("openings", "offset")]
    [InlineData("openings", "sillHeight")]
    public void JsonRejectsOmittedFieldsEvenWhenZeroOrEmptyWouldBeValid(string? collection, string field)
    {
        var json = JsonNode.Parse(DraftJson)!.AsObject();
        var entity = collection is null ? json : json[collection]![0]!.AsObject();
        Assert.True(entity.Remove(field));

        var exception = Assert.Throws<JsonException>(() => json.Deserialize<BuildingModelSnapshot>(Json));
        Assert.Contains(field, exception.Message);
    }

    [Fact]
    public void RejectsNullCollectionsAndEntriesAndBlankNames()
    {
        var model = ReadDraft() with
        {
            Name = " ",
            Rooms = null!,
            Openings = [null!],
        };
        AssertPaths(model, "name", "rooms", "openings[0]");
        AssertPaths(null, "$");
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-1)]
    [InlineData(double.NaN)]
    [InlineData(double.PositiveInfinity)]
    public void RejectsNonPositiveOrNonFiniteDimensions(double invalid)
    {
        var model = ReadDraft();
        AssertPaths(model with
        {
            Walls = [model.Walls[0] with { Height = invalid, Thickness = invalid }],
            Rooms = [model.Rooms[0] with { ClearHeight = invalid }],
            Openings = [model.Openings[0] with { Width = invalid, Height = invalid }],
        }, "walls[0].height", "walls[0].thickness", "rooms[0].clearHeight",
            "openings[0].width", "openings[0].height");
    }

    [Fact]
    public void RejectsBadCoordinatesTiltAndOpeningOffsets()
    {
        var model = ReadDraft();
        var issues = BuildingModelValidator.Validate(model with
        {
            Floors = [model.Floors[0] with { Elevation = double.NegativeInfinity }],
            Anchors = [model.Anchors[0] with { X = double.NaN }, model.Anchors[1]],
            Walls = [model.Walls[0] with { TiltDegrees = 91 }],
            Openings = [model.Openings[0] with { Offset = -0.1, SillHeight = double.PositiveInfinity }],
        });
        foreach (var path in new[] { "floors[0].elevation", "anchors[0].x", "walls[0].tiltDegrees",
                     "openings[0].offset", "openings[0].sillHeight" })
            Assert.Contains(issues, issue => issue.Path == path);
    }

    [Fact]
    public void RejectsDuplicateAndEmptyIds()
    {
        var model = ReadDraft();
        AssertPaths(model with
        {
            Id = Guid.Empty,
            Rooms = [model.Rooms[0], model.Rooms[0], model.Rooms[0] with { Id = Guid.Empty }],
        }, "id", "rooms[1].id", "rooms[2].id");
    }

    [Fact]
    public void RejectsDanglingReferencesEvenWhenTheIdBelongsToAnotherEntityType()
    {
        var model = ReadDraft();
        var room = model.Rooms[0];
        AssertPaths(model with
        {
            Walls = [model.Walls[0] with { StartAnchorId = model.Floors[0].Id }],
            Rooms = [room with { FloorId = room.Id, Boundary = [room.Boundary[0] with { WallId = room.Id }] }],
            Openings = [model.Openings[0] with { HostWallId = model.Anchors[0].Id }],
        }, "walls[0].startAnchorId", "rooms[0].floorId", "rooms[0].boundary[0].wallId", "openings[0].hostWallId");
    }

    [Fact]
    public void RejectsCrossFloorAnchorAndRoomBoundaryReferences()
    {
        var model = ReadDraft();
        var upstairs = model.Floors[0] with { Id = Guid.Parse("10000000-0000-4000-8000-000000000001") };
        AssertPaths(model with
        {
            Floors = [model.Floors[0], upstairs],
            Anchors = [model.Anchors[0] with { FloorId = upstairs.Id }, model.Anchors[1]],
            Rooms = [model.Rooms[0] with { FloorId = upstairs.Id }],
        }, "walls[0].startAnchorId", "rooms[0].boundary[0].wallId");
    }

    [Fact]
    public void RejectsCoincidentWallEndpointsWithDistinctIds()
    {
        var model = ReadDraft();
        AssertPaths(model with
        {
            Anchors = [model.Anchors[0], model.Anchors[1] with { X = model.Anchors[0].X }],
        }, "walls[0].endAnchorId");
    }

    [Fact]
    public void RejectsAnOpeningBeyondItsHost()
    {
        var model = ReadDraft();
        AssertPaths(model with { Openings = [model.Openings[0] with { Offset = 3.1, SillHeight = 0.6 }] },
            "openings[0].width", "openings[0].height");
    }

    [Fact]
    public void RejectsUnsupportedWallAndOpeningKindsAndBoundaryDirections()
    {
        var model = ReadDraft();
        var room = model.Rooms[0];
        AssertPaths(model with
        {
            Walls = [model.Walls[0] with { Kind = "polygon" }],
            Rooms = [room with { Boundary = [room.Boundary[0] with { Direction = "sideways" }] }],
            Openings = [model.Openings[0] with { Kind = "skylight" }],
        }, "walls[0].kind", "rooms[0].boundary[0].wallId", "rooms[0].boundary[0].direction",
            "openings[0].kind", "openings[0].hostWallId");
    }

    private static void AssertPaths(BuildingModelSnapshot? model, params string[] paths) =>
        Assert.Equal(paths, BuildingModelValidator.Validate(model).Select(issue => issue.Path));

    private static BuildingModelSnapshot ReadDraft() => JsonSerializer.Deserialize<BuildingModelSnapshot>(DraftJson, Json)!;

    private const string DraftJson = """
        {
          "id": "00000000-0000-4000-8000-000000000001",
          "name": "Draft model",
          "floors": [
            {"id":"00000000-0000-4000-8000-000000000002","name":"Ground","elevation":0}
          ],
          "anchors": [
            {"id":"00000000-0000-4000-8000-000000000003","floorId":"00000000-0000-4000-8000-000000000002","x":0,"z":0},
            {"id":"00000000-0000-4000-8000-000000000004","floorId":"00000000-0000-4000-8000-000000000002","x":4,"z":0}
          ],
          "walls": [
            {
              "id":"00000000-0000-4000-8000-000000000005","floorId":"00000000-0000-4000-8000-000000000002",
              "name":"Entry wall","kind":"straight","height":2.5,"thickness":0.15,"tiltDegrees":0,
              "startAnchorId":"00000000-0000-4000-8000-000000000003","endAnchorId":"00000000-0000-4000-8000-000000000004"
            }
          ],
          "rooms": [
            {
              "id":"00000000-0000-4000-8000-000000000006","floorId":"00000000-0000-4000-8000-000000000002","name":"Entry",
              "boundary":[{"wallId":"00000000-0000-4000-8000-000000000005","direction":"reverse"}]
            }
          ],
          "openings": [
            {
              "id":"00000000-0000-4000-8000-000000000007","hostWallId":"00000000-0000-4000-8000-000000000005",
              "kind":"door","offset":3,"width":1,"height":2,"sillHeight":0.5
            }
          ]
        }
        """;
}
