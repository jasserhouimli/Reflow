using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;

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
            http.Request.Cookies.TryGetValue("Reflow.RefreshToken", out var refreshToken);
            if (!string.IsNullOrEmpty(refreshToken))
                await handler.Handle(new LogoutRequest(refreshToken), ct);

            var isDev = http.RequestServices.GetRequiredService<IHostEnvironment>().IsDevelopment();
            var sameSiteMode = isDev ? SameSiteMode.Lax : SameSiteMode.None;

            http.Response.Cookies.Delete("Reflow.Token", new CookieOptions
            {
                HttpOnly = true,
                Secure = true,
                SameSite = sameSiteMode,
                Path = "/"
            });
            http.Response.Cookies.Delete("Reflow.RefreshToken", new CookieOptions
            {
                HttpOnly = true,
                Secure = true,
                SameSite = sameSiteMode,
                Path = "/api/v1/auth/refresh"
            });

            return Results.Ok(new { message = "Logged out successfully" });
        })
        .WithName("Logout")
        .RequireRateLimiting("auth")
        .Produces(200);
    }
}
