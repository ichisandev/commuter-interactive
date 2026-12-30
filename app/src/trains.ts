import * as THREE from 'three';
import { architecturalMaterial } from './toon';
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

const DWELL = 0.4; // minutes around a stop where the train sits at the station
const BOGIE_BOTTOM_OFFSET = 7.1; // lowest wheel vertex in local KRL model (-5.5 - 1.6)
const BASE_RAIL_TOP_Y = 22; // rail top surface (staggered per line)
const LINE_Y_STAGGER = 0.6;
const LANE = 20; // double-track half-separation (opposing trains 40m apart)
const OVERTAKE_RADIUS = 220;
const OVERTAKE_NUDGE = 32;
const MAX_OVERTAKE_STEPS = 4;
const OVERVIEW_NEAR_DIST = 4500;
const OVERVIEW_FAR_DIST = 42000;

const DAY_WIN_COLOR = new THREE.Color(0x101722);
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
    (cameraDistance - OVERVIEW_NEAR_DIST) / (OVERVIEW_FAR_DIST - OVERVIEW_NEAR_DIST),
  );
  const s = t * t * (3 - 2 * t);
  return {
    s,
    scaleX: 1 + 0.28 * s,
    scaleYZ: 1 + 0.55 * s,
  };
}

type Vec3 = [number, number, number];
type RGB = [number, number, number];

/**
 * Lightweight procedural geometry accumulator using only BufferGeometry & BufferAttribute
 * (keeps compatibility with headless test stubs while allowing beveled prisms,
 * raked aerodynamic cab noses, diamond pantographs, and circular wheelsets).
 */
class MeshBuilder {
  private positions: number[] = [];
  private normals: number[] = [];
  private colors: number[] = [];
  private hasColors = false;

  private pushTri(a: Vec3, b: Vec3, c: Vec3, n: Vec3, col?: RGB) {
    this.positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    this.normals.push(n[0], n[1], n[2], n[0], n[1], n[2], n[0], n[1], n[2]);
    if (col) {
      this.hasColors = true;
      this.colors.push(col[0], col[1], col[2], col[0], col[1], col[2], col[0], col[1], col[2]);
    } else if (this.hasColors) {
      this.colors.push(1, 1, 1, 1, 1, 1, 1, 1, 1);
    }
  }

  /** Add a CCW quad (a -> b -> c -> d viewed from outside) with computed face normal. */
  addQuad(a: Vec3, b: Vec3, c: Vec3, d: Vec3, col?: RGB) {
    const ux = b[0] - a[0],
      uy = b[1] - a[1],
      uz = b[2] - a[2];
    const vx = c[0] - a[0],
      vy = c[1] - a[1],
      vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    const n: Vec3 = [nx, ny, nz];
    this.pushTri(a, b, c, n, col);
    this.pushTri(a, c, d, n, col);
  }

  /** Add an axis-aligned box centered at (cx, cy, cz). */
  addBox(cx: number, cy: number, cz: number, w: number, h: number, d: number, col?: RGB) {
    const x0 = cx - w * 0.5,
      x1 = cx + w * 0.5;
    const y0 = cy - h * 0.5,
      y1 = cy + h * 0.5;
    const z0 = cz - d * 0.5,
      z1 = cz + d * 0.5;
    this.addHexahedron(
      [x0, y0, z0],
      [x0, y0, z1],
      [x0, y1, z1],
      [x0, y1, z0],
      [x1, y0, z0],
      [x1, y0, z1],
      [x1, y1, z1],
      [x1, y1, z0],
      col,
    );
  }

