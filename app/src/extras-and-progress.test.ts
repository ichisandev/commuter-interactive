import { describe, expect, it } from 'bun:test';
import { computeTrainProgressForStops } from './panel';
import { clampTrainSize, findNearestStation, getCrowdStatus } from './commuter-extras';

describe('computeTrainProgressForStops', () => {
  it('computes accurate progress and ETA for overnight trains past midnight', () => {
    // KA 1462: 00:04 -> 00:40 WIB (1444..1480) viewed at 00:10 WIB (simMinutes = 10)
    const stops = [
      { st: 'JAKK', min: 1444 },
      { st: 'MRI', min: 1460 },
      { st: 'BOO', min: 1480 },
    ];
    const prog = computeTrainProgressForStops(stops, 10, 'en');
    expect(prog.nextIdx).toBe(1);
    expect(prog.pct).toBeCloseTo((6 / 36) * 100, 1);
    expect(prog.text).toContain('ETA 30 min');
    expect(prog.text).not.toContain('1470');
  });

  it('distinguishes pre-departure from recently arrived trains', () => {
    const stops = [
      { st: 'A', min: 480 },
      { st: 'B', min: 500 },
    ];
    const pre = computeTrainProgressForStops(stops, 450, 'en');
    expect(pre.pct).toBe(0);
    expect(pre.text).toContain('Departs in 30 min');

    const arrived = computeTrainProgressForStops(stops, 515, 'en');
    expect(arrived.pct).toBe(100);
    expect(arrived.text).toContain('Arrived');
  });
});

describe('commuter-extras utilities', () => {
  it('clamps train size into [0.3, 5.0] rounded to 1 decimal', () => {
    expect(clampTrainSize(0.1)).toBe(0.3);
    expect(clampTrainSize(9.9)).toBe(5.0);
    expect(clampTrainSize(2.34)).toBe(2.3);
    expect(clampTrainSize(Number.NaN)).toBe(2.5);
  });

  it('reports expected crowd levels for peak, shoulder, and off-peak hours', () => {
    expect(getCrowdStatus(7 * 60 + 30, 'bogor').level).toBe('padat');
    expect(getCrowdStatus(10 * 60, 'cikarang').level).toBe('ramai');
    expect(getCrowdStatus(13 * 60, 'tangerang').level).toBe('sepi');
  });

  it('skips closed stations in findNearestStation', () => {
    const res = findNearestStation(-6.2009, 106.816, {
      KAT: { id: 'KAT', lat: -6.2009, lon: 106.816, closed: 'Closed' },
      SUDB: { id: 'SUDB', lat: -6.2007, lon: 106.8191 },
    });
    expect(res?.station.id).toBe('SUDB');
  });
});
