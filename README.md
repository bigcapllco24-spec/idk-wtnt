# idk∗wtnt

Music, art, tees and other things from my desk. A photo of the desk at night is the home page; each object opens a room.

- **Site:** `public/` (plain HTML, CSS and JS, no build step)
- **Server:** `functions/` (Cloudflare Pages Functions)
- **Files** (music, photos, videos) live in Cloudflare **R2**; **views, likes and guestbook** in Cloudflare **D1**.
- **Dashboard:** go to `/admin` on the live site and log in with your admin password: stats (visitors, page views, plays, likes, rooms, sources, countries, devices), uploads, library and guestbook.
- Stats are daily totals in D1 (`stats` table). Days roll over at midnight India time (`TZ_OFFSET_MINUTES`, default 330). Bots and the owner's own browser (after logging in) aren't counted.

## Cloudflare setup (one time)

1. **Storage:** Cloudflare dashboard → **R2 Object Storage** → **Create bucket** → name it `idk-wtnt-media`.
2. **Database:** **Storage & Databases → D1** → **Create database** → name it `idk-wtnt-db`. Tables are created automatically on first use.
3. **Site:** **Workers & Pages → Create → Pages → Connect to Git** → pick this repo.
   - Framework preset: **None**
   - Build command: *(leave empty)*
   - Build output directory: `public`
   - Click **Save and Deploy**.
4. **Connect storage and database to the site:** open the Pages project → **Settings → Bindings → Add**:
   - **R2 bucket:** variable name `MEDIA` → bucket `idk-wtnt-media`
   - **D1 database:** variable name `DB` → database `idk-wtnt-db`
5. **Admin password:** **Settings → Variables and Secrets → Add** → type **Secret**, name `ADMIN_PASSWORD`, value = a long password only you know.
6. **Redeploy:** **Deployments** → on the latest one, **⋯ → Retry deployment** (bindings apply to new deployments).

Visit `https://<project>.pages.dev/admin`, log in, upload.

## Security

- **Login:** the password is only sent to `/api/login`, which sets a sign-in cookie that page scripts can't read (12 hours, or 30 days with "remember"). The password is never stored in the browser. Changing `ADMIN_PASSWORD` signs every device out.
- **Wrong passwords:** 8 from one address (or 40 from anywhere) in 15 minutes locks the login for 15 minutes.
- **Visitor limits:** likes, views, visit counts and notes are limited per visitor per minute, and the whole site stops counting for the day after `DAILY_WRITE_BUDGET` writes (default 15000), so the free database quota can't be drained.
- **Guestbook:** no links, a hidden field that catches bots, 5 notes a day per visitor and 60 a day in total.
- **Files:** hidden items' files are only served to you. Uploaded web pages and SVGs are sandboxed. Uploads that never became an item are deleted after 7 days.
- **Headers:** `public/_headers` blocks other sites from framing this one.

## Limits on the free plan

Uploads are refused once stored files reach **9 GB** (set `STORAGE_LIMIT_GB` to change it, max 9.5), so storage never goes past R2's free 10 GB. The upload page shows a meter. Everything else on the free plan stops at its limit rather than billing.


- R2: 10 GB of files, free bandwidth.
- D1: 5 M rows read / 100 K rows written per day.
- Functions: 100 K requests per day.
- Big files upload in 20 MB pieces, so music videos of any size work. Upload web-ready MP4 (H.264) for video and MP3/M4A for music; files are not converted.

## Spotify (optional)

Visitors see your chosen playlists on the laptop screen. Clicking one puts Spotify's own player on the monitor: full songs if they're logged into Spotify in that browser, otherwise 30-second previews, plus an "Open in Spotify" button. You (logged into /admin on the same device) also get a "My library" tab on the laptop that plays your playlists, liked songs and recently played through the site's own player. That part needs Spotify Premium.

1. At developer.spotify.com/dashboard, create an app. Redirect URI: `https://idk-wtnt.pages.dev/admin/spotify.html`. Tick Web API and Web Playback SDK.
2. Copy the app's Client ID. In Cloudflare Pages > idk-wtnt > Settings > Variables, add `SPOTIFY_CLIENT_ID` (plain text is fine, it isn't secret). Redeploy.
3. In /admin, click Connect Spotify and choose what visitors see.

Spotify keeps new apps in development mode: only you (the app owner) can log in through the site, which is all this needs. Visitors never log in here; they log in on Spotify's own player.

## The laptop (idk∗os) and games

Clicking the laptop opens a small desktop: Spotify, your tracks, and games from Capcade.
The games list is `public/apps/apps.json`. A game with no `entry` links to playcapcade.com.

When the Capcade team sends a build of a game (a folder or a .zip whose `index.html` starts the game):

    scripts/import-game.sh sky-rush ~/Downloads/sky-rush.zip

That copies it to `public/apps/sky-rush/`, points the game at it, and picks up `art/tile.jpg` and `art/hero.jpg` if the build has them. Commit and push, and it plays on the monitor. Send a newer build the same way: it replaces the old copy.

Ask the team for a build that runs on its own: Capcade games talk to the Capcade site (tickets, stats, ads) through `bcg.js`, which isn't on this site. Files must be under 25 MB each. This repo is public, so anything put in `public/apps/` can be read by anyone.

## Run locally

```
npm install
npm run dev        # http://localhost:8788, admin password: localpass
```

## Wardrobe (3D clothes)

The Wardrobe room shows clothes as 3D models with three.js. The viewer's source is `src/wardrobe.js`; the site loads the bundled `public/wardrobe.js` only when the room opens. Rebuild it after editing:

```
npm i three esbuild
npx esbuild src/wardrobe.js --bundle --minify --format=esm --outfile=public/wardrobe.js
```

Pieces are listed in `WARDROBE` in `public/index.html`, with their models in `public/models/` (`.glb`, meshopt-compressed with `gltf-transform optimize --compress meshopt --prune-attributes false`). A `.glb` uploaded in the dashboard as a tee is added to the rack automatically. The poncho was exported from `canvas_coat.blend` at frame 50 of its cloth simulation, garment only.

## 3D speed test

`/3d-test.html` times the wardrobe's 3D drawing in several set-ups (plain model, shading, the weave texture, full resolution, resolution switching, and the real viewer while you drag it) and writes a report to copy. Source `src/perf.js`; rebuild with `npx esbuild src/perf.js --bundle --minify --format=esm --outfile=public/3d-test.js`.

## idk∗world and the laptop skins

- `/world.html`: the home screen as a pencil-drawn three.js planet (source `src/world.js`, build `npx esbuild src/world.js --bundle --minify --format=esm --outfile=public/world.js`). One landmark per part of the work; click to fly in. Lamp on/off follows `?dark=1` or its own switch.
- The laptop's home has three skins after screens (cinema, ambient, quiet), a settings sheet (gear, or "settings" in the dock/menu) and a screensaver (S, or after the time set in settings).

**Screens (Dec 2026):** idk∗world lives on the monitor (`#monWorld`, iframe `world.html?embed=1`) and is the monitor's default. The switch at the top of the monitor (`#mwBar`) flips between Planet, Visualizer and Album art once something is playing; on the desk view with music playing the monitor shows the visualizer, and zooming in brings the planet back (`monSync()`). The laptop is fixed on the WIP page (`.lap-wip`, `sk.skin = 'wip'`); the old laptop skins are still in the code but not reachable.
