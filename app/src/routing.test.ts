import { describe, expect, it } from 'bun:test';
import { findRoute, getUpcomingDepartures, type RouteLine, type RouteStation, type RouteTrain } from './routing';
import { estimateKrlFare } from './commuter-extras';

const stations: Record<string, RouteStation> = {
  JAKK: { id: 'JAKK', name: 'Jakarta Kota', lat: -6.1376, lon: 106.8146, lines: ['bogor'] },
  JAY: { id: 'JAY', name: 'Jayakarta', lat: -6.1413, lon: 106.8232, lines: ['bogor'] },
  MRI: { id: 'MRI', name: 'Manggarai', lat: -6.2099, lon: 106.8502, lines: ['bogor', 'cikarang'] },
  CTA: { id: 'CTA', name: 'Citayam', lat: -6.4488, lon: 106.8024, lines: ['bogor'] },
  BOO: { id: 'BOO', name: 'Bogor', lat: -6.5956, lon: 106.7905, lines: ['bogor'] },
  NMO: { id: 'NMO', name: 'Nambo', lat: -6.4628, lon: 106.9061, lines: ['bogor'] },
  SUDB: { id: 'SUDB', name: 'Sudirman Baru', lat: -6.2007, lon: 106.8191, lines: ['cikarang', 'bst'] },
  KAT: { id: 'KAT', name: 'Karet', lat: -6.2009, lon: 106.8160, lines: [], closed: 'Closed' },
  THB: { id: 'THB', name: 'Tanah Abang', lat: -6.1856, lon: 106.8109, lines: ['cikarang', 'bst'] },
  BST: { id: 'BST', name: 'Bandara Soetta', lat: -6.1256, lon: 106.6558, lines: ['bst'] },
  RK: { id: 'RK', name: 'Rangkasbitung', lat: -6.3522, lon: 106.2512, lines: ['merak'] },
  MER: { id: 'MER', name: 'Merak', lat: -5.9301, lon: 105.9968, lines: ['merak'] },
};

const lines: Record<string, RouteLine> = {
  bogor: {
    label: 'Bogor Line',
    color: '#E30A16',
    stations: ['JAKK', 'JAY', 'MRI', 'CTA', 'BOO', 'NMO'],
    segments: [
      ['JAKK', 'JAY', 'MRI', 'CTA', 'BOO'],
      ['CTA', 'NMO'],
    ],
  },
  cikarang: {
    label: 'Cikarang Line',
    color: '#0084D8',
    stations: ['MRI', 'SUDB', 'KAT', 'THB'],
    segments: [['MRI', 'SUDB', 'KAT', 'THB']],
  },
  bst: {
    label: 'Soekarno-Hatta Line',
    color: '#8A8D91',
    stations: ['SUDB', 'THB', 'BST'],
    segments: [['SUDB', 'THB', 'BST']],
  },
  merak: {
    label: 'Merak Local',
    color: '#F59E0B',
    stations: ['RK', 'MER'],
    segments: [['RK', 'MER']],
  },
};

const trains: Record<string, RouteTrain> = {
  // Penultimate-station stop without explicit final stop in stops[] (defense-in-depth)
  PEN1: {
    line: 'bogor',
    route: 'BOO-JAKK',
    dest: 'JAKK',
    stops: [
      { st: 'MRI', min: 480 },
      { st: 'JAY', min: 490 },
    ],
  },
  // Bogor train (should NOT be recommended for MRI -> NMO)
  BOG1: {
    line: 'bogor',
    route: 'JAKK-BOO',
    dest: 'BOO',
    stops: [
      { st: 'MRI', min: 482 },
      { st: 'CTA', min: 510 },
      { st: 'BOO', min: 525 },
    ],
  },
  // Nambo train (SHOULD be recommended for MRI -> NMO)
  NMO1: {
    line: 'bogor',
    route: 'JAKK-NMO',
    dest: 'NMO',
    stops: [
      { st: 'MRI', min: 495 },
      { st: 'CTA', min: 525 },
      { st: 'NMO', min: 545 },
    ],
  },
  // Cikarang train passing closed KAT directly SUDB -> THB in 3 min
  CIK1: {
    line: 'cikarang',
    route: 'MRI-THB',
    dest: 'THB',
    stops: [
      { st: 'MRI', min: 500 },
      { st: 'SUDB', min: 505 },
      { st: 'THB', min: 508 },
    ],
  },
};

describe('routing & fare regressions', () => {
  it('includes penultimate-station departures when dest differs from last stop', () => {
    const deps = getUpcomingDepartures('JAY', trains, 485, 8);
    expect(deps.some((d) => d.trainId === 'PEN1' && d.dest === 'JAKK')).toBe(true);
  });

  it('recommends Nambo train (not Bogor train) for MRI -> NMO', () => {
    const plan = findRoute('MRI', 'NMO', stations, lines, trains, 480);
    expect(plan).not.toBeNull();
    expect(plan?.nextDeparture?.trainId).toBe('NMO1');
  });

  it('includes transfer time in totalMinutes and uses direct SUDB->THB timing across closed KAT', () => {
    const plan = findRoute('JAY', 'THB', stations, lines, trains, 480);
    expect(plan).not.toBeNull();
    expect(plan?.transfers).toEqual(['MRI']);
    const legsSum = (plan?.legs ?? []).reduce((acc, l) => acc + l.estMinutes, 0);
    // Transfer penalty (7 min) must be included in totalMinutes
    expect((plan?.totalMinutes ?? 0) >= legsSum + 6).toBe(true);
    // Cikarang leg MRI -> SUDB (5m) -> THB (3m) should be 8 min, not 11 min (5 + 3 + 3)
    const cikLeg = plan?.legs.find((l) => l.line === 'cikarang');
    expect(cikLeg?.estMinutes).toBe(8);
  });

  it('calculates combined KRL + Airport Rail and flat Merak fares accurately', () => {
    const combined = estimateKrlFare(
      ['MRI', 'SUDB', 'BST'],
      stations,
      true,
      [
        { line: 'cikarang', stations: ['MRI', 'SUDB'] },
        { line: 'bst', stations: ['SUDB', 'BST'] },
      ],
    );
    expect(combined.formatted).toContain('Rp 30.000–70.000 + Rp 3.000');

    const merakOnly = estimateKrlFare(
      ['RK', 'MER'],
      stations,
      false,
      [{ line: 'merak', stations: ['RK', 'MER'] }],
    );
    expect(merakOnly.rupiah).toBe(3000);
    expect(merakOnly.formatted).toBe('Rp 3.000');
  });
});
