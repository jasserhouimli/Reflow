using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Options;
using Reflow.Modules.Identity.Options;

namespace Reflow.Modules.Identity.Services;

// Single source of truth for the auth cookie contract. Setting and deleting a
// cookie must use the same name, path and flags, or the browser keeps the old
// one: that mismatch is what kept sessions alive after logout.
public static class AuthCookies
{
    public const string AccessToken = "Reflow.Token";
    public const string RefreshToken = "Reflow.RefreshToken";
    public const string RefreshTokenPath = "/api/v1/auth/refresh";

    public static void AppendTokens(HttpContext http, string accessToken, string refreshToken)
    {
        var jwt = http.RequestServices.GetRequiredService<IOptions<JwtOptions>>().Value;
        var sameSite = SameSite(http);
        var now = DateTimeOffset.UtcNow;

        http.Response.Cookies.Append(AccessToken, accessToken, new CookieOptions
        {
            HttpOnly = true,
            Secure = true,
            SameSite = sameSite,
            Expires = now.AddMinutes(jwt.AccessTokenExpirationMinutes),
            Path = "/",
        });

        http.Response.Cookies.Append(RefreshToken, refreshToken, new CookieOptions
        {
            HttpOnly = true,
            Secure = true,
            SameSite = sameSite,
            Expires = now.AddDays(jwt.RefreshTokenExpirationDays),
            Path = RefreshTokenPath,
        });
    }

    // Expires both cookies using the attributes they were created with.
    public static void ClearTokens(HttpContext http)
    {
        var sameSite = SameSite(http);

        http.Response.Cookies.Delete(AccessToken, new CookieOptions
        {
            HttpOnly = true,
            Secure = true,
            SameSite = sameSite,
            Path = "/",
        });

        http.Response.Cookies.Delete(RefreshToken, new CookieOptions
        {
            HttpOnly = true,
            Secure = true,
            SameSite = sameSite,
            Path = RefreshTokenPath,
        });
    }

    private static SameSiteMode SameSite(HttpContext http) =>
        http.RequestServices.GetRequiredService<IHostEnvironment>().IsDevelopment()
            ? SameSiteMode.Lax
            : SameSiteMode.None;
}
