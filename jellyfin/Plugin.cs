using MediaBrowser.Common.Configuration;
using MediaBrowser.Common.Plugins;
using MediaBrowser.Controller;
using MediaBrowser.Controller.Plugins;
using MediaBrowser.Model.Plugins;
using MediaBrowser.Model.Serialization;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.DependencyInjection;

namespace SlayarrRequests;

public class PluginConfiguration : BasePluginConfiguration
{
    public string SlayarrUrl { get; set; } = "";
    public string RequestKey { get; set; } = "";
}

/// <summary>Slayarr Requests for Jellyfin. The web page in ../web is shared with the Ferrofin plugin.</summary>
public class Plugin : BasePlugin<PluginConfiguration>, IHasWebPages
{
    public const string Guid = "5b0f6c1e-3d4a-4c57-9a52-7f1e2d9c8b30";

    public Plugin(IApplicationPaths paths, IXmlSerializer xml) : base(paths, xml) => Instance = this;

    public static Plugin? Instance { get; private set; }
    public override Guid Id => new(Guid);
    public override string Name => "Slayarr Requests";
    public override string Description => "Adds a Requests tab where people ask Slayarr for movies and shows, report broken files and ask for better quality.";

    public IEnumerable<PluginPageInfo> GetPages() => [new PluginPageInfo { Name = "SlayarrRequests", EmbeddedResourcePath = "settings.html" }];
}

public class Services : IPluginServiceRegistrator
{
    public void RegisterServices(IServiceCollection services, IServerApplicationHost host)
    {
        services.AddSingleton<Memory>();
        services.AddSingleton<Slayarr>();
        services.AddTransient<IStartupFilter, WebClient>();
    }
}
