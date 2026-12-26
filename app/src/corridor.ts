/**
 * Shared-corridor lateral offset helpers used by both map.ts (rail tubes)
 * and trains.ts (Catmull-Rom track curves) so co-located lines and trains
 * align side-by-side without engulfing each other.
 */

export const CORRIDOR_SPACING = 18;

export function corridorEdgeKey(a: string, b: string): string {
  return a < b ? `${a}\0${b}` : `${b}\0${a}`;
}

export function buildSharedEdgeMap(
  lines: Record<string, { stations?: string[]; segments?: string[][] }>,
  hasStation: (id: string) => boolean,
): Map<string, string[]> {
  const edgeLines = new Map<string, string[]>();
  for (const [lineKey, line] of Object.entries(lines)) {
    const segments = line.segments ?? (line.stations ? [line.stations] : []);
    for (const seg of segments) {
      for (let k = 0; k < seg.length - 1; k++) {
        const a = seg[k];
        const b = seg[k + 1];
        if (!a || !b || !hasStation(a) || !hasStation(b)) continue;
        const ek = corridorEdgeKey(a, b);
        let list = edgeLines.get(ek);
        if (!list) {
          list = [];
          edgeLines.set(ek, list);
        }
        if (!list.includes(lineKey)) list.push(lineKey);
      }
    }
  }
  return edgeLines;
}

export function computeSegmentOffsetPoints(
  lineKey: string,
  validIds: string[],
  rawXZ: Array<{ x: number; z: number }>,
  edgeLines: Map<string, string[]>,
  spacing = CORRIDOR_SPACING,
): Array<{ x: number; z: number }> {
  return validIds.map((_id, idx) => {
    const cur = rawXZ[idx]!;
    let ox = 0;
    let oz = 0;
    const edges: Array<[number, number]> = [];
    if (idx > 0) edges.push([idx - 1, idx]);
    if (idx + 1 < validIds.length) edges.push([idx, idx + 1]);
    let sharedCount = 0;
    for (const [ia, ib] of edges) {
      const idA = validIds[ia]!;
      const idB = validIds[ib]!;
      const shared = edgeLines.get(corridorEdgeKey(idA, idB));
      if (!shared || shared.length <= 1) continue;
      const slot = shared.indexOf(lineKey) - (shared.length - 1) / 2;
      if (slot === 0) {
        sharedCount++;
        continue;
      }
      // Canonical direction (smaller id -> larger id) so all lines agree on normal sign
      const p0 = idA < idB ? rawXZ[ia]! : rawXZ[ib]!;
      const p1 = idA < idB ? rawXZ[ib]! : rawXZ[ia]!;
      const dx = p1.x - p0.x;
      const dz = p1.z - p0.z;
      const len = Math.hypot(dx, dz) || 1;
      ox += (-dz / len) * slot * spacing;
      oz += (dx / len) * slot * spacing;
      sharedCount++;
    }
    if (sharedCount > 1) {
      ox /= sharedCount;
      oz /= sharedCount;
    }
    return { x: cur.x + ox, z: cur.z + oz };
  });
}
