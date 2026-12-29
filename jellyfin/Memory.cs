using System.Text.Json.Nodes;

namespace SlayarrRequests;

/// <summary>What the plugin remembers while the server runs, so that a second look does not ask TMDB again. None of it is written to disk.</summary>
public class Memory
{
    private const int Answers = 200;
    private const int Pictures = 24 << 20;
    private readonly Lock _lock = new();
    private readonly Dictionary<string, (DateTime At, string Text)> _answers = [];
    private readonly Dictionary<string, (DateTime At, string Mime, byte[] Bytes)> _pictures = [];
    private readonly Dictionary<string, (DateTime At, string Text)> _people = [];

    public JsonNode? Answer(string key) => Find(_answers, key, TimeSpan.FromHours(1));

    public void Keep(string key, JsonNode v)
    {
        lock (_lock)
        {
            if (_answers.Count >= Answers && !_answers.ContainsKey(key))
            {
                _answers.Remove(_answers.MinBy(a => a.Value.At).Key);
            }

            _answers[key] = (DateTime.UtcNow, v.ToJsonString());
        }
    }

    /// <summary>Brings the remembered lists up to date with a request that was just sent or withdrawn.</summary>
    public void Mark(string kind, long tmdb, string state)
    {
        lock (_lock)
        {
            foreach (var (key, (at, text)) in _answers.ToArray())
            {
                if (key.StartsWith("title?", StringComparison.Ordinal))
                {
                    _answers.Remove(key);
                    continue;
                }

                var v = JsonNode.Parse(text)!;
                var hits = (v["items"] as JsonArray ?? []).Where(i => i.Text("kind") == kind && i.Number("tmdb") == tmdb).ToList();
                hits.ForEach(i => i!["state"] = state);
                if (hits.Count > 0)
                {
                    _answers[key] = (at, v.ToJsonString());
                }
            }
        }
    }

    public (string Mime, byte[] Bytes)? Picture(string leaf)
    {
        lock (_lock)
        {
            if (!_pictures.TryGetValue(leaf, out var p))
            {
                return null;
            }

            _pictures[leaf] = p with { At = DateTime.UtcNow };
            return (p.Mime, p.Bytes);
        }
    }

    public void Frame(string leaf, string mime, byte[] bytes)
    {
        lock (_lock)
        {
            _pictures[leaf] = (DateTime.UtcNow, mime, bytes);
            while (_pictures.Count > 0 && _pictures.Values.Sum(p => (long)p.Bytes.Length) > Pictures)
            {
                _pictures.Remove(_pictures.MinBy(p => p.Value.At).Key);
            }
        }
    }

    /// <summary>What Slayarr said about somebody. It is asked again after five minutes.</summary>
    public JsonNode? Person(string id) => Find(_people, id, TimeSpan.FromMinutes(5));

    public void Meet(string id, JsonNode? v)
    {
        lock (_lock)
        {
            if (v is null)
            {
                _people.Remove(id);
            }
            else
            {
                _people[id] = (DateTime.UtcNow, v.ToJsonString());
            }
        }
    }

    /// <summary>Another Slayarr may know other titles and people.</summary>
    public void Forget()
    {
        lock (_lock)
        {
            _answers.Clear();
            _pictures.Clear();
            _people.Clear();
        }
    }

    private JsonNode? Find(Dictionary<string, (DateTime At, string Text)> all, string key, TimeSpan age)
    {
        lock (_lock)
        {
            return all.TryGetValue(key, out var a) && DateTime.UtcNow - a.At < age ? JsonNode.Parse(a.Text) : null;
        }
    }
}

public static class Json
{
    public static string? Text(this JsonNode? v, string name) => (v as JsonObject)?[name] is JsonValue s && s.TryGetValue(out string? text) ? text : null;
    public static long? Number(this JsonNode? v, string name) => (v as JsonObject)?[name] is JsonValue n && n.TryGetValue(out long number) ? number : null;
}
