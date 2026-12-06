using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Reflow.Modules.NodeTypes.Registry;

namespace Reflow.Modules.NodeTypes.Features.ListNodeTypes;

public static class ListNodeTypesEndpoint
{
    public static void Map(WebApplication app)
    {
        app.MapGet("/api/node-types", (
            INodeTypeRegistry registry,
            HttpContext http) =>
        {
            var definitions = registry.Definitions();
            var etag = ComputeETag(definitions);

            http.Response.Headers.ETag = etag;
            http.Response.Headers.CacheControl = "public, max-age=300";

            var ifNoneMatch = http.Request.Headers.IfNoneMatch.ToString();
            if (ifNoneMatch == "*" || ifNoneMatch == etag)
                return Results.StatusCode(StatusCodes.Status304NotModified);

            return Results.Ok(definitions);
        }).WithName("ListNodeTypes");
    }

    // The payload only changes when the deployed node catalog changes, so a
    // fingerprint of the type list is a stable validator for conditional GETs.
    private static string ComputeETag(IReadOnlyList<Abstractions.NodeDefinition> definitions)
    {
        var fingerprint = string.Join('|', definitions.Select(d => d.Type));
        var hash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(fingerprint)))[..16];
        return $"\"{hash}\"";
    }
}
