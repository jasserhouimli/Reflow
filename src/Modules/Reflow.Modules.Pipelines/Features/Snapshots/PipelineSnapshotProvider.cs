using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Reflow.Infrastructure.Results;
using Reflow.Modules.PipelineExecution.Snapshots;
using Reflow.Modules.Pipelines.Persistence;

namespace Reflow.Modules.Pipelines.Features.Snapshots;

// Loads immutable snapshots of published pipeline versions for execution.
// A version's definition never changes, so parsed snapshots are cached by
// version id: publishing a new version naturally produces a new cache key and
// old entries simply expire.
public class PipelineSnapshotProvider(PipelinesDbContext db, IMemoryCache cache)
    : IPipelineSnapshotProvider
{
    private static readonly TimeSpan CacheTtl = TimeSpan.FromMinutes(30);

    public async Task<Result<PipelineSnapshot>> GetPublishedSnapshotAsync(
        Guid pipelineId, Guid ownerId, CancellationToken ct)
    {
        // Ownership is an authorization check: never serve it from cache.
        var owned = await db.Pipelines.AsNoTracking()
            .AnyAsync(p => p.Id == pipelineId && p.OwnerId == ownerId, ct);
        if (!owned)
            return Result<PipelineSnapshot>.Failure("Pipeline not found", 404);

        var version = await db.PipelineVersions.AsNoTracking()
            .Where(v => v.PipelineId == pipelineId)
            .OrderByDescending(v => v.VersionNumber)
            .Select(v => new { v.Id, v.VersionNumber, v.DefinitionJson })
            .FirstOrDefaultAsync(ct);
        if (version is null)
            return Result<PipelineSnapshot>.Failure("Pipeline has no published version", 400);

        var cacheKey = $"pipeline-snapshot:{version.Id:N}";
        if (!cache.TryGetValue(cacheKey, out PipelineSnapshot? snapshot))
        {
            snapshot = Parse(pipelineId, version.Id, version.VersionNumber, version.DefinitionJson);
            cache.Set(cacheKey, snapshot, CacheTtl);
        }

        return Result<PipelineSnapshot>.Success(snapshot!);
    }

    private static PipelineSnapshot Parse(
        Guid pipelineId, Guid versionId, int versionNumber, string definitionJson)
    {
        using var document = JsonDocument.Parse(definitionJson);
        var definition = document.RootElement;

        var nodes = definition.GetProperty("nodes").EnumerateArray()
            .Select(n => new SnapshotNode(
                n.GetProperty("nodeId").GetString()!,
                n.GetProperty("nodeType").GetString()!,
                n.TryGetProperty("configJson", out var c) ? c.GetString() ?? "{}" : "{}"))
            .ToList();

        var edges = definition.TryGetProperty("edges", out var e)
            ? e.EnumerateArray()
                .Select(x => new SnapshotEdge(
                    x.GetProperty("sourceNodeId").GetString()!,
                    x.GetProperty("targetNodeId").GetString()!))
                .ToList()
            : new List<SnapshotEdge>();

        return new PipelineSnapshot(pipelineId, versionId, versionNumber, nodes, edges);
    }
}