  /** Add an arbitrary 8-corner hexahedron given -X face (0..3) and +X face (4..7) in (-y,-z),(-y,+z),(+y,+z),(+y,-z) order. */
  addHexahedron(
    a0: Vec3,
    a1: Vec3,
    a2: Vec3,
    a3: Vec3,
    b0: Vec3,
    b1: Vec3,
    b2: Vec3,
    b3: Vec3,
    col?: RGB,
  ) {
    // -X face (outward normal -X)
    this.addQuad(a0, a1, a2, a3, col);
    // +X face (outward normal +X)
    this.addQuad(b1, b0, b3, b2, col);
    // +Y top
    this.addQuad(a3, a2, b2, b3, col);
    // -Y bottom
    this.addQuad(b0, b1, a1, a0, col);
    // +Z right
    this.addQuad(a1, b1, b2, a2, col);
    // -Z left
    this.addQuad(b0, a0, a3, b3, col);
  }

  /** Add a longitudinal Z-symmetric tapered prism between x0 and x1 (supports raked cab noses & roof bevels). */
  addLongitudinalPrism(
    x0: number,
    yBot0: number,
    yTop0: number,
    zHalfBot0: number,
    zHalfTop0: number,
    x1: number,
    yBot1: number,
    yTop1: number,
    zHalfBot1: number,
    zHalfTop1: number,
    col?: RGB,
  ) {
    const lo = Math.min(x0, x1);
    const hi = Math.max(x0, x1);
    const swap = x1 < x0;
    const ybA = swap ? yBot1 : yBot0,
      ytA = swap ? yTop1 : yTop0,
      zbA = swap ? zHalfBot1 : zHalfBot0,
      ztA = swap ? zHalfTop1 : zHalfTop0;
    const ybB = swap ? yBot0 : yBot1,
      ytB = swap ? yTop0 : yTop1,
      zbB = swap ? zHalfBot0 : zHalfBot1,
      ztB = swap ? zHalfTop0 : zHalfTop1;

    this.addHexahedron(
      [lo, ybA, -zbA],
      [lo, ybA, zbA],
      [lo, ytA, ztA],
      [lo, ytA, -ztA],
      [hi, ybB, -zbB],
      [hi, ybB, zbB],
      [hi, ytB, ztB],
      [hi, ytB, -ztB],
      col,
    );
  }

  /** Add a box rotated around Z (for diamond pantograph arms and raked cab frames). */
  addRotatedBoxZ(
    cx: number,
    cy: number,
    cz: number,
    w: number,
    h: number,
    d: number,
    rotZ: number,
    col?: RGB,
  ) {
    const hw = w * 0.5,
      hh = h * 0.5,
      hd = d * 0.5;
    const c = Math.cos(rotZ),
      s = Math.sin(rotZ);
    const pt = (lx: number, ly: number, lz: number): Vec3 => [
      cx + lx * c - ly * s,
      cy + lx * s + ly * c,
      cz + lz,
    ];
    this.addHexahedron(
      pt(-hw, -hh, -hd),
      pt(-hw, -hh, hd),
      pt(-hw, hh, hd),
      pt(-hw, hh, -hd),
      pt(hw, -hh, -hd),
      pt(hw, -hh, hd),
      pt(hw, hh, hd),
      pt(hw, hh, -hd),
      col,
    );
  }

  /** Add an 8-sided wheel cylinder aligned along the Z axis (for bogie wheelsets). */
  addOctWheelZ(cx: number, cy: number, cz: number, radius: number, depth: number, col?: RGB) {
    const segs = 8;
    const z0 = cz - depth * 0.5;
    const z1 = cz + depth * 0.5;
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      const x0 = cx + Math.cos(a0) * radius;
      const y0 = cy + Math.sin(a0) * radius;
      const x1 = cx + Math.cos(a1) * radius;
      const y1 = cy + Math.sin(a1) * radius;
      // Rim quad
      this.addQuad([x0, y0, z1], [x1, y1, z1], [x1, y1, z0], [x0, y0, z0], col);
      // Front (+Z) & back (-Z) disk triangles
      this.pushTri([cx, cy, z1], [x0, y0, z1], [x1, y1, z1], [0, 0, 1], col);
      this.pushTri([cx, cy, z0], [x1, y1, z0], [x0, y0, z0], [0, 0, -1], col);
    }
  }

  toGeometry(): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.positions), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.normals), 3));
    if (this.hasColors) {
      geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.colors), 3));
    }
    return geo;
  }
}

