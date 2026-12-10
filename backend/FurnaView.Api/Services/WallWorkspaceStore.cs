using FurnaView.Api.DTOs.Projects;
using FurnaView.Api.Repositories;

namespace FurnaView.Api.Services;

internal sealed class WallWorkspace
{
    public WallService Walls { get; }
    public PolygonWallService PolygonWalls { get; } = new();
    public OpeningService Openings { get; } = new();
    public ProjectSummary? Project { get; set; }

    public WallWorkspace() => Walls = new WallService(new InMemoryWallRepository(), Openings.CheckHostEdit);
}

internal sealed class WallWorkspaceStore(TimeProvider time)
{
    private const int Capacity = 128;
    private static readonly TimeSpan IdleTimeout = TimeSpan.FromHours(2);
    private readonly object _gate = new();
    private readonly Dictionary<Guid, Entry> _entries = new();

    public Guid? Create()
    {
        lock (_gate)
        {
            var now = time.GetUtcNow();
            foreach (var id in _entries.Where(pair => IsExpired(pair.Value, now)).Select(pair => pair.Key).ToArray())
                _entries.Remove(id);
            if (_entries.Count >= Capacity) return null;
            var idForTab = Guid.NewGuid();
            _entries.Add(idForTab, new Entry(now));
            return idForTab;
        }
    }

    // Serialize Open, Save, and wall edits in one workspace, without blocking other tabs.
    public async Task<IResult> UseAsync(Guid id, Func<WallWorkspace, Task<IResult>> action, CancellationToken ct)
    {
        Entry entry;
        lock (_gate)
        {
            if (!_entries.TryGetValue(id, out var found) || IsExpired(found, time.GetUtcNow()))
            {
                _entries.Remove(id);
                return Results.Problem(statusCode: StatusCodes.Status404NotFound, title: "Workspace unavailable",
                    detail: "This editing session has expired or the server restarted. Open a saved project or start a new workspace.",
                    extensions: new Dictionary<string, object?> { ["code"] = "workspace_unavailable" });
            }
            entry = found;
            entry.Users++;
        }

        try
        {
            await entry.Gate.WaitAsync(ct);
            try { return await action(entry.Workspace); }
            finally { entry.Gate.Release(); }
        }
        finally
        {
            lock (_gate)
            {
                entry.Users--;
                entry.LastUsed = time.GetUtcNow();
            }
        }
    }

    private static bool IsExpired(Entry entry, DateTimeOffset now) =>
        entry.Users == 0 && now - entry.LastUsed >= IdleTimeout;

    private sealed class Entry(DateTimeOffset created)
    {
        public WallWorkspace Workspace { get; } = new();
        public SemaphoreSlim Gate { get; } = new(1, 1);
        public DateTimeOffset LastUsed { get; set; } = created;
        public int Users { get; set; }
    }
}
