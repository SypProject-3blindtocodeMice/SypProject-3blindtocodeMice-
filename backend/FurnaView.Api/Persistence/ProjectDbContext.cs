using Microsoft.EntityFrameworkCore;

namespace FurnaView.Api.Persistence;

public sealed class ProjectDbContext(DbContextOptions<ProjectDbContext> options) : DbContext(options)
{
    public DbSet<ProjectRecord> Projects => Set<ProjectRecord>();
    public DbSet<ProjectAnchorRecord> Anchors => Set<ProjectAnchorRecord>();
    public DbSet<ProjectWallRecord> Walls => Set<ProjectWallRecord>();
    public DbSet<ProjectOpeningRecord> Openings => Set<ProjectOpeningRecord>();
    public DbSet<ProjectPolygonWallRecord> PolygonWalls => Set<ProjectPolygonWallRecord>();
    public DbSet<ProjectPolygonCornerRecord> PolygonCorners => Set<ProjectPolygonCornerRecord>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<ProjectRecord>(project =>
        {
            project.ToTable("Projects", table => table.HasCheckConstraint("CK_Projects_Revision", "Revision > 0"));
            project.HasKey(row => row.Id);
            project.Property(row => row.Id).ValueGeneratedNever();
            project.Property(row => row.Revision).IsConcurrencyToken();
        });

        modelBuilder.Entity<ProjectAnchorRecord>(anchor =>
        {
            anchor.ToTable("Anchors");
            anchor.HasKey(row => new { row.ProjectId, row.Id });
            anchor.HasOne<ProjectRecord>().WithMany().HasForeignKey(row => row.ProjectId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<ProjectWallRecord>(wall =>
        {
            wall.ToTable("Walls", table =>
            {
                table.HasCheckConstraint("CK_Walls_Dimensions", "Height > 0 AND Thickness > 0");
                table.HasCheckConstraint("CK_Walls_TiltDegrees", "TiltDegrees BETWEEN -90 AND 90");
                table.HasCheckConstraint("CK_Walls_DistinctAnchors", "StartAnchorId <> EndAnchorId");
            });
            wall.HasKey(row => new { row.ProjectId, row.Id });
            wall.HasOne<ProjectRecord>().WithMany().HasForeignKey(row => row.ProjectId)
                .OnDelete(DeleteBehavior.Cascade);

            // Including the owner in both keys prevents either endpoint from referencing another project.
            wall.HasOne<ProjectAnchorRecord>().WithMany()
                .HasForeignKey(row => new { row.ProjectId, row.StartAnchorId })
                .OnDelete(DeleteBehavior.NoAction);
            wall.HasOne<ProjectAnchorRecord>().WithMany()
                .HasForeignKey(row => new { row.ProjectId, row.EndAnchorId })
                .OnDelete(DeleteBehavior.NoAction);
        });

        modelBuilder.Entity<ProjectOpeningRecord>(opening =>
        {
            opening.ToTable("Openings", table =>
            {
                table.HasCheckConstraint("CK_Openings_Dimensions", "\"Offset\" >= 0 AND Width > 0 AND Height > 0 AND SillHeight >= 0");
                table.HasCheckConstraint("CK_Openings_Kind", "Kind = 'window' OR (Kind = 'door' AND SillHeight = 0)");
            });
            opening.HasKey(row => new { row.ProjectId, row.Id });
            opening.HasOne<ProjectWallRecord>().WithMany().HasForeignKey(row => new { row.ProjectId, Id = row.HostWallId })
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<ProjectPolygonWallRecord>(wall =>
        {
            wall.ToTable("PolygonWalls", table => table.HasCheckConstraint("CK_PolygonWalls_Height", "Height > 0"));
            wall.HasKey(row => new { row.ProjectId, row.Id });
            wall.HasOne<ProjectRecord>().WithMany().HasForeignKey(row => row.ProjectId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<ProjectPolygonCornerRecord>(corner =>
        {
            corner.ToTable("PolygonCorners", table => table.HasCheckConstraint("CK_PolygonCorners_Index", "\"Index\" BETWEEN 0 AND 127"));
            corner.HasKey(row => new { row.ProjectId, row.PolygonWallId, row.Index });
            corner.HasOne<ProjectPolygonWallRecord>().WithMany()
                .HasForeignKey(row => new { row.ProjectId, row.PolygonWallId })
                .OnDelete(DeleteBehavior.Cascade);
        });
    }
}
