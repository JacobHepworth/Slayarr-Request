# Slayarr Requests

Adds a **Requests** tab to Ferrofin and Jellyfin. People search for movies and shows there, ask Slayarr for them and follow what happens. You decide about the requests in Slayarr.

- Ask for a movie, or for single seasons of a show, with a note.
- See what is requested, wanted, partly available or in the library, and read the administrator's reply.
- Follow a download or an upgrade with a progress bar, the time left, the size, and whether it is waiting, paused or almost ready. What is not out yet says when it is expected.
- See on every cover whether a title is released, in cinemas or still to come. Once somebody asks for it, it also says from when it can be downloaded.
- Open what is in the library straight from its card, its request or its description.
- Withdraw a request that is still waiting.
- Report a broken file or ask for better quality, from the Requests tab or from the page of a movie, show, season or episode. With Slayarr 0.7.15, this also works for titles that Slayarr does not have yet: it adds them when the request is approved.

It uses the web client's own styles, so it follows the chosen theme, and it works in the modern and the older layout and on phones. Apps that do not show the web client, such as those for TVs, have no Requests tab.

## Screenshots

![The Requests tab with a person's own requests and the trending titles](docs/screenshots/requests.jpg)

| | |
| --- | --- |
| ![Trending titles, each with how far it is](docs/screenshots/trending.jpg) | ![Asking for Cosmos Laundromat with a note](docs/screenshots/title.jpg) |
| Every title shows how far it is | Ask for a movie, with a note |
| ![The list of a person's requests with replies](docs/screenshots/mine.jpg) | <img src="docs/screenshots/phone.jpg" width="49%" alt="The Requests tab on a phone"> <img src="docs/screenshots/phone-show.jpg" width="49%" alt="Choosing seasons of a show on a phone"> |
| Follow requests and read replies | On a phone, and choosing seasons |

The titles are the open movies of the Blender Foundation and Blender Studio, with their own posters ([credits](docs/screenshots/CREDITS.md)). Requests, notes and the library are made up.

## Where answers come from

1. **This server's library.** Search looks here first, and pictures of titles you own come from here.
2. **Slayarr's database**, for everything Slayarr already follows, and for requests.
3. **TMDB, through Slayarr**, only when nothing local matches, when somebody presses *Search all movies and shows*, or to show the lists of trending and popular titles, each when it scrolls into view, and titles that are not in Slayarr. The plugin remembers these answers for an hour in memory, so a title that somebody else asked for in Slayarr itself can show its old status that long. Your own requests are up to date within a minute, and opening a title asks Slayarr's database again. Browsers keep posters for a week.

When the limit for lookups at TMDB is reached, the page says so and how long to wait. With Slayarr 0.7.15, you can also limit how many movies and seasons each person may ask for, and how many lookups at TMDB they may cause in an hour: in Slayarr under **Requests → Request Settings**, or for one person under **Users**.

A film can be downloaded from the day it can be bought or streamed, or 90 days after it came to cinemas if TMDB knows no such day. This is then marked as probable. Lists only know the first day of a film, so one of the last three months is a *New release* there until you open it. In Slayarr under **Requests → Request Settings**, *When it comes out* decides, for movies and for series, whether Slayarr downloads approved titles at their release or an administrator starts the download. The page tells people which of the two it is.

Without TMDB, the library, requests and reports keep working.

## Install

You need a Slayarr with the request API. Progress in percent needs Slayarr 0.7.14, limits for each person need 0.7.15, and the time left, the size and the days when something comes out need 0.7.21. Whether titles are released, and when they can be downloaded, needs 0.7.26. In Slayarr, open **Requests**, then **Request Settings**, and choose **Generate Request Key**. Until the plugin has this key, only administrators see the tab, and it says what is missing.

### Ferrofin 1.6.0 or 1.6.3

1. In the dashboard, open **Plugins → Repositories** and add this address:

   ```
   https://raw.githubusercontent.com/JacobHepworth/Slayarr-Request/manifests/ferrofin.json
   ```
2. Install **Slayarr Requests** from the catalogue.
3. Ferrofin keeps plugins out of your private network. Allow this one by setting this environment variable. If it already names other plugins, add this one to them.

   ```
   FERROFIN_WASM_PRIVATE_HTTP_ALLOW=5b0f6c1e-3d4a-4c57-9a52-7f1e2d9c8b30
   ```
4. Restart Ferrofin.

The plugin declares no internet addresses, so Ferrofin lets it reach nothing on the internet.

To install by hand, put the `.wasm` file of the [latest release](https://github.com/JacobHepworth/Slayarr-Request/releases/latest) in the folder `plugins` in Ferrofin's data folder (`/data/plugins` in the container) instead of steps 1 and 2.

### Jellyfin 12.4

1. In the dashboard, open **Plugins → Repositories** and add this address:

   ```
   https://raw.githubusercontent.com/JacobHepworth/Slayarr-Request/manifests/jellyfin.json
   ```
2. Install **Slayarr Requests** from the catalogue.
3. Restart Jellyfin.

To install by hand, unpack the `.zip` file of the [latest release](https://github.com/JacobHepworth/Slayarr-Request/releases/latest) into a new folder `plugins/SlayarrRequests` in Jellyfin's configuration folder (`/config/plugins/SlayarrRequests` in the container) and restart.

### Both

Open **Dashboard → Plugins → Slayarr Requests → Settings**, enter Slayarr's address and the request key, choose **Test connection** and **Save**. Then reload the web client.

The request key stays on the server: browsers talk to the plugin, and the plugin takes the user from the server's own sign-in. Slayarr gives each person an account at their first visit. There you can close it, or approve their requests automatically.

## Work on it

| Folder | What |
| --- | --- |
| `web/` | The page, its styles and the settings page, shared by both plugins |
| `ferrofin/` | The WebAssembly plugin, in Rust |
| `jellyfin/` | The .NET plugin |
| `release/` | What the release workflow uses to fill the plugin catalogues |
| `testing/` | A household in Docker without internet: both servers, Slayarr, and a stand-in for TMDB |

`bash testing/run.sh ferrofin` and `bash testing/run.sh jellyfin` build a plugin, test it in a fresh server and leave that running to look at. Add `swap` to put only a new build into the running one. `bash testing/run.sh down` removes everything. The tests need a local Slayarr image, by default `slayarr-api:candidate`; name another in `SLAYARR_IMAGE`. `FERROFIN_IMAGE` chooses another Ferrofin.

Both plugins offer the same addresses, and `testing/plugin.test.mjs` runs against both. Raise the version in `ferrofin/Cargo.toml`, `jellyfin/SlayarrRequests.csproj` and `jellyfin/meta.json` together: browsers load a new page when it changes.

To build a plugin alone, run `docker build -f ferrofin/Dockerfile --output dist/ferrofin .` or `docker build -f jellyfin/Dockerfile --output dist/jellyfin .`.

To publish a version, raise it as above, describe it in `changelog` in `jellyfin/meta.json`, commit, and push a tag such as `v1.2.3`. GitHub then builds both plugins, publishes the release and adds it to the catalogues on the branch `manifests`.

## Licence and credits

GPL-3.0-only, see [LICENSE](LICENSE). The Ferrofin plugin follows the [Ferrofin plugin template](https://github.com/mangoleaf/ferrofin-plugin-template), whose `build.rs` it uses under the [MIT licence](ferrofin/LICENSE-template). `ferrofin/wit/ferrofin-plugin.wit` is Ferrofin's plugin interface.

The posters in the screenshots are © Blender Foundation and Blender Studio, under Creative Commons Attribution, see [their credits](docs/screenshots/CREDITS.md).

This product uses the TMDB API but is not endorsed or certified by TMDB.
