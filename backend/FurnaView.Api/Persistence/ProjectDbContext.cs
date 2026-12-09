using Microsoft.EntityFrameworkCore;

namespace FurnaView.Api.Persistence;

public sealed class ProjectDbContext(DbContextOptions<ProjectDbContext> options) : DbContext(options)
{
    public DbSet<ProjectRecord> Projects => Set<ProjectRecord>();
    public DbSet<ProjectAnchorRecord> Anchors => Set<ProjectAnchorRecord>();
    public DbSet<ProjectWallRecord> Walls => Set<ProjectWallRecord>();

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
    }
}
