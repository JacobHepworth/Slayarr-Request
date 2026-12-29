# Slayarr Requests

Adds a **Requests** tab to Ferrofin and Jellyfin. People search for movies and shows there, ask [Slayarr](../Slayarr) for them and follow what happens. You decide about the requests in Slayarr.

- Ask for a movie, or for single seasons of a show, with a note.
- See what is requested, wanted, downloading, partly available or in the library, and read the administrator's reply.
- Withdraw a request that is still waiting.
- Report a broken file or ask for better quality, from the Requests tab or from the page of a movie, show, season or episode.

It uses the web client's own styles, so it follows the chosen theme, and it works in the modern and the older layout and on phones. Apps that do not show the web client, such as those for TVs, have no Requests tab.

## Where answers come from

1. **This server's library.** Search looks here first, and pictures of titles you own come from here.
2. **Slayarr's database**, for everything Slayarr already follows, and for requests.
3. **TMDB, through Slayarr**, only when nothing local matches, when somebody presses *Search all movies and shows*, or to show the lists of trending and popular titles, each when it scrolls into view, and titles that are not in Slayarr. The plugin remembers these answers for an hour in memory. Browsers keep posters for a week.

Without TMDB, the library, requests and reports keep working.

## Install

You need a Slayarr with the request API. In Slayarr, open **Requests**, then **Request Settings**, and choose **Generate Request Key**.

### Ferrofin 1.6.0 or 1.6.3

1. Build the plugin: `docker build -f ferrofin/Dockerfile --output dist/ferrofin .`
2. Copy `dist/ferrofin/5b0f6c1e-3d4a-4c57-9a52-7f1e2d9c8b30.wasm` to the folder `plugins` in Ferrofin's data folder (`/data/plugins` in the container).
3. Ferrofin keeps plugins out of your private network. Allow this one by setting this environment variable. If it already names other plugins, add this one to them.

   ```
   FERROFIN_WASM_PRIVATE_HTTP_ALLOW=5b0f6c1e-3d4a-4c57-9a52-7f1e2d9c8b30
   ```
4. Restart Ferrofin.

The plugin declares no internet addresses, so Ferrofin lets it reach nothing on the internet.

### Jellyfin 12.4

1. Build the plugin: `docker build -f jellyfin/Dockerfile --output dist/jellyfin .`
2. Copy the folder `dist/jellyfin/SlayarrRequests` to the folder `plugins` in Jellyfin's configuration folder (`/config/plugins` in the container).
3. Restart Jellyfin.

### Both

Open **Dashboard → Plugins → Slayarr Requests → Settings**, enter Slayarr's address and the request key, choose **Test connection** and **Save**. Then reload the web client.

The request key stays on the server: browsers talk to the plugin, and the plugin takes the user from the server's own sign-in. Slayarr gives each person an account at their first visit. There you can close it, or approve their requests automatically.

## Work on it

| Folder | What |
| --- | --- |
| `web/` | The page, its styles and the settings page, shared by both plugins |
| `ferrofin/` | The WebAssembly plugin, in Rust |
| `jellyfin/` | The .NET plugin |
| `testing/` | A household in Docker without internet: both servers, Slayarr, and a stand-in for TMDB |

`bash testing/run.sh ferrofin` and `bash testing/run.sh jellyfin` build a plugin, test it in a fresh server and leave that running to look at. Add `swap` to put only a new build into the running one. `bash testing/run.sh down` removes everything. The tests need a local Slayarr image, by default `slayarr-api:candidate`; name another in `SLAYARR_IMAGE`. `FERROFIN_IMAGE` chooses another Ferrofin.

Both plugins offer the same addresses, and `testing/plugin.test.mjs` runs against both. Raise the version in `ferrofin/Cargo.toml`, `jellyfin/SlayarrRequests.csproj` and `jellyfin/meta.json` together: browsers load a new page when it changes.

## Licence and credits

GPL-3.0-only, see [LICENSE](LICENSE). The Ferrofin plugin follows the [Ferrofin plugin template](https://github.com/mangoleaf/ferrofin-plugin-template), whose `build.rs` it uses under the [MIT licence](ferrofin/LICENSE-template). `ferrofin/wit/ferrofin-plugin.wit` is Ferrofin's plugin interface.

This product uses the TMDB API but is not endorsed or certified by TMDB.