/**
 * Build the 6 sculpted geometries for a 4-car articulated KRL EMU (~187m x 16m x 17.7m):
 * beveled stainless-steel body shells, raked cab noses, non-overlapping KAI livery masks,
 * detailed passenger & cab fenestration, aerodynamic HVAC roof pods, diamond pantographs,
 * pleated gangways, and 8-sided wheelsets resting cleanly at y = -7.1.
 */
function buildKrlGeometries() {
  const carCenters = [-67.5, -22.5, 22.5, 67.5];
  const gangwayCenters = [-45, 0, 45];
  const pantoCenters = [-22.5, 22.5];

  const shell = new MeshBuilder();
  const livery = new MeshBuilder();
  const dark = new MeshBuilder();
  const roof = new MeshBuilder();
  const win = new MeshBuilder();
  const light = new MeshBuilder();

  for (const cx of carCenters) {
    // 1. Beveled stainless body shell: lower skirt -> vertical side -> chamfered roof shoulder
    shell.addLongitudinalPrism(cx - 20, -4.1, -3.2, 7.2, 7.75, cx + 20, -4.1, -3.2, 7.2, 7.75);
    shell.addLongitudinalPrism(cx - 20, -3.2, 5.2, 7.75, 7.75, cx + 20, -3.2, 5.2, 7.75, 7.75);
    shell.addLongitudinalPrism(cx - 20, 5.2, 6.75, 7.75, 6.05, cx + 20, 5.2, 6.75, 7.75, 6.05);

    // Subtle stainless fluted side trim + 4 sliding passenger door frames per car
    shell.addBox(cx, -3.0, 0, 39.6, 0.45, 15.8);
    for (const dx of [-13.8, -4.6, 4.6, 13.8]) {
      shell.addBox(cx + dx, 1.0, 0, 5.0, 7.8, 15.72);
    }

    // 2. Non-coplanar KAI livery waistband & upper cant-rail stripe
    livery.addBox(cx, -1.35, 0, 40.3, 2.2, 15.94);
    livery.addBox(cx, 5.15, 0, 40.2, 0.85, 15.84);

    // 3. Door windows & wide passenger saloon windows (proud of shell, zero overlap with livery)
    for (const dx of [-13.8, -4.6, 4.6, 13.8]) {
      win.addBox(cx + dx, 2.35, 0, 3.8, 3.3, 15.98);
    }
    for (const wx of [-9.2, 0, 9.2]) {
      win.addBox(cx + wx, 2.55, 0, 3.4, 2.75, 15.98);
    }

    // 4. Aerodynamic sloped rooftop HVAC pods (2 per car) with recessed dark louver bands
    for (const ax of [-9.8, 9.8]) {
      roof.addLongitudinalPrism(
        cx + ax - 6.0, 6.7, 8.15, 4.4, 3.5,
        cx + ax - 4.4, 6.7, 8.15, 4.4, 3.5,
      );
      roof.addBox(cx + ax, 7.42, 0, 8.8, 1.45, 7.6);
      roof.addLongitudinalPrism(
        cx + ax + 4.4, 6.7, 8.15, 4.4, 3.5,
        cx + ax + 6.0, 6.7, 8.15, 4.4, 3.5,
      );
      dark.addBox(cx + ax, 7.45, 0, 7.2, 0.65, 8.1);
    }

    // 5. Underframe chassis, VVVF equipment boxes, twin bogies & real wheelsets (bottom y = -7.1)
    dark.addBox(cx, -4.5, 0, 38.2, 2.3, 12.8);
    dark.addBox(cx - 2.5, -5.0, -4.5, 11.5, 1.8, 3.4);
    dark.addBox(cx + 3.0, -5.0, 4.5, 9.8, 1.8, 3.4);

    for (const bx of [-12.2, 12.2]) {
      const bCenter = cx + bx;
      // Bogie side frames & central bolster
      dark.addBox(bCenter, -5.35, -6.1, 9.6, 1.7, 1.4);
      dark.addBox(bCenter, -5.35, 6.1, 9.6, 1.7, 1.4);
      dark.addBox(bCenter, -5.2, 0, 3.2, 1.6, 12.4);
      // 2 wheelsets per bogie: radius 1.6 centered at y = -5.5 -> lowest vertex y = -7.1
      for (const wx of [-2.9, 2.9]) {
        dark.addOctWheelZ(bCenter + wx, -5.5, -5.4, 1.6, 1.2);
        dark.addOctWheelZ(bCenter + wx, -5.5, 5.4, 1.6, 1.2);
        dark.addOctWheelZ(bCenter + wx, -5.5, 0, 0.55, 10.6);
      }
    }
  }

  // Pleated rubber articulated gangways between cars (3 bellows ribs per gap)
  for (const gx of gangwayCenters) {
    for (const rib of [-1.6, 0, 1.6]) {
      dark.addBox(gx + rib, 1.2, 0, 1.1, 8.6, 11.4);
    }
    dark.addBox(gx, 1.2, 0, 5.2, 7.8, 10.2);
  }

  // High-voltage roof busbar conduit + insulators spanning cars 2 & 3
  roof.addBox(0, 7.05, -3.2, 72, 0.45, 0.7);
  for (const ix of [-32, -16, 16, 32]) {
    dark.addBox(ix, 6.85, -3.2, 0.9, 0.65, 1.1);
  }

  // Authentic diamond-frame pantographs on cars 2 & 3
  for (const px of pantoCenters) {
    // Base frame + ceramic insulator mounts
    dark.addBox(px, 6.95, 0, 6.4, 0.55, 8.0);
    // Lower V-arms rising outward (-X & +X) from y=7.1 to y=8.9
    dark.addRotatedBoxZ(px - 1.4, 8.0, -2.2, 3.8, 0.45, 0.55, -0.58);
    dark.addRotatedBoxZ(px - 1.4, 8.0, 2.2, 3.8, 0.45, 0.55, -0.58);
    dark.addRotatedBoxZ(px + 1.4, 8.0, -2.2, 3.8, 0.45, 0.55, 0.58);
    dark.addRotatedBoxZ(px + 1.4, 8.0, 2.2, 3.8, 0.45, 0.55, 0.58);
    // Upper diamond V-arms converging inward from y=8.9 to y=10.5
    dark.addRotatedBoxZ(px - 1.4, 9.7, -2.0, 3.6, 0.4, 0.5, 0.56);
    dark.addRotatedBoxZ(px - 1.4, 9.7, 2.0, 3.6, 0.4, 0.5, 0.56);
    dark.addRotatedBoxZ(px + 1.4, 9.7, -2.0, 3.6, 0.4, 0.5, -0.56);
    dark.addRotatedBoxZ(px + 1.4, 9.7, 2.0, 3.6, 0.4, 0.5, -0.56);
    // Twin carbon collector contact strips at y = 10.65
    dark.addBox(px - 0.55, 10.65, 0, 0.6, 0.35, 9.4);
    dark.addBox(px + 0.55, 10.65, 0, 0.6, 0.35, 9.4);
  }

  // Sculpted aerodynamic raked cab noses at front (+X) and rear (-X)
  for (const dir of [-1, 1] as const) {
    // Lower cab apron tapering cleanly toward nose tip (±92.0)
    shell.addLongitudinalPrism(
      dir * 87.5, -3.5, 0.65, 7.75, 7.75,
      dir * 92.0, -3.5, 0.65, 6.65, 6.85,
    );
    // Raked upper cab fascia sloping backward from ±91.8 at waist to ±88.4 at brow
    shell.addHexahedron(
      [dir === 1 ? 87.5 : -91.8, 0.65, -7.75],
      [dir === 1 ? 87.5 : -91.8, 0.65, 7.75],
      [dir === 1 ? 87.5 : -88.4, 5.4, 6.7],
      [dir === 1 ? 87.5 : -88.4, 5.4, -6.7],
      [dir === 1 ? 91.8 : -87.5, 0.65, -6.85],
      [dir === 1 ? 91.8 : -87.5, 0.65, 6.85],
      [dir === 1 ? 88.4 : -87.5, 5.4, 6.1],
      [dir === 1 ? 88.4 : -87.5, 5.4, -6.1],
    );
    // Tapered cab roof dome blending seamlessly into car roofline
    shell.addLongitudinalPrism(
      dir * 87.5, 5.4, 6.75, 7.2, 6.05,
      dir * 89.2, 5.4, 6.45, 6.3, 5.4,
    );

    // Non-overlapping KAI livery cab mask: lower bumper apron + left/right A-pillar cheek bands + top brow bar
    livery.addLongitudinalPrism(
      dir * 87.5, -2.55, 0.72, 7.92, 7.92,
      dir * 92.18, -2.55, 0.72, 6.82, 7.02,
    );
    // Left & right A-pillar cheek bands framing the open windshield area
    for (const side of [-1, 1] as const) {
      livery.addRotatedBoxZ(
        dir * 90.0, 2.9, side * 5.85,
        0.55, 4.9, 2.0,
        dir * 0.62,
      );
    }
    // Top destination-brow visor band
    livery.addBox(dir * 88.6, 5.05, 0, 1.5, 0.95, 12.6);

    // Twin driver cab windshields (left & right panes cleanly proud of raked fascia, separated by center mullion)
    for (const side of [-1, 1] as const) {
      win.addRotatedBoxZ(
        dir * 90.4, 2.6, side * 2.55,
        0.45, 3.25, 4.2,
        dir * 0.62,
      );
    }
    // Side cab driver windows
    win.addBox(dir * 84.5, 2.5, 0, 3.6, 2.8, 15.98);

    // Lower cowcatcher / obstacle deflector skirt & Scharfenberg coupler assembly
    dark.addLongitudinalPrism(
      dir * 87.5, -5.2, -3.5, 6.6, 7.1,
      dir * 91.9, -5.2, -3.5, 5.6, 6.2,
    );
    dark.addBox(dir * 92.4, -4.5, 0, 2.2, 1.25, 2.8);
    // Radio antenna fin on cab roof
    roof.addBox(dir * 85.2, 7.2, 0, 1.4, 1.0, 0.45);
  }

  // Crisp LED headlights, marker lamps, and cab destination matrix
  // Front (+X)
  light.addBox(92.25, -1.15, -4.2, 0.5, 1.1, 1.9, [1, 0.97, 0.82]);
  light.addBox(92.25, -1.15, 4.2, 0.5, 1.1, 1.9, [1, 0.97, 0.82]);
  light.addBox(92.2, 0.1, -5.6, 0.4, 0.55, 0.9, [1, 0.94, 0.72]);
  light.addBox(92.2, 0.1, 5.6, 0.4, 0.55, 0.9, [1, 0.94, 0.72]);
  light.addBox(89.4, 5.05, 0, 0.5, 0.75, 5.6, [1, 0.84, 0.42]);
  // Rear (-X)
  light.addBox(-92.25, -1.15, -4.2, 0.5, 1.1, 1.9, [1, 0.18, 0.18]);
  light.addBox(-92.25, -1.15, 4.2, 0.5, 1.1, 1.9, [1, 0.18, 0.18]);
  light.addBox(-89.4, 5.05, 0, 0.5, 0.7, 4.4, [0.95, 0.35, 0.25]);

  return {
    shellGeo: shell.toGeometry(),
    liveryGeo: livery.toGeometry(),
    darkGeo: dark.toGeometry(),
    roofGeo: roof.toGeometry(),
    winGeo: win.toGeometry(),
    lightGeo: light.toGeometry(),
  };
}

