import * as THREE from 'three';
import { toonMaterial } from './toon';
import { buildSharedEdgeMap, computeSegmentOffsetPoints } from './corridor';

type Stop = { st: string; min: number };
export type TrainRun = {
  line: string;
  route: string;
  origin?: string;
  dest?: string;
  cars?: number;
  stops: Stop[];
};
export type TrainData = {
  stations: Record<string, { lat: number; lon: number }>;
  trains: Record<string, TrainRun>;
  lines: Record<string, { color: string; stations?: string[]; segments?: string[][] }>;
};

type BoxPart = {
  w: number;
  h: number;
  d: number;
  x: number;
  y: number;
  z: number;
  color?: [number, number, number];
};

const DWELL = 0.4; // minutes around a stop where the train sits at the station
const BOGIE_BOTTOM_OFFSET = 7.1; // lowest bogie vertex in local KRL model (-5.8 - 1.3)
const BASE_RAIL_TOP_Y = 22; // rail tube center y=14 + radius 8 (staggered +0.6 per line)
const LINE_Y_STAGGER = 0.6;
const LANE = 20; // double-track half-separation (opposing trains 40m apart)
const OVERTAKE_RADIUS = 220;
const OVERTAKE_NUDGE = 32;
const MAX_OVERTAKE_STEPS = 4;
const OVERVIEW_NEAR_DIST = 4500;
const OVERVIEW_FAR_DIST = 42000;

const DAY_WIN_COLOR = new THREE.Color(0x111827);
const NIGHT_WIN_COLOR = new THREE.Color(0xffe28a);

function carScaleX(cars?: number): number {
  // SF4 -> 0.68, SF8 -> 1.0, SF12 -> 1.30 (clamped 0.62..1.35)
  const c = cars ?? 8;
  const raw = c <= 8 ? 1 + (c - 8) * 0.08 : 1 + (c - 8) * 0.075;
  return Math.max(0.62, Math.min(1.35, raw));
}

function overviewFactors(cameraDistance?: number): {
  s: number;
  scaleX: number;
  scaleYZ: number;
} {
  if (cameraDistance === undefined || cameraDistance <= OVERVIEW_NEAR_DIST) {
    return { s: 0, scaleX: 1, scaleYZ: 1 };
  }
  const t = Math.min(
    1,
    (cameraDistance - OVERVIEW_NEAR_DIST) / (OVERVIEW_FAR_DIST - OVERVIEW_NEAR_DIST)
  );
  const s = t * t * (3 - 2 * t);
  return {
    s,
    scaleX: 1 + 0.28 * s,
    scaleYZ: 1 + 0.55 * s,
  };
}

