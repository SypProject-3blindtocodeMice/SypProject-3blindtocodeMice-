using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FurnaView.Api.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddProjectOpenings : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "Openings",
                columns: table => new
                {
                    ProjectId = table.Column<Guid>(type: "TEXT", nullable: false),
                    Id = table.Column<Guid>(type: "TEXT", nullable: false),
                    HostWallId = table.Column<Guid>(type: "TEXT", nullable: false),
                    Kind = table.Column<string>(type: "TEXT", nullable: false),
                    Offset = table.Column<double>(type: "REAL", nullable: false),
                    Width = table.Column<double>(type: "REAL", nullable: false),
                    Height = table.Column<double>(type: "REAL", nullable: false),
                    SillHeight = table.Column<double>(type: "REAL", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Openings", x => new { x.ProjectId, x.Id });
                    table.CheckConstraint("CK_Openings_Dimensions", "\"Offset\" >= 0 AND Width > 0 AND Height > 0 AND SillHeight >= 0");
                    table.CheckConstraint("CK_Openings_Kind", "Kind = 'window' OR (Kind = 'door' AND SillHeight = 0)");
                    table.ForeignKey(
                        name: "FK_Openings_Walls_ProjectId_HostWallId",
                        columns: x => new { x.ProjectId, x.HostWallId },
                        principalTable: "Walls",
                        principalColumns: new[] { "ProjectId", "Id" },
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_Openings_ProjectId_HostWallId",
                table: "Openings",
                columns: new[] { "ProjectId", "HostWallId" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "Openings");
        }
    }
}
