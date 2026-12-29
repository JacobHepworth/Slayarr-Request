using System.Text;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Net.Http.Headers;

namespace SlayarrRequests;

/// <summary>Adds the script to the web client's page as it is served. The files on disk stay as they are.</summary>
public class WebClient : IStartupFilter
{
    // The address is relative, so that it also works below a base URL. The version makes browsers load a new one.
    private static readonly string _tag = $"<script defer src=\"../Plugins/{Plugin.Guid}/web/requests.js?v={typeof(WebClient).Assembly.GetName().Version!.ToString(3)}\" data-api=\"Plugins/{Plugin.Guid}/web\"></script>";

    public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next) => app =>
    {
        app.Use(Add);
        next(app);
    };

    private static async Task Add(HttpContext context, RequestDelegate next)
    {
        var path = context.Request.Path.Value ?? "";
        if (!HttpMethods.IsGet(context.Request.Method) || !(path.EndsWith("/web/", StringComparison.OrdinalIgnoreCase) || path.EndsWith("/web/index.html", StringComparison.OrdinalIgnoreCase)))
        {
            await next(context);
            return;
        }

        // The page is needed whole and as text.
        foreach (var name in new[] { HeaderNames.AcceptEncoding, HeaderNames.IfNoneMatch, HeaderNames.IfModifiedSince, HeaderNames.Range, HeaderNames.IfRange })
        {
            context.Request.Headers.Remove(name);
        }

        var client = context.Response.Body;
        using var held = new MemoryStream();
        context.Response.Body = held;
        try
        {
            await next(context);
        }
        finally
        {
            context.Response.Body = client;
        }

        var body = held.ToArray();
        if (context.Response.StatusCode == StatusCodes.Status200OK && context.Response.ContentType?.StartsWith("text/html", StringComparison.OrdinalIgnoreCase) == true)
        {
            var html = Encoding.UTF8.GetString(body);
            var end = html.LastIndexOf("</body>", StringComparison.OrdinalIgnoreCase);
            if (end >= 0)
            {
                body = Encoding.UTF8.GetBytes(html.Insert(end, _tag));
                context.Response.Headers.Remove(HeaderNames.ETag);
                context.Response.Headers.Remove(HeaderNames.LastModified);
                context.Response.Headers.CacheControl = "no-cache";
                context.Response.ContentLength = body.Length;
            }
        }

        if (body.Length > 0)
        {
            await client.WriteAsync(body, context.RequestAborted);
        }
    }
}
