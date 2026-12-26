import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LANDMARKS } from './landmarks';
import { STATION_INTERMODAL } from './commuter-extras';

const DATA_DIR = join(import.meta.dir, '..', 'public', 'data');

const stationsFile = JSON.parse(readFileSync(join(DATA_DIR, 'stations.json'), 'utf8')) as {
  stations: Record<string, { id: string; name: string; lat: number; lon: number; lines: string[]; closed?: string }>;
};
const linesFile = JSON.parse(readFileSync(join(DATA_DIR, 'lines.json'), 'utf8')) as Record<
  string,
  { label: string; color: string; stations: string[]; segments: string[][] }
>;
const schedulesFile = JSON.parse(readFileSync(join(DATA_DIR, 'schedules.json'), 'utf8')) as {
  trains: Record<string, { line: string; dest: string; stops: { st: string; min: number }[] }>;
};

const stations = stationsFile.stations;
const lines = linesFile;
const trains = schedulesFile.trains;

const BST_STOPS = new Set(['MRI', 'SUDB', 'DU', 'BPR', 'BST']);

describe('generated dataset integrity', () => {
  it('has valid station references, coordinates, and canonical line tags', () => {
    expect(Object.keys(stations).length).toBeGreaterThanOrEqual(90);
    expect(Object.keys(lines).length).toBe(7);

    // Bogus TTI must not be in bst
    expect(lines.bst?.stations.includes('TTI')).toBe(false);

    // Closed KAT must have empty lines[]
    expect(stations.KAT?.closed).toBeTruthy();
    expect(stations.KAT?.lines).toEqual([]);

    // BST line tag restricted to the 5 official Basoetta stations
    for (const [id, st] of Object.entries(stations)) {
      expect(st.lat).toBeGreaterThan(-7.0);
      expect(st.lat).toBeLessThan(-5.5);
      expect(st.lon).toBeGreaterThan(105.5);
      expect(st.lon).toBeLessThan(107.5);
      if (st.lines.includes('bst')) {
        expect(BST_STOPS.has(id)).toBe(true);
      }
      for (const lineKey of st.lines) {
        expect(lines[lineKey]).toBeDefined();
      }
    }

    // All line segment station IDs exist in stations.json
    for (const line of Object.values(lines)) {
      for (const seg of line.segments) {
        for (const sid of seg) {
          expect(stations[sid]).toBeDefined();
        }
      }
    }
  });

  it('has physically plausible, monotonic train schedules with zero KAT or non-stop BST rows', () => {
    const trainList = Object.entries(trains);
    expect(trainList.length).toBeGreaterThanOrEqual(1950);

    let fastHops = 0;
    let katStops = 0;
    let badBstStops = 0;

    for (const [, tr] of trainList) {
      expect(lines[tr.line]).toBeDefined();
      expect(tr.stops.length).toBeGreaterThanOrEqual(2);
      for (let i = 0; i < tr.stops.length; i++) {
        const s = tr.stops[i]!;
        if (s.st === 'KAT') katStops++;
        if (tr.line === 'bst' && !BST_STOPS.has(s.st)) badBstStops++;
        if (i > 0) {
          const prev = tr.stops[i - 1]!;
          const dt = s.min - prev.min;
          expect(dt).toBeGreaterThanOrEqual(1);
          expect(dt).toBeLessThanOrEqual(60);
          const sa = stations[prev.st];
          const sb = stations[s.st];
          if (sa && sb) {
            const distKm = Math.hypot((sb.lat - sa.lat) * 111.32, (sb.lon - sa.lon) * 110.54);
            const speedKmh = distKm / (dt / 60);
            if (speedKmh > 130.5) fastHops++;
          }
        }
      }
    }

    expect(katStops).toBe(0);
    expect(badBstStops).toBe(0);
    expect(fastHops).toBe(0);
  });

  it('has valid LANDMARKS and STATION_INTERMODAL station references', () => {
    for (const lm of LANDMARKS) {
      expect(stations[lm.stationId]).toBeDefined();
    }
    for (const sid of Object.keys(STATION_INTERMODAL)) {
      expect(stations[sid]).toBeDefined();
    }
  });
});
