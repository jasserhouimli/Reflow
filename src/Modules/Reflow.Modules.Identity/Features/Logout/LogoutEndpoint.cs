using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.RateLimiting;
using Reflow.Modules.Identity.Services;

namespace Reflow.Modules.Identity.Features.Logout;

public static class LogoutEndpoint
{
    public static void Map(WebApplication app)
    {
        app.MapPost("/api/v1/auth/logout", async (
            HttpContext http,
            LogoutHandler handler,
            CancellationToken ct) =>
        {
            // The refresh cookie is path-scoped to /api/v1/auth/refresh, so it is
            // usually absent here. Revoke it when present, but always clear both
            // cookies below: a leftover access cookie keeps the session alive.
            http.Request.Cookies.TryGetValue(AuthCookies.RefreshToken, out var refreshToken);
            if (!string.IsNullOrEmpty(refreshToken))
                await handler.Handle(new LogoutRequest(refreshToken), ct);

            AuthCookies.ClearTokens(http);

            return Results.Ok(new { message = "Logged out successfully" });
        })
        .WithName("Logout")
        .RequireRateLimiting("auth")
        .Produces(200);
    }
}
