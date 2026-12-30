# commuter-interactive

A 3D map of Jakarta's KRL Commuterline built with Three.js. It shows the rail network, trains whose positions are simulated from the published timetable, station details, and a sky driven by the current Jakarta weather.

## Features

- **3D rail map** of the Commuterline lines, stations, roads and landmarks (`app/src/map.ts`, `roads.ts`, `landmarks.ts`).
- **OpenStreetMap buildings.** Building footprints from OSM are baked into a binary file (`app/public/data/buildings.bin`) and rendered in the scene.
- **Physically based materials** (`MeshStandardMaterial`) on trains, stations and scenery, with sun/moon lighting and shadows (`app/src/sky.ts`).
- **Schedule simulation.** Train positions are interpolated from per-line timetables on a sim clock in WIB (UTC+7). Time can be set and sped up through URL parameters.
- **Station info:** tenants, facilities and delay news.
- **Routing** between stations (`app/src/routing.ts`).
- **Live weather** from Open-Meteo affects the sky.

## Requirements

- [Bun](https://bun.sh) for the app.
- Python 3 for the data scripts. `ijson` is only needed to rebuild buildings from a raw OSM dump.
- Docker, optional, for the production image.

## Run locally

Baked data is committed in `app/public/data/`, so the app runs without fetching anything.

```bash
cd app
bun install
bun run dev
```

Open the printed URL. The dev server binds `0.0.0.0` (Vite default port 5173), so a phone on the same network can use `http://<lan-ip>:5173`.

URL parameters (see `app/src/main.ts`): `t=HH:MM` sets the sim clock, `speed=N` fast-forwards, and `station`, `train`, `line`, `from`, `to` deep-link into the UI.

## Refresh data

```bash
pip install ijson
python3 scripts/fetch_data.py                 # fetch and rebuild app/public/data/*
python3 scripts/fetch_data.py --offline       # rebuild only from the cache in data/raw/
python3 scripts/fetch_data.py --skip-buildings
```

Raw responses are cached in `data/raw/`, which is git-ignored. The first refresh needs network access, and the OSM building dump is large (the script notes about 600 MB).

## Checks

```bash
python3 scripts/test_parse_schedules.py
cd app && bun run test && bun run typecheck && bun run build
```

## Docker

```bash
docker compose up -d --build
```

A multi-stage build compiles the app with Bun and serves `dist/` from nginx. The site is on `http://localhost:8870`, and `/health` returns `ok`.

## Data sources and attribution

- Map data: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, available under the [Open Database License (ODbL)](https://opendatacommons.org/licenses/odbl/). Fetched through Overpass and Nominatim.
- Schedules and stations: [api.comuline.com](https://api.comuline.com), which mirrors KAI Commuter's GAPEKA timetable.
- Delay news: detik.com search results.
- Weather: [Open-Meteo](https://open-meteo.com).

This is an unofficial project and is not affiliated with KAI Commuter.

## License

[MIT](LICENSE). Copyright (c) 2026 Muhammad Nur Ichsan. OpenStreetMap-derived data keeps its ODbL terms.
