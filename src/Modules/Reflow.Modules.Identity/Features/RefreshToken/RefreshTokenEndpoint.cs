using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.RateLimiting;
using Reflow.Modules.Identity.Services;

namespace Reflow.Modules.Identity.Features.RefreshToken;

public static class RefreshTokenEndpoint
{
    public static void Map(WebApplication app)
    {
        app.MapPost("/api/v1/auth/refresh", async (
            HttpContext http,
            RefreshTokenHandler handler,
            CancellationToken ct) =>
        {
            http.Request.Cookies.TryGetValue(AuthCookies.RefreshToken, out var refreshToken);

            if (string.IsNullOrEmpty(refreshToken))
                return Results.Json(new { error = "Refresh token not found" }, statusCode: 401);

            var result = await handler.Handle(new RefreshTokenRequest(refreshToken), ct);

            if (!result.IsSuccess)
            {
                // The cookie is dead server-side; expire it so the browser stops
                // replaying it on every request.
                AuthCookies.ClearTokens(http);
                return Results.Json(new { error = result.Error }, statusCode: result.StatusCode);
            }

            AuthCookies.AppendTokens(http, result.Value!.AccessToken, result.Value.RefreshToken);

            return Results.Ok(result.Value);
        })
        .WithName("RefreshToken")
        .RequireRateLimiting("auth")
        .Produces(200)
        .Produces(401);
    }
}
