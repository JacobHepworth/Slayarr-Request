using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Extensions.Logging;

namespace SlayarrRequests;

/// <summary>An error for the browser: the status, a sentence, and how many seconds to wait.</summary>
public class Fault(int status, string text, string? wait = null) : Exception(text)
{
    public int Status => status;
    public string? Wait => wait;
}

public record Reply(string Mime, byte[] Body);

/// <summary>Where Slayarr is, and the key that opens its request API.</summary>
public record Door(string Address, string Key);

/// <summary>Calls to Slayarr's request API. It is described in Slayarr's docs/controls.md.</summary>
public sealed class Slayarr(Memory memory, ILogger<Slayarr> logger) : IDisposable
{
    private const string Api = "/api/slayarr/v1/requests";

    // The key goes to the address in the settings and nowhere else, so redirects are not followed.
    private readonly HttpClient _http = new(new SocketsHttpHandler { AllowAutoRedirect = false, UseCookies = false, PooledConnectionLifetime = TimeSpan.FromMinutes(5) })
    {
        Timeout = TimeSpan.FromSeconds(60),
        MaxResponseContentBufferSize = 16 << 20
    };

    public static Door Open(string? address, string? key)
    {
        address = address?.Trim().TrimEnd('/') ?? "";
        key = key?.Trim() ?? "";
        if (address.Length == 0 || key.Length == 0)
        {
            throw new Fault(503, "Requests are not set up yet. An administrator has to enter Slayarr's address and request key in the settings of this plugin.");
        }

        if (!Uri.TryCreate(address, UriKind.Absolute, out var uri) || (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps))
        {
            throw new Fault(400, "The address of Slayarr has to begin with http:// or https://");
        }

        return new Door(address.EndsWith(Api, StringComparison.Ordinal) ? address : address + Api, key);
    }

    public static Door Saved() => Open(Plugin.Instance?.Configuration.SlayarrUrl, Plugin.Instance?.Configuration.RequestKey);

    public async Task<Reply> Fetch(Door door, string method, string path, JsonNode? body = null)
    {
        using var request = new HttpRequestMessage(new HttpMethod(method), door.Address + path);
        request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        request.Headers.TryAddWithoutValidation("X-Api-Key", door.Key);
        if (body is not null)
        {
            request.Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json");
        }

        HttpResponseMessage response;
        try
        {
            response = await _http.SendAsync(request).ConfigureAwait(false);
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException)
        {
            logger.LogWarning("Slayarr was not reached: {Reason}", e.Message);
            throw new Fault(502, "Slayarr does not answer. Try again later.");
        }

        using (response)
        {
            var bytes = await response.Content.ReadAsByteArrayAsync().ConfigureAwait(false);
            if (response.IsSuccessStatusCode)
            {
                return new Reply(response.Content.Headers.ContentType?.MediaType ?? "", bytes);
            }

            // The browser would take this one for its own sign-in.
            if (response.StatusCode == HttpStatusCode.Unauthorized)
            {
                logger.LogWarning("Slayarr did not accept the request key");
                throw new Fault(502, "Slayarr did not accept the request key. An administrator has to check the settings of this plugin.");
            }

            var status = (int)response.StatusCode;
            if (Parse(bytes).Text("error") is { } said)
            {
                throw new Fault(status, said, response.Headers.TryGetValues("Retry-After", out var wait) ? wait.First() : null);
            }

            throw new Fault(502, $"Slayarr gave an unexpected answer (HTTP {status}). Check its address in the settings of this plugin.");
        }
    }

    public async Task<JsonNode> Ask(Door door, string method, string path, JsonNode? body = null)
    {
        var reply = await Fetch(door, method, path, body).ConfigureAwait(false);
        var v = Parse(reply.Body) ?? throw new Fault(502, "This address does not belong to Slayarr's request API.");
        Posters(v);
        return v;
    }

    /// <summary>Slayarr's account of a user. The first visit creates it.</summary>
    public async Task<JsonNode> Join(Door door, string user, string name)
    {
        if (memory.Person(user) is { } known)
        {
            return known;
        }

        var person = await Ask(door, "PUT", "/users/" + user, new JsonObject { ["name"] = name }).ConfigureAwait(false);
        memory.Meet(user, person);
        return person;
    }

    public void Dispose() => _http.Dispose();

    private static JsonNode? Parse(byte[] bytes)
    {
        try
        {
            return JsonNode.Parse(bytes);
        }
        catch (JsonException)
        {
            return null;
        }
    }

    /// <summary>Pictures are asked for by their file name alone, at this plugin.</summary>
    private static void Posters(JsonNode? v)
    {
        if (v is JsonArray all)
        {
            foreach (var one in all)
            {
                Posters(one);
            }
        }
        else if (v is JsonObject row)
        {
            foreach (var (key, value) in row.ToArray())
            {
                if (key == "poster" && row.Text(key) is { } path)
                {
                    row[key] = path[(path.LastIndexOf('/') + 1)..];
                }
                else
                {
                    Posters(value);
                }
            }
        }
    }
}
