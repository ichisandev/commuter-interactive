# commuter-interactive

3D map of Jakarta's KRL Commuterline: all lines, schedule-simulated live train
positions, station info (tenants, facilities, delay news), day/night sky driven
by live Jakarta weather, real OSM building footprints.

## Run

```bash
pip install ijson            # once; streams the large OSM building dump
python3 scripts/fetch_data.py  # refresh data (cached in data/raw, works offline)
cd app && bun install && bun run dev
```

Open the printed URL. `?t=HH:MM` sets the sim clock, `?speed=N` fast-forwards.
Phone access: dev server binds 0.0.0.0, use `http://<lan-ip>:5173`.

## Checks

```bash
python3 scripts/test_parse_schedules.py
cd app && bun scripts/check-trains.mjs && bun run typecheck && bun run build
```

Data sources: api.comuline.com (mirror of KAI Commuter GAPEKA), OpenStreetMap
(Overpass/Nominatim), detik.com search (delay news), Open-Meteo (weather).