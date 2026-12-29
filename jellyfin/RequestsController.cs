using System.Reflection;
using System.Security.Claims;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using MediaBrowser.Common.Api;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace SlayarrRequests;

/// <summary>
/// The plugin's own addresses. The Ferrofin plugin offers the same ones. The browser talks to this plugin, and only this
/// plugin talks to Slayarr, because the request key must never reach a browser.
/// </summary>
[Authorize]
[Route("Plugins/" + Plugin.Guid + "/web")]
public partial class RequestsController(Slayarr slayarr, Memory memory) : ControllerBase
{
    /// <summary>What the browser may say about a request. Who asks is not among it.</summary>
    private static readonly string[] _fields = ["action", "kind", "id", "tmdb", "imdb", "tvdb", "seasons", "season", "episode", "problem", "note", "profile"];

    private string UserId => Guid.TryParse(User.FindFirstValue("Jellyfin-UserId"), out var id) && id != Guid.Empty ? id.ToString("N") : throw new Fault(403, "Requests belong to a person. An API key cannot ask.");

    // ── The page itself, the same for everybody ──
    [AllowAnonymous]
    [HttpGet("requests.js")]
    public ActionResult Script() => Embedded("requests.js", "text/javascript; charset=utf-8");

    [AllowAnonymous]
    [HttpGet("requests.css")]
    public ActionResult Style() => Embedded("requests.css", "text/css; charset=utf-8");

    [AllowAnonymous]
    [HttpGet("tmdb.svg")]
    public ActionResult Logo() => Embedded("tmdb.svg", "image/svg+xml");

    // ── People ──
    [HttpGet("me")]
    public Task<ActionResult> Me() => Reply(async () =>
    {
        Door door;
        try
        {
            door = Slayarr.Saved();
        }
        catch (Fault e) when (e.Status == 503)
        {
            return new JsonObject { ["setup"] = false, ["admin"] = User.IsInRole("Administrator") };
        }

        var person = await Join(door);
        var status = await slayarr.Ask(door, "GET", "/status");
        return new JsonObject
        {
            ["name"] = person["name"]?.DeepClone(),
            ["enabled"] = person["enabled"]?.DeepClone(),
            ["autoApprove"] = person["autoApprove"]?.DeepClone(),
            ["lookup"] = status["lookup"]?.DeepClone(),
            ["profiles"] = status["profiles"]?.DeepClone()
        };
    });

    // These can reach TMDB, so an answer counts for an hour.
    [HttpGet("search")]
    public Task<ActionResult> Search() => Member(door => Kept(door, "search?" + Pick("q")));

    [HttpGet("discover")]
    public Task<ActionResult> Discover() => Member(door => Kept(door, "discover?" + Pick("mode", "page")));

    /// <summary>A title in the library comes from Slayarr's own database and is always current. Others come from TMDB.</summary>
    [HttpGet("title")]
    public Task<ActionResult> Title() => Member(door => Kept(door, "title?" + Pick("kind", "id", "tmdb", "imdb", "tvdb"), v => v["id"] is null));

    [HttpGet("library")]
    public Task<ActionResult> Library() => Member(door => slayarr.Ask(door, "GET", "/library?" + Pick("kind", "q", "page")));

    [HttpGet("mine")]
    public Task<ActionResult> Mine() => Member(Mine);

    /// <summary>What is on its way. Read every few seconds while somebody watches, and never remembered.</summary>
    [HttpGet("downloads")]
    public Task<ActionResult> Downloads() => Member(door => slayarr.Ask(door, "GET", "/downloads"));

    [HttpGet("poster/{leaf}")]
    public Task<ActionResult> Poster(string leaf) => Guard(async () =>
    {
        var door = await Enter();
        if (!Leaf().IsMatch(leaf))
        {
            throw new Fault(404, "Poster unavailable");
        }

        if (memory.Picture(leaf) is not { } picture)
        {
            var reply = await slayarr.Fetch(door, "GET", "/poster/" + leaf);
            if (reply.Mime is not ("image/jpeg" or "image/png" or "image/webp"))
            {
                throw new Fault(502, "Poster unavailable");
            }

            memory.Frame(leaf, reply.Mime, reply.Body);
            picture = (reply.Mime, reply.Body);
        }

        Response.Headers.CacheControl = "private, max-age=604800";
        return File(picture.Bytes, picture.Mime);
    });

    [HttpPost("ask")]
    public Task<ActionResult> Ask() => Member(async door =>
    {
        var said = await Body();
        var ask = new JsonObject { ["user"] = UserId };
        foreach (var name in _fields.Where(said.ContainsKey))
        {
            ask[name] = said[name]?.DeepClone();
        }

        var made = await Again(door, () => slayarr.Ask(door, "POST", "", ask));
        if (made.Text("action") == "add" && made.Text("kind") is { } kind && made.Number("tmdb") is { } tmdb)
        {
            memory.Mark(kind, tmdb, made.Text("state") is "pending" ? "requested" : made.Text("state") ?? "");
        }

        return made;
    }, StatusCodes.Status201Created);

