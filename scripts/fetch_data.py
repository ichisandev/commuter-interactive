#!/usr/bin/env python3
"""Refresh KRL Commuterline data for the 3D map app.

Sources (all real):
- schedules/stations: comuline public API (daily replication of KAI Commuter's
  official GAPEKA schedule from commuterline.id, which is Cloudflare-walled)
- coordinates/tenants/facilities: OpenStreetMap (Overpass + cached raw dumps)
- delay news: detik.com search scrape (KCI's own news page is bot-walled)

Outputs app/public/data/{stations,schedules,news}.json. Raw responses cached in
data/raw/ so a refresh works offline against the last good fetch.
"""
import argparse
import json
import math
import re
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
OUT = ROOT / "app" / "public" / "data"
UA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) commuter-interactive/0.1"}
OFFLINE = False

# Closed stations kept only for track geometry (stripped from active train stops & lines[])
CLOSED = {"KAT": "Ditutup 1 Sep 2026, dialihkan ke Sudirman Baru (BNI City)"}

# KA Bandara Soekarno-Hatta (Basoetta) only boards/alights at these 5 stations;
# intermediate stations in LINE_SEGMENTS["bst"] are track geometry only.
BST_STOPS = {"MRI", "SUDB", "DU", "BPR", "BST"}
MAX_SPEED_KMH = 130.0

# KRL Jabodetabek lines we render (comuline line label -> our key/color)
LINES = {
    "COMMUTER LINE BOGOR": {"key": "bogor", "color": "#E30A16"},
    "COMMUTER LINE CIKARANG": {"key": "cikarang", "color": "#0084D8"},
    "COMMUTER LINE RANGKASBITUNG": {"key": "rangkasbitung", "color": "#00A651"},
    "COMMUTER LINE TANGERANG": {"key": "tangerang", "color": "#A855A0"},
    "COMMUTER LINE TANJUNG PRIOK": {"key": "tanjungpriok", "color": "#F26B9C"},
    "COMMUTER LINE TANJUNGPRIUK": {"key": "tanjungpriok", "color": "#F26B9C"},
    "COMMUTER LINE BST": {"key": "bst", "color": "#8A8D91"},  # airport branch, bonus
    "COMMUTERLINE MERAK": {"key": "merak", "color": "#F59E0B"},  # Rangkas-Merak local
}
NAME_ALIAS = {
    "jurang mangu": "jurangmangu",
    "univ. indonesia": "universitas indonesia",
    "univ. pancasila": "universitas pancasila",
    "bandara soekarno hatta": "bandara soekarno-hatta",
    "karet": "karet",
    "parung panjang": "parung panjang",
    "tanjung priok": "tanjung priuk",
}


def get(url, dest, timeout=40, data=None):
    """Fetch url to dest; on failure keep existing cache. Returns parsed bytes or None."""
    if OFFLINE:
        return dest.read_bytes() if dest.exists() else None
    req = urllib.request.Request(url, headers=UA, data=data)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            body = r.read()
        if dest.suffix == ".json":
            json.loads(body)  # reject HTML/Cloudflare/truncated error pages before clobbering cache
        tmp = dest.with_suffix(dest.suffix + ".tmp")
        tmp.write_bytes(body)
        tmp.replace(dest)
        return body
    except Exception as e:
        print(f"  ! {url}: {e}", file=sys.stderr)
        return dest.read_bytes() if dest.exists() else None


def jload(path):
    return json.loads(path.read_bytes()) if path.exists() else None


def fetch_stations_schedules():
    RAW.mkdir(parents=True, exist_ok=True)
    print("stations…")
    get("https://api.comuline.com/v1/station", RAW / "comuline-stations.json")
    raw_stations = jload(RAW / "comuline-stations.json")
    if not raw_stations or "data" not in raw_stations:
        raise RuntimeError("Missing or invalid data/raw/comuline-stations.json")
    stations = raw_stations["data"]
    krl = [s for s in stations
           if s["type"] == "KRL" and s["metadata"].get("origin", {}).get("daop") == 1]
    print(f"schedules… ({len(krl)} stations)")
    for i, s in enumerate(krl):
        f = RAW / f"sched-{s['id']}.json"
        if not OFFLINE and (not f.exists() or time.time() - f.stat().st_mtime > 86400):
            get(f"https://api.comuline.com/v1/schedule/{s['id']}", f)
            time.sleep(0.3)  # be polite to a free public API
        if (i + 1) % 20 == 0:
            print(f"  {i+1}/{len(krl)}")
    return krl


