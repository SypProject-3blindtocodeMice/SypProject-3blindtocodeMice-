using FurnaView.Api.Endpoints;
using FurnaView.Api.Persistence;
using FurnaView.Api.Repositories;
using FurnaView.Api.Services;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;

namespace FurnaView.Api;

public static class Setup
{
    extension(WebApplicationBuilder builder)
    {
        public WebApplicationBuilder RegisterApplicationServices()
        {
            builder.Services.AddProblemDetails();
            builder.Services.AddExceptionHandler<WallExceptionHandler>();
            builder.Services.AddCors(options => options.AddPolicy("Frontend", policy =>
                policy.WithOrigins("http://localhost:5173", "http://127.0.0.1:5173")
                    .AllowAnyHeader().AllowAnyMethod()));
            builder.Services.AddDbContext<ProjectDbContext>(options =>
            {
                var connectionString = builder.Configuration.GetConnectionString("ProjectDatabase");
                if (string.IsNullOrWhiteSpace(connectionString))
                    throw new InvalidOperationException("Set ConnectionStrings:ProjectDatabase to configure project storage.");

                var sqlite = new SqliteConnectionStringBuilder(connectionString);
                // Resolve relative database files the same way in the API and in dotnet ef.
                if (sqlite.DataSource.Length > 0 && !Path.IsPathFullyQualified(sqlite.DataSource)
                    && sqlite.DataSource != ":memory:" && !sqlite.DataSource.StartsWith("file:", StringComparison.OrdinalIgnoreCase))
                    sqlite.DataSource = Path.GetFullPath(sqlite.DataSource, builder.Environment.ContentRootPath);

                options.UseSqlite(sqlite.ConnectionString);
            });
            builder.Services.AddSingleton<IWallRepository, InMemoryWallRepository>();
            builder.Services.AddSingleton<IWallService, WallService>();
            builder.Services.AddSingleton(TimeProvider.System);
            builder.Services.AddSingleton<WallWorkspaceStore>();
            builder.Services.AddScoped<ProjectStorageService>();
            return builder;
        }
    }

    extension(IEndpointRouteBuilder app)
    {
        public IEndpointRouteBuilder RegisterApiEndpoints()
        {
            app.RegisterWallEndpoints();
            app.RegisterProjectEndpoints();
            return app;
        }
    }
}
