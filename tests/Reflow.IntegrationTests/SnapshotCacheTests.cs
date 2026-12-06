using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Reflow.Modules.PipelineExecution.Snapshots;
using Xunit;

namespace Reflow.IntegrationTests;

[Collection("api")]
public class SnapshotCacheTests
{
    private readonly ReflowApiFactory _factory;

    public SnapshotCacheTests(ReflowApiFactory factory) => _factory = factory;

    private static async Task<Guid> CreatePublishedPipelineAsync(HttpClient client, string name)
    {
        var create = await client.PostAsJsonAsync("/api/v1/pipelines", new { name });
        create.EnsureSuccessStatusCode();
        var id = (await create.Content.ReadFromJsonAsync<JsonDocument>())!
            .RootElement.GetProperty("id").GetGuid();

        var update = await client.PutAsJsonAsync($"/api/v1/pipelines/{id}", new
        {
            nodes = new[]
            {
                new
                {
                    nodeId = "src",
                    nodeType = "csv.read",
                    configJson = "{\"csvText\":\"name\\nAda\"}",
                    label = "src",
                    positionX = 0.0,
                    positionY = 0.0,
                },
            },
            edges = Array.Empty<object>(),
        });
        update.EnsureSuccessStatusCode();

        var publish = await client.PostAsync($"/api/v1/pipelines/{id}/publish", null);
        publish.EnsureSuccessStatusCode();
        return id;
    }

    private static async Task<Guid> GetUserIdAsync(HttpClient client)
    {
        var me = await client.GetAsync("/api/v1/auth/me");
        me.EnsureSuccessStatusCode();
        return (await me.Content.ReadFromJsonAsync<JsonDocument>())!
            .RootElement.GetProperty("id").GetGuid();
    }

    [Fact]
    public async Task PublishedSnapshot_IsReusedForSameVersion()
    {
        var client = await ApiHelpers.LoginNewUserAsync(_factory);
        var ownerId = await GetUserIdAsync(client);
        var pipelineId = await CreatePublishedPipelineAsync(client, "Snapshot cache");

        using var scope = _factory.Services.CreateScope();
        var provider = scope.ServiceProvider.GetRequiredService<IPipelineSnapshotProvider>();

        var first = await provider.GetPublishedSnapshotAsync(pipelineId, ownerId, CancellationToken.None);
        var second = await provider.GetPublishedSnapshotAsync(pipelineId, ownerId, CancellationToken.None);

        Assert.True(first.IsSuccess);
        Assert.True(second.IsSuccess);
        Assert.Same(first.Value, second.Value);
    }

    [Fact]
    public async Task PublishedSnapshot_RejectsNonOwner()
    {
        var client = await ApiHelpers.LoginNewUserAsync(_factory);
        var pipelineId = await CreatePublishedPipelineAsync(client, "Private snapshot");

        using var scope = _factory.Services.CreateScope();
        var provider = scope.ServiceProvider.GetRequiredService<IPipelineSnapshotProvider>();

        var result = await provider.GetPublishedSnapshotAsync(pipelineId, Guid.NewGuid(), CancellationToken.None);

        Assert.False(result.IsSuccess);
        Assert.Equal(404, result.StatusCode);
    }
}
