#!/usr/bin/env python3
"""Self-check for parse_schedules: WIB shift, midnight rollover, snapshot mixing."""
import json
import tempfile
from pathlib import Path
from unittest.mock import patch

import fetch_data


def row(train, dep, arr=None, dest=None, line="COMMUTER LINE BOGOR", updated="2025-03-30"):
    return {
        "train_id": train,
        "line": line,
        "route": "A-B",
        "station_destination_id": dest,
        "departs_at": dep,
        "arrives_at": arr or dep,
        "updated_at": updated,
    }


def run():
    with tempfile.TemporaryDirectory() as tmp:
        raw = Path(tmp)
        # T1 normal: 01:00 UTC clock face = 08:00 WIB, stops 5 min apart + terminal arrival via arrives_at.
        # T2 true WIB midnight: 16:55 -> 17:05 UTC same date = 23:55 -> 00:05 WIB next day.
        # T2b UTC midnight / 07:00 WIB rush hour: 23:55 -> 00:05 next UTC day = 06:55 -> 07:05 WIB.
        # T3 mixed months with stale placeholder: old-month 17:00+00 (00:00 WIB) dropped, newest kept.
        # T3b mixed months with valid intermediate station (like Rangkasbitung CJT): kept intact!
        # T4 teleport: newest-month rows have 0-min and 240-min gaps -> rejected entirely.
        # T5 closed station KAT stripped from active train stops.
        # T6 closed KAT sharing minute with A must NOT drop the train (pre-stripped).
        # T7 daytime train with 17:00+00 (00:00 WIB) placeholder row keeps valid daytime stops.
        # T8 mixed-month Franken-train (>130 km/h) falls back to newest snapshot.
        # T9 BST train strips non-BST_STOPS pass-through stations (e.g. SUD, GGL).
        (raw / "sched-A.json").write_text(json.dumps({"data": [
            row("T1", "2025-03-30 01:00:00+00", arr="2025-03-30 01:10:00+00", dest="C"),
            row("T2", "2025-03-30 16:55:00+00"),
            row("T2b", "2025-03-29 23:55:00+00"),
            row("T3", "2024-11-12 17:00:00+00"),
            row("T3b", "2025-03-30 01:00:00+00"),
            row("T4", "2025-03-30 10:00:00+00"),
            row("T5", "2025-03-30 02:00:00+00"),
            row("T6", "2025-03-30 03:00:00+00"),
            row("T7", "2025-03-30 03:00:00+00"),
            row("T8", "2025-03-30 04:00:00+00"),
        ]}))
        (raw / "sched-B.json").write_text(json.dumps({"data": [
            row("T1", "2025-03-30 01:05:00+00", arr="2025-03-30 01:10:00+00", dest="C"),
            row("T2", "2025-03-30 17:05:00+00"),
            row("T2b", "2025-03-30 00:05:00+00"),
            row("T3", "2025-03-30 01:10:00+00"),
            row("T3b", "2024-11-12 01:05:00+00"),
            row("T4", "2025-03-30 10:00:00+00"),
            row("T5", "2025-03-30 02:08:00+00"),
            row("T6", "2025-03-30 03:05:00+00"),
            row("T7", "2025-03-30 03:05:00+00"),
            row("T8", "2025-03-30 04:10:00+00"),
        ]}))
        (raw / "sched-C.json").write_text(json.dumps({"data": [
            row("T3", "2025-03-30 01:20:00+00"),
            row("T3b", "2025-03-30 01:10:00+00"),
            row("T4", "2025-03-30 14:00:00+00"),
            row("T7", "2025-03-30 17:00:00+00"),
        ]}))
        (raw / "sched-D.json").write_text(json.dumps({"data": [
            row("T8", "2024-11-12 04:01:00+00"),
        ]}))
        (raw / "sched-KAT.json").write_text(json.dumps({"data": [
            row("T5", "2025-03-30 02:04:00+00"),
            row("T6", "2025-03-30 03:00:00+00"),
        ]}))
        (raw / "sched-MRI.json").write_text(json.dumps({"data": [
            row("T9", "2025-03-30 01:00:00+00", arr="2025-03-30 01:30:00+00", dest="BST", line="COMMUTER LINE BST"),
        ]}))
        (raw / "sched-SUD.json").write_text(json.dumps({"data": [
            row("T9", "2025-03-30 01:04:00+00", arr="2025-03-30 01:30:00+00", dest="BST", line="COMMUTER LINE BST"),
        ]}))
        (raw / "sched-SUDB.json").write_text(json.dumps({"data": [
            row("T9", "2025-03-30 01:07:00+00", arr="2025-03-30 01:30:00+00", dest="BST", line="COMMUTER LINE BST"),
        ]}))
        krl = [{"id": sid} for sid in ("A", "B", "C", "D", "KAT", "MRI", "SUD", "SUDB")]
        st_coords = {
            "A": [-6.20, 106.80],
            "B": [-6.21, 106.80],
            "C": [-6.22, 106.80],
            "D": [-6.50, 106.80],
        }
        with patch.object(fetch_data, "RAW", raw):
            trains = fetch_data.parse_schedules(krl, st_coords)

    assert trains["T1"]["stops"] == [
        {"st": "A", "min": 480}, {"st": "B", "min": 485}, {"st": "C", "min": 490}
    ], trains["T1"]
    assert trains["T2"]["stops"] == [{"st": "A", "min": 1435}, {"st": "B", "min": 1445}], trains["T2"]
    assert trains["T2b"]["stops"] == [{"st": "A", "min": 415}, {"st": "B", "min": 425}], trains["T2b"]
    assert trains["T3"]["stops"] == [{"st": "B", "min": 490}, {"st": "C", "min": 500}], trains["T3"]
    assert trains["T3b"]["stops"] == [
        {"st": "A", "min": 480}, {"st": "B", "min": 485}, {"st": "C", "min": 490}
    ], trains["T3b"]
    assert "T4" not in trains, trains.get("T4")
    assert trains["T5"]["stops"] == [{"st": "A", "min": 540}, {"st": "B", "min": 548}], trains["T5"]
    assert trains["T6"]["stops"] == [{"st": "A", "min": 600}, {"st": "B", "min": 605}], trains["T6"]
    assert trains["T7"]["stops"] == [{"st": "A", "min": 600}, {"st": "B", "min": 605}], trains["T7"]
    # T8 C is ~33 km from A in 1 min (>130 km/h), so mixed-month rejected -> newest snapshot [A, B]
    assert trains["T8"]["stops"] == [{"st": "A", "min": 660}, {"st": "B", "min": 670}], trains["T8"]
    # T9 BST strips SUD pass-through and keeps MRI -> SUDB -> BST
    assert [s["st"] for s in trains["T9"]["stops"]] == ["MRI", "SUDB", "BST"], trains["T9"]
    print("test_parse_schedules: all assertions passed")


if __name__ == "__main__":
    run()