Fenceline (formerly Hunting Hub): a Windows desktop app (Electron + React + Vite + MapLibre) for mapping hunting property. The phone field page (`field.html`, `src/field`) shares `src/types` and `src/lib`. The website (`home.html` + the field page) is published to GitHub Pages by `.github/workflows/pages.yml`; tagged releases build the installer (`release.yml`).

## Rules

- Everything must be free: no paid APIs, no services that need a card. Map data comes from public USGS services (basemap.nationalmap.gov, elevation.nationalmap.gov, and imagery.nationalmap.gov for close-up NAIP aerials past zoom 15). The one exception, OK'd by the owner: **Esri photos** (Esri World Imagery, server.arcgisonline.com), a with-signal map choice only. Esri's terms don't allow keeping its tiles, so it loads straight from Esri (never through `retry://` or the desktop tile cache) and is never in offline downloads or posters. In Missouri, the state's free 6 inch aerials (MSDIS, stateimagery.msdis.missouri.edu) come only through a property's offline download; the map shows them from saved tiles (`saved://` in `src/map/layers.ts`) and never fetches them while browsing.
- The USGS elevation (lidar) server often answers 502/504. All USGS tiles go through the `retry://` protocol in `src/map/layers.ts` (3D terrain uses `retry-dem://`, the same retries plus re-coding the float elevation TIFF in `src/map/terrain.ts`); keep it that way. Keep those in-protocol retries short: MapLibre loads a limited number of images at once, saved tiles included, so a tile waiting on a busy server holds up tiles already on disk. Failed tiles are tried again later by `retryFailedTiles`.
- Data lives in `Documents\Hunting Hub\hub-data.json`, written by `electron/main.cjs` (temp file + rename, previous copy kept as `.bak`). In a plain browser it falls back to localStorage, which is for development only.
- Records use UUID ids, `createdAt`/`updatedAt`, and soft deletes (`deletedAt`) so they can sync with the phone site later. Never hard-delete records.
- Map images (overlays) are files in `Documents\Hunting Hub\images`, written and read through the `hub:saveImage`/`hub:loadImage` IPC handlers, which only accept plain file names. In a plain browser they go to IndexedDB. Their placement is computed from control points in `src/lib/georef.ts`.
- Camp sync (phone hunts and GPS pins to the hub, stands to the phones) runs on Firebase's free Spark plan with anonymous sign-in: `src/lib/camp.ts`, config in `src/lib/firebaseConfig.ts`, access rules in `firestore.rules` (pasted into the Firebase console). Hunters, on the phone page, get hunts, pins, stands, walks and notes, plus food plot names (no shapes) and a packed, read-only copy of the Action Board (`boardText`, `packCampBoard` in `src/lib/actionBoard.ts`, capped at `MAX_CAMP_BOARD_CHARS`) on the camp document. They send notes for the board and check cards off with a note whose `done` names the card; the hub applies it through the board's own change path (`changeCard`). The full board stays in partners' `shared` collection.
- Partners are the hubs running a camp: the one that started it and any approved by a partner. They share the map, plans, logs and board in the camp's `shared` collection, which only partners can read (`src/lib/partnerSync.ts`, `src/data/usePartnerSync.ts`). Each record is packed as text, because Firestore can't hold nested arrays. Everything saves locally first and only changes move; the newest change to a record wins. Trail camera photos and tags and map images never go there; camera pins do. Keep the free limits in mind: don't add anything that reads or writes per photo.
- The family's Tempest weather station (`electron/tempest.cjs`, the Weather tab) uses Tempest's free personal-use API with a token the owner pastes in. The token is encrypted with `safeStorage` in userData and never goes to the renderer, `hub-data.json`, backups, camp sync, logs or error messages. Hourly readings are saved in `Documents\Hunting Hub\weather`. Tempest asks for credit wherever its data shows. A partner's hub puts the newest reading and the last 24 hours on the camp document for the phones (`weatherText`, `campWeatherToSend` in `src/lib/station.ts`), at most once every 15 minutes between all hubs, because each write resends that document to every open phone. Phones can also read the station with no hub running, through `cloudflare/weather-worker.js`, which the owner pastes into a free Cloudflare Worker that holds the token as a secret; its address is `weatherUrl` on the camp document (`src/lib/stationFeed.ts`, `src/field/useStationFeed.ts`). It must never return the token or the station's location (the hub's `weatherText` has it only rounded to about half a mile, `near`, so phones can ask Open-Meteo for the same place), and must do little work per request (10 ms on the free plan), so the phone does the sums with `electron/tempestHours.mjs`, shared with the desktop side. The views are shared too (`src/components/StationViews.tsx`, `src/components/StationCompare.tsx`, `src/station.css`). `src/lib/stationCompare.ts` lines the station's hours up with Open-Meteo's (called the public weather on screen, always with where its numbers are for) and corrects the forecast's temperature and rain for the deer activity score; the station's wind never drives stand picks (it reads far lighter than the forecast and often from another direction). `src/lib/usualWeather.ts` averages the same dates over the last ten years of Open-Meteo's history, fetched about once a week and kept in localStorage.
- Updates: on startup the hub asks the GitHub releases API for the newest version (`hub:checkForUpdate` in `electron/main.cjs`) and shows a banner. Download and install run inside the hub through `electron-updater`, which reads `latest.yml` from the release (`release.yml` attaches it with the installer and blockmap) and verifies the download. The app is unsigned, so GitHub account access controls what the family installs. A dev window opens the browser instead.
- The renderer has no Node access. Add new desktop abilities as small IPC handlers in `electron/main.cjs` exposed through `electron/preload.cjs`.
- Map labels and pins are HTML markers (no glyph/font server needed). Update their classes with `classList`, never `className`, because maplibre adds its own positioning classes.
- The old name stays in places existing data and updates depend on: `productName` and `appId` in `package.json` (`productName` sets the userData folder holding the detector model and tile cache), the `Documents\Hunting Hub` and `Hunting Hub Photos` folders, file `kind` values, storage keys, the Firebase project and the installer file name. Don't rename these without a migration.
- Don't scrape the county GIS or onX.
- Offline map downloads stay property-sized. Poster exports (`src/map/poster.ts`) draw from the same tiles on a 2D canvas and are capped at `MAX_POSTER_TILES`; Missouri photos there are saved tiles only.
- Don't default the photo library to OneDrive.
- Never bundle or commit the MegaDetector `.onnx` model (AGPL). Each PC downloads it once.
- In-app updates work through the GitHub download route (0.7.0 to 0.8.0 confirmed on a real PC).

## Working with the owner

- Ask before installing or downloading anything. The owner makes system, driver and registry changes themselves.
- Commit only when asked, with the email `291184756+jappelbaum99-cmyk@users.noreply.github.com`.

## Commands

```bash
npm run dev        # desktop window with live reload
npm run dev:web    # same UI in a normal browser at http://localhost:5173
npm start          # production build, then open it in Electron
npm run typecheck  # tsc --noEmit
npm run dist       # Windows installer in release/
npm run build:site # website (home page + phone page) in site-dist/
npm run icon       # remake the app and iPhone icons from public/logo.svg
```

Run the typecheck before declaring a task done.
