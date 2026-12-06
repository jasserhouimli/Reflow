using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Xunit;

namespace Reflow.IntegrationTests;

[Collection("api")]
public class NodeTypesTests
{
    private readonly ReflowApiFactory _factory;

    public NodeTypesTests(ReflowApiFactory factory) => _factory = factory;

    [Fact]
    public async Task ListNodeTypes_ExposesCsvRead()
    {
        var client = _factory.CreateClient();
        var res = await client.GetAsync("/api/node-types");
        res.EnsureSuccessStatusCode();
        var body = (await res.Content.ReadFromJsonAsync<JsonDocument>())!;
        Assert.Contains(body.RootElement.EnumerateArray(),
            el => el.GetProperty("type").GetString() == "csv.read");
    }

    [Fact]
    public async Task ListNodeTypes_Returns304_WhenETagMatches()
    {
        var client = _factory.CreateClient();
        var first = await client.GetAsync("/api/node-types");
        first.EnsureSuccessStatusCode();
        Assert.NotNull(first.Headers.ETag);

        var request = new HttpRequestMessage(HttpMethod.Get, "/api/node-types");
        request.Headers.IfNoneMatch.Add(first.Headers.ETag!);
        var second = await client.SendAsync(request);

        Assert.Equal(HttpStatusCode.NotModified, second.StatusCode);
    }
}