def osm_coords():
    coords = {}
    for fn in ("osm-stations-wide.json", "osm-stations.json", "osm-west.json"):
        d = jload(RAW / fn)
        if not d:
            continue
        for e in d["elements"]:
            n = e.get("tags", {}).get("name")
            if not n:
                continue
            lat = e.get("lat") or e.get("center", {}).get("lat")
            lon = e.get("lon") or e.get("center", {}).get("lon")
            coords.setdefault(n.lower(), [lat, lon])
    # geocoded fallbacks for stations OSM tags differently (Nominatim, cached)
    fallback = {
        "karet": [-6.2008624, 106.8160036],
        "parung panjang": [-6.3442588, 106.5699527],
        "sudirman": [-6.2025162, 106.8236386],
        "sudirman baru": [-6.20072, 106.81908],
        "tanjung priuk": [-6.1106914, 106.8814984],
        "merak": [-5.9301438, 105.9968426],  # Stasiun Merak (Nominatim)
    }
    for k, v in fallback.items():
        coords.setdefault(k, v)
    return coords


def osm_pois():
    d = jload(RAW / "osm-amenities.json")
    pois = []
    if d:
        for e in d["elements"]:
            t = e.get("tags", {})
            n = t.get("name")
            lat = e.get("lat") or e.get("center", {}).get("lat")
            lon = e.get("lon") or e.get("center", {}).get("lon")
            if n and lat is not None and lon is not None:
                pois.append({"name": n, "kind": t.get("amenity") or t.get("shop"),
                             "lat": lat, "lon": lon})
    return pois


def _parse_wib_minute(ts):
    """Convert comuline UTC clock-face timestamp to WIB operational minute-of-day.

    Operational day starts at 03:00 WIB (180 min); post-midnight stops 00:00..02:59
    map to 1440..1619 so overnight runs remain strictly monotonic regardless of
    which UTC calendar date comuline normalized the row onto.
    """
    if not ts or len(ts) < 16:
        return None
    try:
        hh = int(ts[11:13])
        mm = int(ts[14:16])
    except ValueError:
        return None
    wib = (hh * 60 + mm + 420) % 1440
    return wib + 1440 if wib < 180 else wib


def _hop_speed_kmh(sa, sb, dt_min):
    if dt_min <= 0 or not sa or not sb:
        return 0.0
    dist_km = math.hypot((sb[0] - sa[0]) * 111.32, (sb[1] - sa[1]) * 110.54)
    return dist_km / (dt_min / 60.0)


def _prune_midnight_placeholders(entries):
    """Drop 17:00+00 (min=1440 / 00:00 WIB) placeholder rows on daytime trains."""
    non_ph = [m for _, r in entries if (m := _parse_wib_minute(r.get("departs_at", ""))) is not None and m != 1440]
    if len(non_ph) >= 2 and all(m < 1380 or m > 1500 for m in non_ph):
        return [(sid, r) for sid, r in entries if _parse_wib_minute(r.get("departs_at", "")) != 1440]
    return entries


def _assemble_stops(entries, st_coords=None):
    """Build sorted stop list with row refs; validate 1..60 min gaps and <=130 km/h speed."""
    dedup = {}
    for sid, r in entries:
        m = _parse_wib_minute(r.get("departs_at", ""))
        if m is None:
            continue
        key = (sid, m)
        prev = dedup.get(key)
        if prev is None or (r.get("updated_at", ""), r.get("departs_at", "")) > (
            prev[1].get("updated_at", ""), prev[1].get("departs_at", "")
        ):
            dedup[key] = (sid, r, m)
    ordered = sorted(dedup.values(), key=lambda x: (x[2], x[0]))
    if len(ordered) < 2:
        return None
    for a, b in zip(ordered, ordered[1:]):
        dt = b[2] - a[2]
        if not (1 <= dt <= 60):
            return None
        if st_coords:
            sa, sb = st_coords.get(a[0]), st_coords.get(b[0])
            if sa and sb and _hop_speed_kmh(sa, sb, dt) > MAX_SPEED_KMH:
                return None
    return ordered


