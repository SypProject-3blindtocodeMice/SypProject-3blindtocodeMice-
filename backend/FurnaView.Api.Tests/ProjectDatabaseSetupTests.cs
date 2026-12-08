using FurnaView.Api.Persistence;
using Microsoft.AspNetCore.Builder;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Xunit;

namespace FurnaView.Api.Tests;

public class ProjectDatabaseSetupTests
{
    [Fact]
    public async Task ProvisioningCreatesTheDatabaseAndCanBeRepeated()
    {
        var directory = Directory.CreateTempSubdirectory("furnaview-db-test-");
        try
        {
            const string filename = "migration-test.db";
            var builder = WebApplication.CreateBuilder(new WebApplicationOptions
            {
                ContentRootPath = directory.FullName,
                EnvironmentName = Environments.Development
            });
            builder.Configuration["ConnectionStrings:ProjectDatabase"] =
                $"Data Source={filename};Foreign Keys=True;Pooling=False";
            builder.RegisterApplicationServices();
            await using var app = builder.Build();

            for (var attempt = 0; attempt < 2; attempt++)
            {
                await using var scope = app.Services.CreateAsyncScope();
                var db = scope.ServiceProvider.GetRequiredService<ProjectDbContext>();
                await db.Database.MigrateAsync();
                Assert.Equal(db.Database.GetMigrations(), await db.Database.GetAppliedMigrationsAsync());
            }

            var path = Path.Combine(directory.FullName, filename);
            Assert.True(File.Exists(path));
            await using var connection = new SqliteConnection(new SqliteConnectionStringBuilder
            {
                DataSource = path,
                Mode = SqliteOpenMode.ReadOnly,
                Pooling = false
            }.ConnectionString);
            await connection.OpenAsync();
            await using var command = connection.CreateCommand();
            command.CommandText = "SELECT COUNT(*) FROM sqlite_schema WHERE type = 'table' AND name = '__EFMigrationsHistory'";
            Assert.Equal(1L, Assert.IsType<long>(await command.ExecuteScalarAsync()));
        }
        finally
        {
            directory.Delete(recursive: true);
        }
    }
}