/** Merge axis-aligned box parts into a single non-indexed BufferGeometry. */
function mergeBoxes(parts: BoxPart[]): THREE.BufferGeometry {
  const hasColor = parts.some((p) => p.color !== undefined);
  const posChunks: Float32Array[] = [];
  const normChunks: Float32Array[] = [];
  const colChunks: Float32Array[] = [];
  let totalVerts = 0;

  for (const p of parts) {
    const box = new THREE.BoxGeometry(p.w, p.h, p.d).toNonIndexed();
    const pos = box.getAttribute('position');
    const norm = box.getAttribute('normal');
    const count = pos.count;
    const pArr = new Float32Array(count * 3);
    const nArr = new Float32Array(count * 3);
    const cArr = hasColor ? new Float32Array(count * 3) : null;
    const col = p.color ?? [1, 1, 1];

    for (let i = 0; i < count; i++) {
      const o = i * 3;
      pArr[o] = pos.getX(i) + p.x;
      pArr[o + 1] = pos.getY(i) + p.y;
      pArr[o + 2] = pos.getZ(i) + p.z;
      nArr[o] = norm.getX(i);
      nArr[o + 1] = norm.getY(i);
      nArr[o + 2] = norm.getZ(i);
      if (cArr) {
        cArr[o] = col[0];
        cArr[o + 1] = col[1];
        cArr[o + 2] = col[2];
      }
    }

    posChunks.push(pArr);
    normChunks.push(nArr);
    if (cArr) colChunks.push(cArr);
    totalVerts += count;
  }

  const mergedPos = new Float32Array(totalVerts * 3);
  const mergedNorm = new Float32Array(totalVerts * 3);
  const mergedCol = hasColor ? new Float32Array(totalVerts * 3) : null;
  let offset = 0;

  for (let k = 0; k < posChunks.length; k++) {
    const pArr = posChunks[k]!;
    const nArr = normChunks[k]!;
    mergedPos.set(pArr, offset);
    mergedNorm.set(nArr, offset);
    if (mergedCol) {
      mergedCol.set(colChunks[k]!, offset);
    }
    offset += pArr.length;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(mergedPos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(mergedNorm, 3));
  if (mergedCol) {
    geo.setAttribute('color', new THREE.BufferAttribute(mergedCol, 3));
  }
  return geo;
}

/** Build the 6 merged geometries for a 4-car articulated KRL EMU (184m x 16m x 15m). */
function buildKrlGeometries() {
  const carCenters = [-67.5, -22.5, 22.5, 67.5];
  const gangwayCenters = [-45, 0, 45];
  const pantoCenters = [-22.5, 22.5];

  const shellParts: BoxPart[] = [];
  const liveryParts: BoxPart[] = [];
  const darkParts: BoxPart[] = [];
  const roofParts: BoxPart[] = [];
  const winParts: BoxPart[] = [];

  for (const cx of carCenters) {
    shellParts.push({ w: 40, h: 10.5, d: 15.6, x: cx, y: 1.5, z: 0 });
    liveryParts.push(
      { w: 40.4, h: 2.6, d: 16.2, x: cx, y: -1.2, z: 0 },
      { w: 40.2, h: 1.1, d: 15.9, x: cx, y: 6.2, z: 0 }
    );
    darkParts.push(
      { w: 38, h: 2.8, d: 13.6, x: cx, y: -4.6, z: 0 },
      { w: 8, h: 2.6, d: 14.4, x: cx - 12, y: -5.8, z: 0 },
      { w: 8, h: 2.6, d: 14.4, x: cx + 12, y: -5.8, z: 0 }
    );
    roofParts.push(
      { w: 11, h: 2.0, d: 9.6, x: cx - 10, y: 7.6, z: 0 },
      { w: 11, h: 2.0, d: 9.6, x: cx + 10, y: 7.6, z: 0 }
    );
    for (const wx of [-12.2, 0, 12.2]) {
      winParts.push({ w: 10.5, h: 3.2, d: 16.0, x: cx + wx, y: 2.6, z: 0 });
    }
  }

  for (const gx of gangwayCenters) {
    darkParts.push({ w: 5.6, h: 8.8, d: 11.4, x: gx, y: 1.2, z: 0 });
  }

  for (const px of pantoCenters) {
    darkParts.push(
      { w: 6.2, h: 0.7, d: 8.4, x: px, y: 7.2, z: 0 },
      { w: 4.4, h: 1.4, d: 6.0, x: px - 0.8, y: 8.2, z: 0 },
      { w: 5.2, h: 0.9, d: 7.2, x: px + 0.4, y: 9.2, z: 0 },
      { w: 1.4, h: 0.5, d: 9.8, x: px, y: 9.8, z: 0 }
    );
  }

  // Front & rear tapered cab roofs, colored cab face frames, windshields, and coupler aprons (-92..+92)
  for (const dir of [-1, 1] as const) {
    shellParts.push({ w: 2.8, h: 1.1, d: 13.4, x: dir * 88, y: 7.0, z: 0 });
    liveryParts.push({ w: 0.6, h: 10.2, d: 15.8, x: dir * 87.8, y: 1.5, z: 0 });
    winParts.push({ w: 2.0, h: 3.8, d: 12.8, x: dir * 87.2, y: 2.8, z: 0 });
    darkParts.push(
      { w: 4.4, h: 2.2, d: 11.0, x: dir * 89.8, y: -4.6, z: 0 },
      { w: 1.6, h: 1.2, d: 3.0, x: dir * 91.2, y: -4.8, z: 0 }
    );
  }

  const lightParts: BoxPart[] = [
    // Twin warm-white headlights + top amber destination LED at front (+X)
    { w: 0.8, h: 1.3, d: 2.2, x: 88.2, y: -1.4, z: -4.5, color: [1, 0.97, 0.78] },
    { w: 0.8, h: 1.3, d: 2.2, x: 88.2, y: -1.4, z: 4.5, color: [1, 0.97, 0.78] },
    { w: 0.7, h: 1.1, d: 6.2, x: 88.1, y: 5.4, z: 0, color: [1, 0.85, 0.45] },
    // Twin red taillights at rear (-X)
    { w: 0.8, h: 1.3, d: 2.2, x: -88.2, y: -1.4, z: -4.5, color: [1, 0.22, 0.22] },
    { w: 0.8, h: 1.3, d: 2.2, x: -88.2, y: -1.4, z: 4.5, color: [1, 0.22, 0.22] },
  ];

  return {
    shellGeo: mergeBoxes(shellParts),
    liveryGeo: mergeBoxes(liveryParts),
    darkGeo: mergeBoxes(darkParts),
    roofGeo: mergeBoxes(roofParts),
    winGeo: mergeBoxes(winParts),
    lightGeo: mergeBoxes(lightParts),
  };
}

export function createTrains(
  scene: THREE.Scene,
  data: TrainData,
  project: (lat: number, lon: number) => { x: number; z: number }
): {
  update(simMinutes: number, cameraDistance?: number): void;
  positions(): Array<{ id: string; x: number; z: number }>;
  pick(raycaster: THREE.Raycaster): string | null;
  info(id: string): (TrainRun & { id: string }) | null;
  setNightFactor(night: number): void;
  setVisibleLine(lineKey: string | null): void;
  setSizeScale(scale: number): void;
  getSizeScale(): number;
  activeCounts(): Record<string, number>;
  activeTotal(): number;
  setSelected(id: string | null): void;
  getPosition(id: string): { x: number; z: number } | null;
  getPose(id: string): { x: number; z: number; rot: number; dwelling: boolean } | null;
} {
  const coords: Record<string, { x: number; z: number }> = {};
  for (const code of Object.keys(data.stations)) {
    const st = data.stations[code]!;
    coords[code] = project(st.lat, st.lon);
  }

  // Per-line rail elevation and Catmull-Rom track curves (matching map.ts geometry + corridor offsets).
  // Index all same-segment (aId, bId) pairs (choosing shortest span for loops like
  // Cikarang's duplicate KPB) so skipped-station hops (e.g. closed KAT, BST express)
  // still follow the curved rail geometry instead of straight chords.
  const lineIndexByKey = new Map<string, number>();
  type CurveRef = { curve: THREE.CatmullRomCurve3; u0: number; u1: number; span: number };
  const trackCurveMap = new Map<string, CurveRef>();
  const anyLineCurveMap = new Map<string, CurveRef>();
  const lineKeys = Object.keys(data.lines);
  const sharedEdges = buildSharedEdgeMap(data.lines, (code) => Boolean(coords[code]));
  lineKeys.forEach((lineKey, idx) => {
    lineIndexByKey.set(lineKey, idx);
    const lineDef = data.lines[lineKey];
    const segments = lineDef?.segments ?? (lineDef?.stations ? [lineDef.stations] : []);
    if (typeof THREE.CatmullRomCurve3 !== 'function') return;
    for (const seg of segments) {
      const validIds = seg.filter((code) => Boolean(coords[code]));
      if (validIds.length < 2) continue;
      const rawXZ = validIds.map((code) => coords[code]!);
      const offsetXZ = computeSegmentOffsetPoints(lineKey, validIds, rawXZ, sharedEdges);
      const pts = offsetXZ.map((c) => new THREE.Vector3(c.x, 0, c.z));
      const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.05);
      const nSegs = validIds.length - 1;
      for (let i = 0; i < validIds.length; i++) {
        const aId = validIds[i]!;
        for (let j = i + 1; j < validIds.length; j++) {
          const bId = validIds[j]!;
          if (aId === bId) continue;
          const span = j - i;
          const u0 = i / nSegs;
          const u1 = j / nSegs;
          const fwdKey = `${lineKey}\0${aId}\0${bId}`;
          const prevFwd = trackCurveMap.get(fwdKey);
          if (!prevFwd || span < prevFwd.span) {
            trackCurveMap.set(fwdKey, { curve, u0, u1, span });
          }
          const bwdKey = `${lineKey}\0${bId}\0${aId}`;
          const prevBwd = trackCurveMap.get(bwdKey);
          if (!prevBwd || span < prevBwd.span) {
            trackCurveMap.set(bwdKey, { curve, u0: u1, u1: u0, span });
          }
          // Line-agnostic fallback for off-line depot/positioning hops
          const anyFwd = `${aId}\0${bId}`;
          const prevAnyFwd = anyLineCurveMap.get(anyFwd);
          if (!prevAnyFwd || span < prevAnyFwd.span) {
            anyLineCurveMap.set(anyFwd, { curve, u0, u1, span });
          }
          const anyBwd = `${bId}\0${aId}`;
          const prevAnyBwd = anyLineCurveMap.get(anyBwd);
          if (!prevAnyBwd || span < prevAnyBwd.span) {
            anyLineCurveMap.set(anyBwd, { curve, u0: u1, u1: u0, span });
          }
        }
      }
    }
  });

  function normalizeStops(rawStops: Stop[]): Stop[] {
    if (rawStops.length <= 1) return [...rawStops];
    const out: Stop[] = [{ ...rawStops[0]! }];
    let offset = 0;
    for (let i = 1; i < rawStops.length; i++) {
      const prev = out[i - 1]!;
      const cur = rawStops[i]!;
      let mVal = cur.min + offset;
      if (mVal < prev.min - 720) {
        offset += 1440;
        mVal += 1440;
      }
      out.push({ st: cur.st, min: mVal });
    }
    return out;
  }

  const ids = Object.keys(data.trains);
  const trains = ids.map((id) => {
    const t = data.trains[id]!;
    const stops: Stop[] = normalizeStops(t.stops);
    const color = new THREE.Color(data.lines[t.line]?.color ?? '#ffffff');
    const lineIdx = lineIndexByKey.get(t.line) ?? 0;
    const railTopY = BASE_RAIL_TOP_Y + lineIdx * LINE_Y_STAGGER;
    // Segment endpoints in world coords (+ optional curved track ref), null where a station is unknown.
    const segs = stops.slice(0, -1).map((s, i) => {
      const nextSt = stops[i + 1]!.st;
      const a = coords[s.st];
      const b = coords[nextSt];
      if (!a || !b) return null;
      const curveRef =
        trackCurveMap.get(`${t.line}\0${s.st}\0${nextSt}`) ??
        anyLineCurveMap.get(`${s.st}\0${nextSt}`) ??
        null;
      return { a, b, curveRef };
    });
    return { id, line: t.line, railTopY, stops, segs, color, scaleX: carScaleX(t.cars) };
  });

  const { shellGeo, liveryGeo, darkGeo, roofGeo, winGeo, lightGeo } = buildKrlGeometries();

  const shellMat = toonMaterial({ color: 0xe6ebf2, emissive: 0x000000, emissiveIntensity: 0 });
  const liveryMat = toonMaterial({ emissive: 0x000000, emissiveIntensity: 0 });
  const darkMat = toonMaterial({ color: 0x1e293b, emissive: 0x000000, emissiveIntensity: 0 });
  const roofMat = toonMaterial({ color: 0xcbd5e1, emissive: 0x000000, emissiveIntensity: 0 });
  const winMat = toonMaterial({ color: 0x111827, emissive: 0x000000, emissiveIntensity: 0 });
  const lightMat = new THREE.MeshBasicMaterial({ vertexColors: true });

  const shellMesh = new THREE.InstancedMesh(shellGeo, shellMat, ids.length);
  const liveryMesh = new THREE.InstancedMesh(liveryGeo, liveryMat, ids.length);
  const darkMesh = new THREE.InstancedMesh(darkGeo, darkMat, ids.length);
  const roofMesh = new THREE.InstancedMesh(roofGeo, roofMat, ids.length);
  const winMesh = new THREE.InstancedMesh(winGeo, winMat, ids.length);
  const lightMesh = new THREE.InstancedMesh(lightGeo, lightMat, ids.length);
  const meshes = [shellMesh, liveryMesh, darkMesh, roofMesh, winMesh, lightMesh];

  const beaconGeo = new THREE.RingGeometry(110, 142, 32);
  const beaconMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const beaconMesh = new THREE.Mesh(beaconGeo, beaconMat);
  beaconMesh.rotation.x = -Math.PI / 2;
  beaconMesh.position.set(0, 18, 0);
  beaconMesh.visible = false;
  beaconMesh.frustumCulled = false;
  scene.add(beaconMesh);

  const m = new THREE.Matrix4();
  const zeroM = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const pos = new THREE.Vector3();
  const tmpCurvePt = new THREE.Vector3();
  const tmpCurveTan = new THREE.Vector3();
  const zero = new THREE.Vector3(0, 0, 0);
  const scaleVec = new THREE.Vector3(1, 1, 1);
  zeroM.compose(pos.set(0, BASE_RAIL_TOP_Y, 0), q.identity(), zero);
  const mapBoundingSphere =
    typeof THREE.Sphere === 'function'
      ? new THREE.Sphere(new THREE.Vector3(0, 0, 0), 250000)
      : null;
  for (const mesh of meshes) {
    mesh.frustumCulled = false;
    if (mapBoundingSphere) mesh.boundingSphere = mapBoundingSphere.clone();
    for (let i = 0; i < ids.length; i++) mesh.setMatrixAt(i, zeroM);
    scene.add(mesh);
  }
  for (let i = 0; i < ids.length; i++) liveryMesh.setColorAt(i, trains[i]!.color);
  if (liveryMesh.instanceColor) liveryMesh.instanceColor.needsUpdate = true;

  type ActiveEntry = {
    id: string;
    line: string;
    x: number;
    y: number;
    z: number;
    railTopY: number;
    rot: number;
    dwelling: boolean;
    visible: boolean;
  };
  const active: ActiveEntry[] = [];
  const activeById = new Map<string, ActiveEntry>();
  const counts: Record<string, number> = {};
  const placed: Array<{ x: number; z: number; dx: number; dz: number }> = [];
  let visibleLine: string | null = null;
  let selectedId: string | null = null;
  let lastSimMinutes = 0;
  let lastCameraDistance: number | undefined;
  let currentOverviewS = 0;
  let currentOverviewScaleYZ = 1;
  let userSizeScale = 1.0;

  function syncBeacon() {
    const entry = selectedId ? activeById.get(selectedId) : undefined;
    if (!entry || !entry.visible) {
      beaconMesh.visible = false;
      return;
    }
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const wave = Math.sin(now * 0.006);
    const sizeFactor = Math.max(0.7, userSizeScale * 0.85 + 0.15);
    const pulse = (1 + 0.14 * wave) * (1 + 0.65 * currentOverviewS) * sizeFactor;
    beaconMesh.visible = true;
    beaconMesh.position.set(entry.x, entry.railTopY + 1.5, entry.z);
    beaconMesh.scale.set(pulse, pulse, 1);
    beaconMat.opacity = 0.72 + 0.23 * wave;
  }

  function update(simMinutes: number, cameraDistance?: number) {
    lastSimMinutes = simMinutes;
    lastCameraDistance = cameraDistance;
    const overview = overviewFactors(cameraDistance);
    currentOverviewS = overview.s;
    currentOverviewScaleYZ = overview.scaleYZ;

    // Normalize t and try t-1440, t, t+1440 so overnight runs match without allocating arrays.
    const base = ((simMinutes % 1440) + 1440) % 1440;
    active.length = 0;
    activeById.clear();
    placed.length = 0;
    for (let k = 0; k < lineKeys.length; k++) counts[lineKeys[k]!] = 0;

    for (let i = 0; i < ids.length; i++) {
      const train = trains[i]!;
      const { stops, segs } = train;
      if (stops.length < 2) {
        for (const mesh of meshes) mesh.setMatrixAt(i, zeroM);
        continue;
      }
      let x = 0,
        z = 0,
        rot = 0,
        dx = 1,
        dz = 0,
        found = false,
        dwelling = false;

      for (let dayOffset = -1; dayOffset <= 1; dayOffset++) {
        if (found) break;
        const t = base + dayOffset * 1440;
        const first = stops[0]!,
          last = stops[stops.length - 1]!;
        if (t < first.min - DWELL || t > last.min + DWELL) continue;
        // binary search: last stop index with min <= t (stops are monotonic)
        let lo = 0,
          hi = stops.length - 1;
        while (lo < hi) {
          const mid = (lo + hi + 1) >> 1;
          if (stops[mid]!.min <= t) lo = mid;
          else hi = mid - 1;
        }
        // Clamp per-segment dwell so short 1-min hops never jump abruptly on departure/arrival.
        const segDurLo =
          lo + 1 < stops.length ? Math.max(0.01, stops[lo + 1]!.min - stops[lo]!.min) : 10;
        const segDurPrev =
          lo > 0 ? Math.max(0.01, stops[lo]!.min - stops[lo - 1]!.min) : 10;
        const dwellAfterLo = lo + 1 < stops.length ? Math.min(DWELL, segDurLo * 0.35) : DWELL;
        const dwellBeforeLo = lo > 0 ? Math.min(DWELL, segDurPrev * 0.35) : DWELL;
        const dwellBeforeNext =
          lo + 1 < stops.length ? Math.min(DWELL, segDurLo * 0.35) : DWELL;

        const atLo =
          (t >= stops[lo]!.min && t - stops[lo]!.min <= dwellAfterLo) ||
          (t < stops[lo]!.min && stops[lo]!.min - t <= dwellBeforeLo);
        const atNext =
          !atLo &&
          lo + 1 < stops.length &&
          Math.abs(t - stops[lo + 1]!.min) <= dwellBeforeNext;
        const nearIdx = atLo ? lo : atNext ? lo + 1 : -1;

        if (nearIdx >= 0) {
          const c = coords[stops[nearIdx]!.st];
          // Keep incoming heading/lane while arriving or dwelling at final terminus;
          // switch to outgoing segment only when departing an earlier stop.
          const useArrivalEnd =
            nearIdx === stops.length - 1 || (nearIdx > 0 && t < stops[nearIdx]!.min);
          const segIdx = useArrivalEnd ? Math.max(0, nearIdx - 1) : Math.min(nearIdx, segs.length - 1);
          const seg = segs[segIdx];
          if (c && seg) {
            if (seg.curveRef) {
              const uEnd = useArrivalEnd ? seg.curveRef.u1 : seg.curveRef.u0;
              seg.curveRef.curve.getPoint(uEnd, tmpCurvePt);
              seg.curveRef.curve.getTangent(uEnd, tmpCurveTan);
              const dirSign = seg.curveRef.u1 >= seg.curveRef.u0 ? 1 : -1;
              x = tmpCurvePt.x;
              z = tmpCurvePt.z;
              dx = tmpCurveTan.x * dirSign;
              dz = tmpCurveTan.z * dirSign;
            } else {
              x = c.x;
              z = c.z;
              dx = seg.b.x - seg.a.x;
              dz = seg.b.z - seg.a.z;
            }
            const len = Math.hypot(dx, dz) || 1;
            dx /= len;
            dz /= len;
            rot = Math.atan2(-dz, dx);
            found = true;
            dwelling = true;
          }
        } else if (lo < segs.length) {
          const seg = segs[lo];
          if (seg) {
            const t0 = stops[lo]!.min,
              t1 = stops[lo + 1]!.min;
            const d = Math.min(DWELL, Math.max(0.01, t1 - t0) * 0.35);
            const span = Math.max(1e-4, t1 - t0 - 2 * d);
            const f = Math.max(0, Math.min(1, (t - (t0 + d)) / span));
            if (seg.curveRef) {
              const u = seg.curveRef.u0 + (seg.curveRef.u1 - seg.curveRef.u0) * f;
              seg.curveRef.curve.getPoint(u, tmpCurvePt);
              seg.curveRef.curve.getTangent(u, tmpCurveTan);
              const dirSign = seg.curveRef.u1 >= seg.curveRef.u0 ? 1 : -1;
              x = tmpCurvePt.x;
              z = tmpCurvePt.z;
              dx = tmpCurveTan.x * dirSign;
              dz = tmpCurveTan.z * dirSign;
            } else {
              x = seg.a.x + (seg.b.x - seg.a.x) * f;
              z = seg.a.z + (seg.b.z - seg.a.z) * f;
              dx = seg.b.x - seg.a.x;
              dz = seg.b.z - seg.a.z;
            }
            const len = Math.hypot(dx, dz) || 1;
            dx /= len;
            dz /= len;
            rot = Math.atan2(-dz, dx);
            found = true;
            dwelling = false;
          }
        }
      }

      if (found) {
        counts[train.line] = (counts[train.line] ?? 0) + 1;
        const visible = visibleLine === null || train.line === visibleLine;
        // keep right relative to travel direction; opposing trains on the same
        // corridor land on opposite sides and never touch
        x += -dz * LANE;
        z += dx * LANE;
        // Only visible trains participate in same-direction overtake nudging
        if (visible) {
          for (let step = 0; step < MAX_OVERTAKE_STEPS; step++) {
            let collided = false;
            for (const p of placed) {
              if (p.dx * dx + p.dz * dz <= 0) continue;
              const rx = x - p.x;
              const rz = z - p.z;
              const along = Math.abs(rx * dx + rz * dz);
              const lateral = Math.abs(rx * -dz + rz * dx);
              if (along < OVERTAKE_RADIUS && lateral < 24) {
                x += -dz * OVERTAKE_NUDGE;
                z += dx * OVERTAKE_NUDGE;
                collided = true;
                break;
              }
            }
            if (!collided) break;
          }
          placed.push({ x, z, dx, dz });
        }
        const effScaleX = train.scaleX * overview.scaleX * userSizeScale;
        const effScaleYZ = overview.scaleYZ * userSizeScale;
        const y = train.railTopY + BOGIE_BOTTOM_OFFSET * effScaleYZ;
        const entry: ActiveEntry = {
          id: train.id,
          line: train.line,
          x,
          y,
          z,
          railTopY: train.railTopY,
          rot,
          dwelling,
          visible,
        };
        active.push(entry);
        activeById.set(train.id, entry);
        if (visible) {
          scaleVec.set(effScaleX, effScaleYZ, effScaleYZ);
          m.compose(pos.set(x, y, z), q.setFromAxisAngle(up, rot), scaleVec);
          for (const mesh of meshes) mesh.setMatrixAt(i, m);
        } else {
          for (const mesh of meshes) mesh.setMatrixAt(i, zeroM);
        }
      } else {
        for (const mesh of meshes) mesh.setMatrixAt(i, zeroM);
      }
    }

    for (const mesh of meshes) mesh.instanceMatrix.needsUpdate = true;
    syncBeacon();
  }

  update(0);

  return {
    update,
    positions: () => active.map(({ id, x, z }) => ({ id, x, z })),
    pick(raycaster) {
      const hits = [
        ...raycaster.intersectObject(shellMesh, false),
        ...raycaster.intersectObject(liveryMesh, false),
      ].sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0));
      for (const hit of hits) {
        const id = hit.instanceId != null ? ids[hit.instanceId] : undefined;
        const entry = id ? activeById.get(id) : undefined;
        if (entry && entry.visible) return entry.id;
      }
      const ray = raycaster.ray;
      if (!ray) return null;
      let bestId: string | null = null;
      let bestAngular = Infinity;
      const pickScale = Math.max(0.85, userSizeScale);
      for (const entry of active) {
        if (!entry.visible) continue;
        pos.set(entry.x, entry.y, entry.z);
        // Reject targets behind the camera ray origin
        if (ray.direction) {
          const dot =
            (pos.x - ray.origin.x) * ray.direction.x +
            (pos.y - ray.origin.y) * ray.direction.y +
            (pos.z - ray.origin.z) * ray.direction.z;
          if (dot <= 0) continue;
        }
        const distToCam = ray.origin.distanceTo(pos);
        const threshold = Math.max(120, Math.min(900, distToCam * 0.028)) * pickScale;
        const dSq = ray.distanceSqToPoint(pos);
        if (dSq <= threshold * threshold) {
          const angular = Math.sqrt(dSq) / Math.max(distToCam, 1);
          if (angular < bestAngular) {
            bestAngular = angular;
            bestId = entry.id;
          }
        }
      }
      return bestId;
    },
    info(id) {
      if (!Object.prototype.hasOwnProperty.call(data.trains, id)) return null;
      const t = data.trains[id];
      return t ? { id, ...t } : null;
    },
    setNightFactor(night: number) {
      const n = Math.max(0, Math.min(1, night));
      winMat.color.copy(DAY_WIN_COLOR).lerp(NIGHT_WIN_COLOR, n * 0.65);
      winMat.emissive.copy(NIGHT_WIN_COLOR);
      winMat.emissiveIntensity = n * 1.6;
      shellMat.emissive.setHex(0x283044);
      shellMat.emissiveIntensity = n * 0.45;
      liveryMat.emissive.setHex(0x202636);
      liveryMat.emissiveIntensity = n * 0.45;
      roofMat.emissive.setHex(0x334155);
      roofMat.emissiveIntensity = n * 0.3;
    },
    setVisibleLine(lineKey: string | null) {
      visibleLine = lineKey;
      update(lastSimMinutes, lastCameraDistance);
    },
    setSizeScale(scale: number) {
      userSizeScale = Math.max(0.3, Math.min(5.0, Number.isFinite(scale) ? scale : 2.5));
      update(lastSimMinutes, lastCameraDistance);
    },
    getSizeScale: () => userSizeScale,
    activeCounts: () => ({ ...counts }),
    activeTotal: () => active.length,
    setSelected(id: string | null) {
      selectedId = id;
      syncBeacon();
    },
    getPosition(id: string) {
      const entry = activeById.get(id);
      return entry ? { x: entry.x, z: entry.z } : null;
    },
    getPose(id: string) {
      const entry = activeById.get(id);
      return entry ? { x: entry.x, z: entry.z, rot: entry.rot, dwelling: entry.dwelling } : null;
    },
  };
}
