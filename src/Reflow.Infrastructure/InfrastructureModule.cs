using Microsoft.Extensions.DependencyInjection;

namespace Reflow.Infrastructure;

public static class InfrastructureModule
{
    public static void AddReflowInfrastructure(this IServiceCollection services)
    {
        services.AddMemoryCache();
    }
}