def parse_schedules(krl, st_coords=None):
    """Per-train ordered stops, minute-of-day WIB.

    comuline's sync stores KAI's WIB wall clock as if it were UTC, so UTC clock
    face + 7h = WIB. Some small stations were last synced in an earlier month
    than major stations; we keep all stations whose WIB times assemble into a
    valid monotonic, physically plausible (<=130 km/h) chain, falling back to
    the newest YYYY-MM snapshot when stale/mixed snapshots conflict.
    """
    rows = {}
    for s in krl:
        d = jload(RAW / f"sched-{s['id']}.json")
        if not d:
            continue
        for r in d["data"]:
            rows.setdefault(r["train_id"], []).append((s["id"], r))
    trains = {}
    for tid, raw_entries in rows.items():
        # Strip closed stations (e.g. Karet) BEFORE assembling so a closed-station
        # row sharing a minute with an adjacent open station never drops the train.
        entries = [(sid, r) for sid, r in raw_entries if sid not in CLOSED]
        entries = _prune_midnight_placeholders(entries)
        if len(entries) < 2:
            continue

        # Try assembling across all station snapshots first (preserves stations
        # synced in earlier months like CJT/DAR/TEJ/TGS on Rangkasbitung).
        ordered = _assemble_stops(entries, st_coords)
        if ordered is None:
            # Fall back to newest YYYY-MM snapshot to drop stale/conflicting rows.
            newest = max((r.get("departs_at", "")[:7] for _, r in entries), default="")
            ordered = _assemble_stops(
                [(sid, r) for sid, r in entries if r.get("departs_at", "")[:7] == newest],
                st_coords,
            )
        if not ordered:
            continue

        # Deterministically pick metadata from kept rows, preferring non-deadhead
        # lines and latest updated_at / departs_at.
        kept_rows = [r for _, r, _ in ordered]
        valid_line_rows = [r for r in kept_rows if r.get("line") in LINES]
        if not valid_line_rows:
            continue  # deadhead runs / other regions
        sample = max(
            valid_line_rows,
            key=lambda r: (r.get("updated_at", ""), r.get("departs_at", "")),
        )
        line = LINES[sample["line"]]

        stops = [{"st": sid, "min": m} for sid, _, m in ordered]
        dest = sample.get("station_destination_id") or stops[-1]["st"]

        # Comuline only lists departures, so trains lack a row at their terminus.
        # Append terminal arrival when last_row agrees on destination & speed is plausible.
        if dest and stops[-1]["st"] != dest and dest not in CLOSED:
            last_row = ordered[-1][1]
            last_row_dest = last_row.get("station_destination_id")
            if last_row_dest is None or last_row_dest == dest:
                arr_min = _parse_wib_minute(last_row.get("arrives_at", ""))
                if arr_min is not None and 1 <= arr_min - stops[-1]["min"] <= 60:
                    dt = arr_min - stops[-1]["min"]
                    speed_ok = True
                    if st_coords:
                        sa, sb = st_coords.get(stops[-1]["st"]), st_coords.get(dest)
                        if sa and sb and _hop_speed_kmh(sa, sb, dt) > MAX_SPEED_KMH:
                            speed_ok = False
                    if speed_ok:
                        stops.append({"st": dest, "min": arr_min})

        # KA Bandara (bst) only boards/alights at its 5 official stations;
        # strip pass-through timing rows for intermediate stations.
        if line["key"] == "bst":
            stops = [s for s in stops if s["st"] in BST_STOPS]

        if len(stops) < 2:
            continue

        # car count: KAI runs SF12 on Bogor/Cikarang mainline (Bogor platform
        # revamp Jul 2026), SF8 elsewhere, SF4 on the Merak local. Estimate
        # from line, not published per train.
        cars = {"bogor": 12, "cikarang": 12, "merak": 4}.get(line["key"], 8)
        trains[tid] = {
            "line": line["key"],
            "route": sample["route"],
            "origin": sample.get("station_origin_id") or stops[0]["st"],
            "dest": dest or stops[-1]["st"],
            "cars": cars,
            "stops": stops,
        }

    # Recover terminal stops where comuline set arrives_at == departs_at on the
    # penultimate station (e.g. 78 Tanjung Priok runs ending at AC/KPB) using
    # median observed hop duration across sibling trains on the same corridor.
    hop_samples = {}
    for tr in trains.values():
        st_list = tr["stops"]
        for a, b in zip(st_list, st_list[1:]):
            dt = b["min"] - a["min"]
            if 1 <= dt <= 30:
                hop_samples.setdefault((a["st"], b["st"]), []).append(dt)
    hop_medians = {}
    for pair, vals in hop_samples.items():
        vals.sort()
        hop_medians[pair] = vals[len(vals) // 2]

    for tr in trains.values():
        dest = tr.get("dest")
        last_stop = tr["stops"][-1]
        if not dest or last_stop["st"] == dest or dest in CLOSED:
            continue
        if tr["line"] == "bst" and dest not in BST_STOPS:
            continue
        dt = hop_medians.get((last_stop["st"], dest))
        if dt is None or not (1 <= dt <= 30):
            continue
        if st_coords:
            sa, sb = st_coords.get(last_stop["st"]), st_coords.get(dest)
            if sa and sb and _hop_speed_kmh(sa, sb, dt) > MAX_SPEED_KMH:
                continue
        tr["stops"].append({"st": dest, "min": last_stop["min"] + dt})

    return trains


def scrape_news():
    """detik.com search for KRL delay/disruption + station facility articles."""
    queries = {
        "delay": "KRL commuter line terlambat gangguan",
        "station": "fasilitas stasiun KRL commuter line",
    }
    items = []
    for kind, q in queries.items():
        url = "https://www.detik.com/search/searchall?" + urllib.parse.urlencode(
            {"query": q, "siteid": 2})
        body = get(url, RAW / f"detik-{kind}.html")
        if not body:
            continue
        html = body.decode("utf-8", "replace")
        # result blocks: <article class="list-content__item"> with h3.media__title
        for block in re.findall(r'<article class="list-content__item">(.*?)</article>',
                                html, re.S):
            tm = re.search(r'<h3 class="media__title">\s*<a href="([^"]+)"[^>]*>(.*?)</a>',
                           block, re.S)
            if not tm:
                continue
            href, title = tm[1], re.sub(r"<[^>]+>", "", tm[2]).strip()
            dm = (
                re.search(
                    r'<div class="media__date">.*?title="([^"]*\d{4}[^"]*)"',
                    block,
                    re.S,
                )
                or re.search(
                    r'title="([^"]*(?:\b\d{1,2}\s+\w+\s+\d{4}\b|\b\d{2}:\d{2}\s+WIB)[^"]*)"',
                    block,
                )
            )
            date_str = re.sub(r"\s+", " ", dm[1]).strip() if dm else None
            desc = re.search(r'<div class="media__desc">\s*(.*?)\s*</div>', block, re.S)
            summary = re.sub(r"<[^>]+>", "", desc[1]).strip() if desc else ""
            txt_l = f"{title} {summary}".lower()
            is_offtopic = (
                any(seg in href for seg in ("/properti/", "/pop/music/", "/entertainment/"))
                or any(w in txt_l for w in ("hunian", "perumahan", "paramount", "konser", "wristband", "avenged"))
            )
            if is_offtopic and not re.search(r"\b(krl|commuter|stasiun|kai|kereta)\b", txt_l):
                continue
            items.append({"title": title, "url": href,
                          "date": date_str,
                          "summary": summary,
                          "kind": kind})
        time.sleep(0.5)
    # dedupe by url, keep order
    seen, out = set(), []
    for it in items:
        if it["url"] not in seen and it["title"]:
            seen.add(it["url"])
            out.append(it)
    return out


def match_news_station(item, names, lines_out):
    """Station codes mentioned in headline/summary; line names (incl. KCI's
    color names) attach delay news to that line's stations when no specific
    station is named."""
    t = (item["title"] + " " + item.get("summary", "")).lower()
    extra_aliases = {**NAME_ALIAS, "bojong gede": "bojonggede", "bni city": "sudirman baru"}
    hits = set()
    for code, name in names.items():
        nl = name.lower()
        cands = {nl, extra_aliases.get(nl, nl)}
        for alias, target in extra_aliases.items():
            if target == nl:
                cands.add(alias)
        for cand in cands:
            if len(cand) >= 4 and re.search(r"\b" + re.escape(cand) + r"\b", t):
                hits.add(code)
                break
    # Line-wide delay keywords (attach to all stations on that line even if
    # endpoint station names like "Rangkasbitung-Tanah Abang" also matched).
    line_wide_words = {
        "bogor": ["red line", "lin bogor", "rute bogor", "bogor-jakarta", "jakarta-bogor"],
        "cikarang": ["blue line", "lin cikarang", "rute cikarang", "cikarang loop"],
        "rangkasbitung": ["green line", "lin rangkasbitung", "rute rangkasbitung", "rangkasbitung-tanah abang", "tanah abang-rangkasbitung"],
        "tangerang": ["brown line", "lin tangerang", "tangerang line", "rute tangerang"],
        "tanjungpriok": ["pink line", "lin tanjung priok", "rute tanjung priok"],
        "bst": ["ka bandara", "commuter line basoetta", "bandara soekarno"],
    }
    fallback_words = {
        "bogor": ["bogor"], "cikarang": ["cikarang"],
        "rangkasbitung": ["rangkasbitung"], "tangerang": ["tangerang"],
        "tanjungpriok": ["tanjung priok"], "bst": ["soekarno", "bandara"],
    }
    for key, words in line_wide_words.items():
        if key in lines_out and any(w in t for w in words):
            hits.update(lines_out[key]["stations"])
    if item.get("kind") == "delay" and not hits:
        for key, words in fallback_words.items():
            if key in lines_out and any(w in t for w in words):
                hits.update(lines_out[key]["stations"])
    return sorted(hits)


def bake_buildings(stations, lines_out):
    """OSM building footprints -> app/public/data/buildings.bin.

    Each building: oriented bounding box of its footprint baked to world
    meters [cx, cz, w, d, h, rot, r, g, b] (9x float32). Buildings inside the
    rail corridor (near any track segment or station) are dropped so trains
    and stations are never obstructed.
    """
    import math
    import struct
    import ijson  # raw dump is ~600 MB; stream it
    src = RAW / "osm-buildings.json"
    if not src.exists():
        print("  ! no building data", file=sys.stderr)
        return
    # corridor: sample points along every line segment + station centers
    pts = [(st["lat"], st["lon"]) for st in stations.values()]
    for line in lines_out.values():
        for ids in line.get("segments") or [line["stations"]]:
            for a, b in zip(ids, ids[1:]):
                sa, sb = stations.get(a), stations.get(b)
                if not sa or not sb:
                    continue
                n = max(2, int(math.hypot(sb["lat"] - sa["lat"], sb["lon"] - sa["lon"]) * 111000 / 250))
                for i in range(n + 1):
                    f = i / n
                    pts.append((sa["lat"] + (sb["lat"] - sa["lat"]) * f,
                                sa["lon"] + (sb["lon"] - sa["lon"]) * f))
    CORRIDOR = 320.0  # meters; station markers are <=400 radius, tracks elevated
    # spatial hash so the corridor test is O(1) per building, not O(points)
    CELL = 500.0
    grid = {}
    for la, lo in pts:
        gx, gz = int((lo - 106.82) * 110540 // CELL), int(-(la + 6.2) * 111320 // CELL)
        for dx in (-1, 0, 1):
            for dz in (-1, 0, 1):
                grid.setdefault((gx + dx, gz + dz), []).append((la, lo))
    def near_rail(lat, lon):
        x, z = (lon - 106.82) * 110540, -(lat + 6.2) * 111320
        for la, lo in grid.get((int(x // CELL), int(z // CELL)), ()):
            if math.hypot((lat - la) * 111320, (lon - lo) * 110540) < CORRIDOR:
                return True
        return False
    out = bytearray()
    count = 0
    try:
        fh = src.open("rb")
    except Exception as ex:
        print(f"  ! building open: {ex}", file=sys.stderr)
        return
    with fh:
        try:
            elements = ijson.items(fh, "elements.item", use_float=True)
        except Exception as ex:
            print(f"  ! building parse: {ex}", file=sys.stderr)
            return
        # dump may be truncated (download timeout); keep every complete element
        it = iter(elements)
        while True:
            try:
                e = next(it)
            except StopIteration:
                break
            except ijson.common.IncompleteJSONError:
                print("  ! building dump truncated; using complete elements", file=sys.stderr)
                break
            geom = e.get("geometry")
            if not geom or len(geom) < 3:
                continue
            t = e.get("tags", {})
            lat0 = sum(g["lat"] for g in geom) / len(geom)
            lon0 = sum(g["lon"] for g in geom) / len(geom)
            if near_rail(lat0, lon0):
                continue
            # height: explicit tag, else levels*3m, else by building type
            h = None
            for key in ("height", "building:height"):
                v = t.get(key, "")
                m = re.match(r"([\d.]+)", str(v))
                if m:
                    h = float(m[1])
                    break
            if h is None and t.get("building:levels"):
                try:
                    h = float(t["building:levels"]) * 3.2
                except ValueError:
                    pass
            if h is None:
                kind = t.get("building", "yes")
                h = {"apartments": 24, "office": 30, "commercial": 15, "retail": 8,
                     "hotel": 30, "hospital": 15, "university": 12}.get(kind, 7)
            h = max(4.0, min(h, 500.0))
            # thin small houses hard: software GL / phones can't draw 200k+ boxes
            if h < 20 and (e["id"] % 10) != 0:
                continue
            # world-space footprint
            xs = [(g["lon"] - 106.82) * 110540 for g in geom]
            zs = [-(g["lat"] + 6.2) * 111320 for g in geom]
            # principal axis via covariance of vertices -> oriented bbox
            cx, cz = sum(xs) / len(xs), sum(zs) / len(zs)
            sxx = sum((x - cx) ** 2 for x in xs)
            szz = sum((z - cz) ** 2 for z in zs)
            sxz = sum((x - cx) * (z - cz) for x, z in zip(xs, zs))
            rot = 0.5 * math.atan2(2 * sxz, sxx - szz)
            ca, sa = math.cos(rot), math.sin(rot)
            us = [(x - cx) * ca + (z - cz) * sa for x, z in zip(xs, zs)]
            vs = [-(x - cx) * sa + (z - cz) * ca for x, z in zip(xs, zs)]
            u_min, u_max = min(us), max(us)
            v_min, v_max = min(vs), max(vs)
            w, dd = u_max - u_min, v_max - v_min
            if w < 3 or dd < 3 or w > 600 or dd > 600:
                continue
            # Use true oriented bounding box center instead of raw vertex mean
            u_mid, v_mid = 0.5 * (u_min + u_max), 0.5 * (v_min + v_max)
            obx = cx + u_mid * ca - v_mid * sa
            obz = cz + u_mid * sa + v_mid * ca
            # architectural stone / concrete / slate-glass palette; deterministic per id
            if h < 18:
                PALETTE = [
                    (0.424, 0.408, 0.384),  # warm limestone
                    (0.455, 0.435, 0.408),  # muted concrete
                    (0.478, 0.459, 0.427),  # sandstone grey
                ]
            elif h < 65:
                PALETTE = [
                    (0.486, 0.502, 0.525),  # architectural concrete
                    (0.518, 0.533, 0.553),  # mid-rise slate
                    (0.549, 0.565, 0.584),  # light concrete
                ]
            else:
                PALETTE = [
                    (0.549, 0.588, 0.635),  # glass-stone tower
                    (0.592, 0.631, 0.675),  # cool slate tower
                    (0.635, 0.675, 0.714),  # pale steel-glass
                ]
            r, g, b = PALETTE[(e["id"] * 2654435761) % len(PALETTE)]
            out += struct.pack("<9f", obx, obz, w, dd, h, rot, r, g, b)
            count += 1
    (OUT / "buildings.bin").write_bytes(out)
    print(f"  buildings: {count} baked")


def build(skip_buildings=False):
    krl = fetch_stations_schedules()
    coords = osm_coords()
    pois = osm_pois()

    stations, names, st_coords = {}, {}, {}
    for s in krl:
        name = s["name"].lower()
        ll = coords.get(name) or coords.get(NAME_ALIAS.get(name, ""))
        if not ll:
            print(f"  ! no coords for {s['id']} {s['name']}", file=sys.stderr)
            continue
        display_name = "Sudirman Baru (BNI City)" if s["id"] == "SUDB" else s["name"].title()
        stations[s["id"]] = {"id": s["id"], "name": display_name,
                             "lat": ll[0], "lon": ll[1],
                             "tenants": [], "facilities": [], "news": []}
        names[s["id"]] = s["name"]
        st_coords[s["id"]] = ll

    trains = parse_schedules(krl, st_coords)
    news = scrape_news()

    # canonical geographic segments per line (derived from full-length KAI routes)
    LINE_SEGMENTS = {
        "bogor": [
            ["JAKK","JAY","MGB","SW","JUA","GDD","CKI","MRI","TEB","CW","DRN",
             "PSMB","PSM","TNT","LNA","UP","UI","POC","DPB","DP","CTA","BJD","CLT","BOO"],
            ["CTA","PDRG","CBN","NMO"],  # Nambo branch diverges at Citayam
        ],
        # loop verified against schedule adjacencies + Wikipedia Cikarang Loop:
        # Kota -> Kp Bandan -> Rajawali -> … -> Jatinegara -> Matraman -> Manggarai
        # -> Sudirman -> Sudirman Baru (BNI City) -> Tanah Abang -> Duri -> Angke
        # -> Kp Bandan -> … -> Jatinegara -> eastern branch.
        # Karet closed 1 Sep 2026 (passengers moved to BNI City); trains pass
        # through without stopping, so the track still runs via Karet's spot.
        "cikarang": [
            ["JAKK","KPB","RJW","KMO","PSE","GST","KMT","POK","JNG","MTR","MRI",
             "SUD","SUDB","KAT","THB","DU","AK","KPB"],
            ["JNG","KLD","BUA","KLDB","CUK","KRI","BKS","BKST","TB",
             "CIT","TLM","CKR"],
        ],
        "rangkasbitung": [["THB","PLM","KBY","PDJ","JMU","SDM","RU","SRP","CSK","CC","PRP",
                           "CJT","DAR","TEJ","TGS","CKY","MJ","CTR","RK"]],
        "tangerang": [["DU","GGL","PSG","TKO","BOI","RW","KDS","PI","BPR","TTI","TNG"]],
        "tanjungpriok": [["JAKK","KPB","AC","TPK"]],
        "bst": [["MRI","SUD","SUDB","KAT","THB","DU","GGL","PSG","TKO","BOI","RW","KDS",
                 "PI","BPR","BST"]],
        "merak": [["RK","JBU","CT","CKL","WLT","SG","KRA","TOJB","CLG","KEN","MER"]],
    }
    st_lines = {}
    for tid, tr in trains.items():
        for stop in tr["stops"]:
            st_lines.setdefault(stop["st"], set()).add(tr["line"])
    lines_out = {}
    labels = {"bogor": "Bogor Line", "cikarang": "Cikarang Line",
              "rangkasbitung": "Rangkasbitung Line", "tangerang": "Tangerang Line",
              "tanjungpriok": "Tanjung Priok Line", "bst": "Soekarno-Hatta Line",
              "merak": "Merak Local"}
    for key, raw_segs in LINE_SEGMENTS.items():
        # Include stations served by THIS line (plus geometry-only closed halts,
        # and intermediate stations on the canonical corridor that have coords).
        segs = [
            [sid for sid in seg if sid in stations and (key in st_lines.get(sid, ()) or sid in CLOSED or (key == "bst" and sid in st_lines))]
            for seg in raw_segs
        ]
        segs = [seg for seg in segs if seg]
        ids = list(dict.fromkeys(sid for seg in segs for sid in seg))
        if ids:
            color = next(v["color"] for v in LINES.values() if v["key"] == key)
            lines_out[key] = {
                "label": labels[key],
                "color": color,
                "stations": ids,
                "segments": segs,
            }
    # keep only stations on a rendered line and derive st["lines"] canonically
    on_line = {sid for l in lines_out.values() for sid in l["stations"]}
    stations = {sid: st for sid, st in stations.items() if sid in on_line}
    for sid, st in stations.items():
        st["lines"] = sorted(
            key for key, l in lines_out.items()
            if sid in l["stations"] and (key != "bst" or sid in BST_STOPS)
        )
    # Karet closed 1 Sep 2026, passengers diverted to Sudirman Baru (BNI City);
    # comuline's 2025-03 snapshot still lists it. Keep the point for track
    # geometry but mark it closed and hide its marker.
    for sid, note in CLOSED.items():
        if sid in stations:
            stations[sid]["closed"] = note
            stations[sid]["lines"] = []

    # tenants/facilities: OSM POIs within ~150 m of the station
    import math
    NOISE_POIS = ("planet ban", "sibersih")
    for p in pois:
        if any(bad in p["name"].lower() for bad in NOISE_POIS):
            continue
        best, bd = None, 1e9
        for sid, st in stations.items():
            d = math.hypot((p["lat"] - st["lat"]) * 111320,
                           (p["lon"] - st["lon"]) * 110540)
            if d < bd:
                best, bd = sid, d
        if best and bd <= 200:
            entry = {"name": p["name"], "kind": p["kind"], "dist_m": round(bd)}
            if p["kind"] in ("toilets", "atm", "bank", "pharmacy"):
                stations[best]["facilities"].append(entry)
            else:
                stations[best]["tenants"].append(entry)
    for st in stations.values():
        for bucket in ("tenants", "facilities"):
            st[bucket].sort(key=lambda x: x["dist_m"])
            deduped, seen_names = [], set()
            for entry in st[bucket]:
                key = entry["name"].strip().lower()
                if key not in seen_names:
                    seen_names.add(key)
                    deduped.append(entry)
            st[bucket] = deduped

    for n in news:
        for sid in match_news_station(n, names, lines_out):
            if sid in stations:
                stations[sid]["news"].append(n)

    OUT.mkdir(parents=True, exist_ok=True)
    meta = {"generated_at": datetime.now(timezone.utc).isoformat(),
            "schedule_source": "api.comuline.com (mirror of KAI Commuter GAPEKA)",
            "news_source": "detik.com search", "coords_source": "OpenStreetMap"}
    (OUT / "stations.json").write_text(json.dumps(
        {"meta": meta, "stations": stations}, ensure_ascii=False))
    (OUT / "schedules.json").write_text(json.dumps(
        {"meta": meta, "trains": trains}, ensure_ascii=False))
    (OUT / "news.json").write_text(json.dumps(
        {"meta": meta, "news": news}, ensure_ascii=False))
    (OUT / "lines.json").write_text(json.dumps(lines_out, ensure_ascii=False))
    # current Jakarta weather for the sky (Open-Meteo, no key needed)
    wx = get("https://api.open-meteo.com/v1/forecast?latitude=-6.2&longitude=106.82"
             "&current=temperature_2m,cloud_cover,precipitation,weather_code"
             "&timezone=Asia%2FJakarta", RAW / "weather.json")
    if wx:
        cur = json.loads(wx).get("current", {})
        (OUT / "weather.json").write_text(json.dumps(cur))
    # real building footprints -> binary [cx,cz,w,d,h,rot,r,g,b] float32
    if not skip_buildings:
        bake_buildings(stations, lines_out)
    n_stops = sum(len(t["stops"]) for t in trains.values())
    print(f"OK: {len(stations)} stations, {len(trains)} trains, "
          f"{n_stops} stops, {len(news)} news, {len(lines_out)} lines -> {OUT}")
    if not stations or not trains:
        sys.exit(1)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--offline", action="store_true", help="Rebuild strictly from data/raw/ cache")
    ap.add_argument("--skip-buildings", action="store_true", help="Skip re-baking buildings.bin")
    args = ap.parse_args()
    OFFLINE = args.offline
    build(skip_buildings=args.skip_buildings)