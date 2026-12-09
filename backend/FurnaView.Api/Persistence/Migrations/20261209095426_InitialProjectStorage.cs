using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FurnaView.Api.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class InitialProjectStorage : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "Projects",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "TEXT", nullable: false),
                    Name = table.Column<string>(type: "TEXT", nullable: false),
                    Revision = table.Column<long>(type: "INTEGER", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Projects", x => x.Id);
                    table.CheckConstraint("CK_Projects_Revision", "Revision > 0");
                });

            migrationBuilder.CreateTable(
                name: "Anchors",
                columns: table => new
                {
                    ProjectId = table.Column<Guid>(type: "TEXT", nullable: false),
                    Id = table.Column<Guid>(type: "TEXT", nullable: false),
                    X = table.Column<double>(type: "REAL", nullable: false),
                    Z = table.Column<double>(type: "REAL", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Anchors", x => new { x.ProjectId, x.Id });
                    table.ForeignKey(
                        name: "FK_Anchors_Projects_ProjectId",
                        column: x => x.ProjectId,
                        principalTable: "Projects",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "Walls",
                columns: table => new
                {
                    ProjectId = table.Column<Guid>(type: "TEXT", nullable: false),
                    Id = table.Column<Guid>(type: "TEXT", nullable: false),
                    Name = table.Column<string>(type: "TEXT", nullable: false),
                    StartAnchorId = table.Column<Guid>(type: "TEXT", nullable: false),
                    EndAnchorId = table.Column<Guid>(type: "TEXT", nullable: false),
                    Height = table.Column<double>(type: "REAL", nullable: false),
                    Thickness = table.Column<double>(type: "REAL", nullable: false),
                    TiltDegrees = table.Column<double>(type: "REAL", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Walls", x => new { x.ProjectId, x.Id });
                    table.CheckConstraint("CK_Walls_Dimensions", "Height > 0 AND Thickness > 0");
                    table.CheckConstraint("CK_Walls_DistinctAnchors", "StartAnchorId <> EndAnchorId");
                    table.CheckConstraint("CK_Walls_TiltDegrees", "TiltDegrees BETWEEN -90 AND 90");
                    table.ForeignKey(
                        name: "FK_Walls_Anchors_ProjectId_EndAnchorId",
                        columns: x => new { x.ProjectId, x.EndAnchorId },
                        principalTable: "Anchors",
                        principalColumns: new[] { "ProjectId", "Id" });
                    table.ForeignKey(
                        name: "FK_Walls_Anchors_ProjectId_StartAnchorId",
                        columns: x => new { x.ProjectId, x.StartAnchorId },
                        principalTable: "Anchors",
                        principalColumns: new[] { "ProjectId", "Id" });
                    table.ForeignKey(
                        name: "FK_Walls_Projects_ProjectId",
                        column: x => x.ProjectId,
                        principalTable: "Projects",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_Walls_ProjectId_EndAnchorId",
                table: "Walls",
                columns: new[] { "ProjectId", "EndAnchorId" });

            migrationBuilder.CreateIndex(
                name: "IX_Walls_ProjectId_StartAnchorId",
                table: "Walls",
                columns: new[] { "ProjectId", "StartAnchorId" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "Walls");

            migrationBuilder.DropTable(
                name: "Anchors");

            migrationBuilder.DropTable(
                name: "Projects");
        }
    }
}
