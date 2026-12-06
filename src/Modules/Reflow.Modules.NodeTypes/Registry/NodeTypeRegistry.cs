using Reflow.Modules.NodeTypes.Abstractions;

namespace Reflow.Modules.NodeTypes.Registry;

// Registry mapping node type identifiers to their execution handlers.
public sealed class NodeTypeRegistry : INodeTypeRegistry
{
    private readonly Dictionary<string, INodeHandler> _handlers =
        new(StringComparer.OrdinalIgnoreCase);

    // The registry is a singleton and handlers are fixed after startup, so the
    // projected definition list is computed once and reused.
    private IReadOnlyList<NodeDefinition>? _definitions;

    public NodeTypeRegistry(IEnumerable<INodeHandler>? handlers = null)
    {
        if (handlers is not null)
        {
            foreach (var handler in handlers)
            {
                _handlers[handler.Type] = handler;
            }
        }
    }

    public void Register(INodeHandler handler)
    {
        _handlers[handler.Type] = handler;
        _definitions = null;
    }

    public bool TryGet(string type, out INodeHandler? handler) =>
        _handlers.TryGetValue(type, out handler);

    public IReadOnlyList<NodeDefinition> Definitions() =>
        _definitions ??= _handlers.Values
            .Select(h => h.Definition)
            .OrderBy(d => d.Type, StringComparer.Ordinal)
            .ToList();
}