export function createTrains(
  scene: THREE.Scene,
  data: TrainData,
  project: (lat: number, lon: number) => { x: number; z: number },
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

  const shellMat = architecturalMaterial({
    color: 0xd4dae2,
    roughness: 0.36,
    metalness: 0.42,
    emissive: 0x000000,
    emissiveIntensity: 0,
  });
  const liveryMat = architecturalMaterial({
    roughness: 0.44,
    metalness: 0.16,
    emissive: 0x000000,
    emissiveIntensity: 0,
  });
  const darkMat = architecturalMaterial({
    color: 0x1c2028,
    roughness: 0.84,
    metalness: 0.24,
    emissive: 0x000000,
    emissiveIntensity: 0,
  });
  const roofMat = architecturalMaterial({
    color: 0x7c8591,
    roughness: 0.72,
    metalness: 0.16,
    emissive: 0x000000,
    emissiveIntensity: 0,
  });
  const winMat = architecturalMaterial({
    color: 0x101722,
    roughness: 0.14,
    metalness: 0.28,
    emissive: 0x000000,
    emissiveIntensity: 0,
  });
  const lightMat = new THREE.MeshBasicMaterial({ vertexColors: true });

  const shellMesh = new THREE.InstancedMesh(shellGeo, shellMat, ids.length);
  const liveryMesh = new THREE.InstancedMesh(liveryGeo, liveryMat, ids.length);
  const darkMesh = new THREE.InstancedMesh(darkGeo, darkMat, ids.length);
  const roofMesh = new THREE.InstancedMesh(roofGeo, roofMat, ids.length);
  const winMesh = new THREE.InstancedMesh(winGeo, winMat, ids.length);
  const lightMesh = new THREE.InstancedMesh(lightGeo, lightMat, ids.length);
  shellMesh.castShadow = true;
  shellMesh.receiveShadow = true;
  roofMesh.castShadow = true;
  const meshes = [shellMesh, liveryMesh, darkMesh, roofMesh, winMesh, lightMesh];

  const beaconGeo = new THREE.RingGeometry(94, 104, 40);
  const beaconMat = new THREE.MeshBasicMaterial({
    color: 0xededed,
    transparent: true,
    opacity: 0.88,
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
  let userSizeScale = 1.0;

  function syncBeacon() {
    const entry = selectedId ? activeById.get(selectedId) : undefined;
    if (!entry || !entry.visible) {
      beaconMesh.visible = false;
      return;
    }
    const sizeFactor = Math.max(0.7, userSizeScale * 0.85 + 0.15);
    const ringScale = (1 + 0.55 * currentOverviewS) * sizeFactor;
    beaconMesh.visible = true;
    beaconMesh.position.set(entry.x, entry.railTopY + 1.5, entry.z);
    beaconMesh.scale.set(ringScale, ringScale, 1);
    beaconMat.opacity = 0.88;
  }

  function update(simMinutes: number, cameraDistance?: number) {
    lastSimMinutes = simMinutes;
    lastCameraDistance = cameraDistance;
    const overview = overviewFactors(cameraDistance);
    currentOverviewS = overview.s;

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
        let lo = 0,
          hi = stops.length - 1;
        while (lo < hi) {
          const mid = (lo + hi + 1) >> 1;
          if (stops[mid]!.min <= t) lo = mid;
          else hi = mid - 1;
        }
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
        x += -dz * LANE;
        z += dx * LANE;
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
      shellMat.emissiveIntensity = n * 0.12;
      liveryMat.emissive.setHex(0x202636);
      liveryMat.emissiveIntensity = n * 0.18;
      roofMat.emissive.setHex(0x334155);
      roofMat.emissiveIntensity = n * 0.08;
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