    [HttpDelete("ask/{id:long:min(0)}")]
    public Task<ActionResult> Withdraw(long id) => Member(async door =>
    {
        var mine = await Mine(door);
        var v = await slayarr.Ask(door, "DELETE", $"/{id}?user={UserId}");
        foreach (var r in (mine["items"] as JsonArray ?? []).Where(r => r.Number("id") == id && r.Text("action") == "add"))
        {
            memory.Mark(r.Text("kind") ?? "", r.Number("tmdb") ?? 0, "");
        }

        return v;
    });

    // ── The settings page ──
    [Authorize(Policy = Policies.RequiresElevation)]
    [HttpPost("test")]
    public Task<ActionResult> Test() => Reply(async () =>
    {
        var body = await Body();
        return await slayarr.Ask(Slayarr.Open(body.Text("address"), body.Text("key")), "GET", "/status");
    });

    /// <summary>Called after saving. Jellyfin says who is who with every request, so only the memory has to go.</summary>
    [Authorize(Policy = Policies.RequiresElevation)]
    [HttpPost("names")]
    public Task<ActionResult> Names() => Reply(() =>
    {
        memory.Forget();
        return Task.FromResult<JsonNode>(new JsonObject());
    });

    [GeneratedRegex(@"^[A-Za-z0-9_-]+\.(jpg|png|webp)\z")]
    private static partial Regex Leaf();

    // ── What they share ──
    private async Task<ActionResult> Guard(Func<Task<ActionResult>> act)
    {
        Response.Headers.CacheControl = "no-store";
        try
        {
            return await act();
        }
        catch (Fault e)
        {
            if (e.Wait is not null)
            {
                Response.Headers.RetryAfter = e.Wait;
            }

            return Say(new JsonObject { ["error"] = e.Message }, e.Status);
        }
    }

    private Task<ActionResult> Reply(Func<Task<JsonNode>> act, int status = StatusCodes.Status200OK) => Guard(async () => Say(await act(), status));

    private Task<ActionResult> Member(Func<Door, Task<JsonNode>> act, int status = StatusCodes.Status200OK) => Reply(async () => await act(await Enter()), status);

    private static ContentResult Say(JsonNode v, int status) => new() { StatusCode = status, ContentType = "application/json", Content = v.ToJsonString() };

    private Task<JsonNode> Join(Door door) => slayarr.Join(door, UserId, User.FindFirstValue(ClaimTypes.Name) ?? "");

    private async Task<Door> Enter()
    {
        var door = Slayarr.Saved();
        var person = await Join(door);
        return person["enabled"] is JsonValue v && v.GetValueKind() == JsonValueKind.False ? throw new Fault(403, "Your account for requests is closed") : door;
    }

    private Task<JsonNode> Mine(Door door) => Again(door, () => slayarr.Ask(door, "GET", "?user=" + UserId));

    /// <summary>Tries again when Slayarr no longer knows somebody, because their account was removed there.</summary>
    private async Task<JsonNode> Again(Door door, Func<Task<JsonNode>> act)
    {
        try
        {
            return await act();
        }
        catch (Fault e) when (e.Status == 404 && e.Message.Contains("not known", StringComparison.Ordinal))
        {
            memory.Meet(UserId, null);
            await Join(door);
            return await act();
        }
    }

    /// <summary>An answer is remembered for everybody. Slayarr hears who asks, because each person has a limit of their own.</summary>
    private async Task<JsonNode> Kept(Door door, string key, Func<JsonNode, bool>? when = null)
    {
        if (memory.Answer(key) is { } known)
        {
            return known;
        }

        var v = await Again(door, () => slayarr.Ask(door, "GET", $"/{key}&user={UserId}"));
        if (when?.Invoke(v) ?? true)
        {
            memory.Keep(key, v);
        }

        return v;
    }

    /// <summary>Keeps the named fields of the query, in a fixed order.</summary>
    private string Pick(params string[] names) => string.Join('&', names.Where(n => !string.IsNullOrEmpty(Request.Query[n].FirstOrDefault())).Select(n => $"{n}={Uri.EscapeDataString(Request.Query[n].First()!)}"));

    private async Task<JsonObject> Body()
    {
        var bytes = new byte[16385];
        var length = await Request.Body.ReadAtLeastAsync(bytes, bytes.Length, throwOnEndOfStream: false);
        try
        {
            if (length < bytes.Length && JsonNode.Parse(bytes.AsSpan(0, length)) is JsonObject v)
            {
                _ = v.Count;
                return v;
            }
        }
        catch (Exception e) when (e is JsonException or ArgumentException)
        {
            // Said below.
        }

        throw new Fault(400, "Send a JSON object");
    }

    private FileStreamResult Embedded(string name, string mime)
    {
        Response.Headers.CacheControl = "public, max-age=86400";
        return File(Assembly.GetExecutingAssembly().GetManifestResourceStream(name)!, mime);
    }
}
