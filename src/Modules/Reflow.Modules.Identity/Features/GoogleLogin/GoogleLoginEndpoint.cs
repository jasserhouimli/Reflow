using FluentValidation;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.RateLimiting;
using Reflow.Modules.Identity.Services;

namespace Reflow.Modules.Identity.Features.GoogleLogin;

public static class GoogleLoginEndpoint
{
    public static void Map(WebApplication app)
    {
        app.MapPost("/api/v1/auth/google", async (
            HttpContext http,
            GoogleLoginHandler handler,
            IValidator<GoogleLoginRequest> validator,
            GoogleLoginRequest request,
            CancellationToken ct) =>
        {
            var validation = await validator.ValidateAsync(request, ct);
            if (!validation.IsValid)
            {
                return Results.ValidationProblem(validation.ToDictionary());
            }

            var result = await handler.Handle(request, ct);

            if (!result.IsSuccess)
                return Results.Json(new { error = result.Error }, statusCode: result.StatusCode);

            AuthCookies.AppendTokens(http, result.Value!.AccessToken, result.Value.RefreshToken);

            return Results.Ok(result.Value);
        })
        .WithName("GoogleLogin")
        .RequireRateLimiting("auth")
        .Produces(200)
        .Produces(400)
        .Produces(401);
    }
}
