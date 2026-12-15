using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FurnaView.Api.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddProjectPolygonWalls : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "PolygonWalls",
                columns: table => new
                {
                    ProjectId = table.Column<Guid>(type: "TEXT", nullable: false),
                    Id = table.Column<Guid>(type: "TEXT", nullable: false),
                    Name = table.Column<string>(type: "TEXT", nullable: false),
                    Height = table.Column<double>(type: "REAL", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_PolygonWalls", x => new { x.ProjectId, x.Id });
                    table.CheckConstraint("CK_PolygonWalls_Height", "Height > 0");
                    table.ForeignKey(
                        name: "FK_PolygonWalls_Projects_ProjectId",
                        column: x => x.ProjectId,
                        principalTable: "Projects",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "PolygonCorners",
                columns: table => new
                {
                    ProjectId = table.Column<Guid>(type: "TEXT", nullable: false),
                    PolygonWallId = table.Column<Guid>(type: "TEXT", nullable: false),
                    Index = table.Column<int>(type: "INTEGER", nullable: false),
                    X = table.Column<double>(type: "REAL", nullable: false),
                    Z = table.Column<double>(type: "REAL", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_PolygonCorners", x => new { x.ProjectId, x.PolygonWallId, x.Index });
                    table.CheckConstraint("CK_PolygonCorners_Index", "\"Index\" BETWEEN 0 AND 127");
                    table.ForeignKey(
                        name: "FK_PolygonCorners_PolygonWalls_ProjectId_PolygonWallId",
                        columns: x => new { x.ProjectId, x.PolygonWallId },
                        principalTable: "PolygonWalls",
                        principalColumns: new[] { "ProjectId", "Id" },
                        onDelete: ReferentialAction.Cascade);
                });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "PolygonCorners");

            migrationBuilder.DropTable(
                name: "PolygonWalls");
        }
    }
}
