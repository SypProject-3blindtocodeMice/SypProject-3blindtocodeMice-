using Microsoft.EntityFrameworkCore;

namespace FurnaView.Api.Persistence;

public sealed class ProjectDbContext(DbContextOptions<ProjectDbContext> options) : DbContext(options)
{
}
