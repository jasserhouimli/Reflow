using Reflow.Infrastructure.Results;
using Reflow.Modules.Identity.Services;

namespace Reflow.Modules.Identity.Features.Logout;

public class LogoutHandler(ITokenService tokenService)
{
    public async Task<Result<LogoutResponse>> Handle(
        LogoutRequest request,
        CancellationToken ct)
    {
        await tokenService.RevokeRefreshTokenAsync(request.RefreshToken, ct);

        return Result<LogoutResponse>.Success(new LogoutResponse("Logged out successfully"));
    }
}

public record LogoutResponse(string Message);
