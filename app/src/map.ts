import * as THREE from 'three';
import { project } from './geo';
import { architecturalMaterial } from './toon';
import { buildSharedEdgeMap, computeSegmentOffsetPoints } from './corridor';

export interface Station {
  id: string;
  name: string;
  lat: number;
  lon: number;
  lines: string[];
  closed?: string;
}

export interface LineInfo {
  label: string;
  color: string;
  stations: string[];
  segments?: string[][];
}

export type HoverHit =
  | { type: 'station'; id: string; x: number; y: number }
  | { type: 'train'; id: string; x: number; y: number }
  | null;

type LabelTier = 'major' | 'regular' | 'closed';

interface LabelEntry {
  station: Station;
  el: HTMLButtonElement;
  anchor: THREE.Vector3;
  tier: LabelTier;
  interchange: boolean;
  isTerminal: boolean;
  w: number;
  h: number;
  measured: boolean;
  visible: boolean;
  lastX: number;
  lastY: number;
}

interface CandidateLabel {
  entry: LabelEntry;
  sx: number;
  sy: number;
  priority: number;
}

interface PlacedRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

interface StationPart {
  mesh: THREE.Mesh;
  activeMat: THREE.Material;
  dimMat: THREE.Material;
}

interface StationVisual {
  station: Station;
  parts: StationPart[];
}

function formatClosedLabel(name: string, lang: 'id' | 'en'): string {
  return `${name} (${lang === 'en' ? 'closed' : 'tutup'})`;
}

function estimateLabelWidth(labelText: string, dotsCount: number): number {
  return Math.max(64, Math.ceil(labelText.length * 7.2 + 24 + dotsCount * 9));
}

function createLabelElement(
  station: Station,
  tier: LabelTier,
  lineColors: string[],
  closed: boolean,
  lang: 'id' | 'en',
  coarsePointer: boolean,
  onSelect: (id: string | null) => void,
  onHover?: (hit: HoverHit) => void,
): { el: HTMLButtonElement; labelText: string } {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = `st-label st-label--${tier}`;
  el.style.position = 'absolute';
  el.style.left = '0';
  el.style.top = '0';
  el.style.pointerEvents = coarsePointer ? 'none' : 'auto';
  el.style.display = 'none';

  const labelText = closed ? formatClosedLabel(station.name, lang) : station.name;
  const nameSpan = document.createElement('span');
  nameSpan.className = 'st-label-name';
  nameSpan.textContent = labelText;
  el.appendChild(nameSpan);

  if (!closed && lineColors.length > 0) {
    const dotsSpan = document.createElement('span');
    dotsSpan.className = 'st-label-dots';
    for (const color of lineColors) {
      const dot = document.createElement('i');
      dot.className = 'st-label-dot';
      dot.style.background = color;
      dotsSpan.appendChild(dot);
    }
    el.appendChild(dotsSpan);
  }

  el.addEventListener('click', (e) => {
    e.stopPropagation();
    onSelect(station.id);
  });
  el.addEventListener('pointerenter', (e) => {
    if (e.pointerType !== 'mouse') return;
    onHover?.({ type: 'station', id: station.id, x: e.clientX, y: e.clientY });
  });
  el.addEventListener('pointerleave', (e) => {
    if (e.pointerType !== 'mouse') return;
    onHover?.(null);
  });

  return { el, labelText };
}

/**
 * Build a flat-top architectural ribbon extrusion along a curve with an
 * `aSideDir` vertex attribute so the vertex shader can widen track beds and
 * rails smoothly at overview zoom while staying exact gauge up close.
 */
function buildTrackRibbonGeometry(
  curve: THREE.CatmullRomCurve3,
  segments: number,
  halfWidth: number,
  height: number,
  yCenter: number,
): THREE.BufferGeometry {
  const pts = curve.getSpacedPoints(segments);
  const n = pts.length;
  const segNormals: Array<{ nx: number; nz: number }> = [];
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[i]!;
    const p1 = pts[i + 1]!;
    const dx = p1.x - p0.x;
    const dz = p1.z - p0.z;
    const len = Math.hypot(dx, dz) || 1;
    segNormals.push({ nx: -dz / len, nz: dx / len });
  }

  const miterNormals: Array<{ nx: number; nz: number }> = [];
  for (let i = 0; i < n; i++) {
    const nPrev = segNormals[Math.max(0, i - 1)]!;
    const nNext = segNormals[Math.min(segNormals.length - 1, i)]!;
    let mx = nPrev.nx + nNext.nx;
    let mz = nPrev.nz + nNext.nz;
    const mLen = Math.hypot(mx, mz) || 1;
    mx /= mLen;
    mz /= mLen;
    const dot = mx * nNext.nx + mz * nNext.nz;
    const miterScale = 1 / Math.max(0.6, dot);
    miterNormals.push({ nx: mx * miterScale, nz: mz * miterScale });
  }

  const quadCount = (n - 1) * 3;
  const vertCount = quadCount * 6;
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const sideDirs = new Float32Array(vertCount * 3);

  const yTop = yCenter + height * 0.5;
  const yBot = yCenter - height * 0.5;
  let ptr = 0;

  function pushVert(
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    sdx: number,
    sdz: number,
  ) {
    const o = ptr * 3;
    positions[o] = x;
    positions[o + 1] = y;
    positions[o + 2] = z;
    normals[o] = nx;
    normals[o + 1] = ny;
    normals[o + 2] = nz;
    sideDirs[o] = sdx;
    sideDirs[o + 1] = 0;
    sideDirs[o + 2] = sdz;
    ptr++;
  }

  function pushQuad(
    ax: number, ay: number, az: number, asx: number, asz: number,
    bx: number, by: number, bz: number, bsx: number, bsz: number,
    cx: number, cy: number, cz: number, csx: number, csz: number,
    dx: number, dy: number, dz: number, dsx: number, dsz: number,
    nx: number, ny: number, nz: number,
  ) {
    pushVert(ax, ay, az, nx, ny, nz, asx, asz);
    pushVert(bx, by, bz, nx, ny, nz, bsx, bsz);
    pushVert(cx, cy, cz, nx, ny, nz, csx, csz);
    pushVert(ax, ay, az, nx, ny, nz, asx, asz);
    pushVert(cx, cy, cz, nx, ny, nz, csx, csz);
    pushVert(dx, dy, dz, nx, ny, nz, dsx, dsz);
  }

  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[i]!;
    const p1 = pts[i + 1]!;
    const m0 = miterNormals[i]!;
    const m1 = miterNormals[i + 1]!;
    const sn = segNormals[i]!;

    const s0x = m0.nx * halfWidth;
    const s0z = m0.nz * halfWidth;
    const s1x = m1.nx * halfWidth;
    const s1z = m1.nz * halfWidth;

    const l0x = p0.x - s0x;
    const l0z = p0.z - s0z;
    const r0x = p0.x + s0x;
    const r0z = p0.z + s0z;
    const l1x = p1.x - s1x;
    const l1z = p1.z - s1z;
    const r1x = p1.x + s1x;
    const r1z = p1.z + s1z;

    pushQuad(
      l0x, yTop, l0z, -s0x, -s0z,
      r0x, yTop, r0z, s0x, s0z,
      r1x, yTop, r1z, s1x, s1z,
      l1x, yTop, l1z, -s1x, -s1z,
      0, 1, 0,
    );

    pushQuad(
      l0x, yBot, l0z, -s0x, -s0z,
      l0x, yTop, l0z, -s0x, -s0z,
      l1x, yTop, l1z, -s1x, -s1z,
      l1x, yBot, l1z, -s1x, -s1z,
      -sn.nx, 0, -sn.nz,
    );

    pushQuad(
      r0x, yTop, r0z, s0x, s0z,
      r0x, yBot, r0z, s0x, s0z,
      r1x, yBot, r1z, s1x, s1z,
      r1x, yTop, r1z, s1x, s1z,
      sn.nx, 0, sn.nz,
    );
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('aSideDir', new THREE.BufferAttribute(sideDirs, 3));
  geo.computeBoundingSphere();
  return geo;
}

function attachZoomWidthShader(
  mat: THREE.MeshStandardMaterial | THREE.MeshBasicMaterial,
  scaleUniform: { value: number },
): void {
  mat.customProgramCacheKey = () => `krl-track-width-${mat.type}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRailScale = scaleUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec3 aSideDir;
        uniform float uRailScale;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        transformed.xz += aSideDir.xz * (uRailScale - 1.0);`,
      );
  };
}

function computeStationAngle(
  st: Station,
  stations: Record<string, Station>,
  lines: Record<string, LineInfo>,
): number {
  const primaryKey = st.lines[0];
  const primary = primaryKey ? lines[primaryKey] : undefined;
  const seqs = primary ? (primary.segments ?? [primary.stations]) : [];
  for (const seq of seqs) {
    const idx = seq.indexOf(st.id);
    if (idx === -1) continue;
    const prevId = idx > 0 ? seq[idx - 1] : undefined;
    const nextId = idx + 1 < seq.length ? seq[idx + 1] : undefined;
    const prevSt = prevId ? stations[prevId] : undefined;
    const nextSt = nextId ? stations[nextId] : undefined;
    const a = prevSt ?? st;
    const b = nextSt ?? st;
    if (a.id !== b.id) {
      const pa = project(a.lat, a.lon);
      const pb = project(b.lat, b.lon);
      const dx = pb.x - pa.x;
      const dz = pb.z - pa.z;
      if (Math.hypot(dx, dz) > 1) {
        return Math.atan2(-dz, dx);
      }
    }
  }
  return 0;
}

export function createMap(
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  dom: HTMLElement,
  stations: Record<string, Station>,
  lines: Record<string, LineInfo>,
  onSelect: (id: string | null) => void,
  pickTrain?: (raycaster: THREE.Raycaster) => string | null,
  onSelectTrain?: (id: string) => void,
  onHover?: (hit: HoverHit) => void,
) {
  const group = new THREE.Group();
  scene.add(group);

  const railScaleUniform = { value: 1.0 };
  const lineMeshes = new Map<string, THREE.Mesh[]>();
  const railMaterials: Array<{ mat: THREE.MeshStandardMaterial; isAirport: boolean }> = [];
  const terminalIds = new Set<string>();

  const bedMat = architecturalMaterial({
    color: 0x1c2026,
    roughness: 0.92,
    metalness: 0.04,
  });
  attachZoomWidthShader(bedMat, railScaleUniform);

  const bedDimMat = architecturalMaterial({
    color: 0x1c2026,
    roughness: 0.92,
    metalness: 0.04,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
  });
  attachZoomWidthShader(bedDimMat, railScaleUniform);

  const edgeLines = buildSharedEdgeMap(lines, (id) => Boolean(stations[id]));

  Object.entries(lines).forEach(([lineKey, line], i) => {
    const segments = line.segments ?? [line.stations];
    const meshes: THREE.Mesh[] = [];
    const isAirportBranch = lineKey === 'bst';
    const railMat = architecturalMaterial({
      color: line.color,
      emissive: line.color,
      emissiveIntensity: isAirportBranch ? 0.28 : 0.44,
      roughness: 0.42,
      metalness: 0.12,
    });
    attachZoomWidthShader(railMat, railScaleUniform);
    railMaterials.push({ mat: railMat, isAirport: isAirportBranch });

    const railDimMat = architecturalMaterial({
      color: line.color,
      emissive: line.color,
      emissiveIntensity: 0.1,
      roughness: 0.5,
      metalness: 0.08,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
    });
    attachZoomWidthShader(railDimMat, railScaleUniform);

    for (const seg of segments) {
      const validStations = seg
        .map((code) => stations[code])
        .filter((s): s is Station => !!s);
      if (validStations.length > 0) {
        const first = validStations[0];
        const last = validStations[validStations.length - 1];
        if (first) terminalIds.add(first.id);
        if (last) terminalIds.add(last.id);
      }
      if (validStations.length < 2) continue;

      const validIds = validStations.map((s) => s.id);
      const rawXZ = validStations.map((s) => project(s.lat, s.lon));
      const offsetXZ = computeSegmentOffsetPoints(lineKey, validIds, rawXZ, edgeLines);

      const curvePts = offsetXZ.map((p) => new THREE.Vector3(p.x, 0, p.z));
      const curve = new THREE.CatmullRomCurve3(curvePts, false, 'catmullrom', 0.05);
      const segCount = Math.max(24, offsetXZ.length * 10);

      // Place Soekarno-Hatta grey branch slightly lower/slimmer so it never washes out Cikarang/Tangerang on shared corridors
      const bedHalfW = isAirportBranch ? 6.8 : 8.0;
      const bedY = isAirportBranch ? 5.6 : 6.4 + i * 0.3;
      const railHalfW = isAirportBranch ? 3.2 : 4.5;
      const railY = isAirportBranch ? 10.2 : 11.8 + i * 0.4;

      const bedMesh = new THREE.Mesh(
        buildTrackRibbonGeometry(curve, segCount, bedHalfW, 3.0, bedY),
        bedMat,
      );
      bedMesh.userData.isBed = true;
      bedMesh.userData.activeMat = bedMat;
      bedMesh.userData.dimMat = bedDimMat;
      bedMesh.frustumCulled = false;
      bedMesh.renderOrder = 12;
      bedMesh.receiveShadow = true;

      const railMesh = new THREE.Mesh(
        buildTrackRibbonGeometry(curve, segCount, railHalfW, 3.4, railY),
        railMat,
      );
      railMesh.userData.isBed = false;
      railMesh.userData.activeMat = railMat;
      railMesh.userData.dimMat = railDimMat;
      railMesh.frustumCulled = false;
      railMesh.renderOrder = isAirportBranch ? 12 : 13;
      railMesh.castShadow = false;
      railMesh.receiveShadow = true;

      group.add(bedMesh, railMesh);
      meshes.push(bedMesh, railMesh);
    }
    lineMeshes.set(lineKey, meshes);
  });

  const markers: THREE.Mesh[] = [];
  const stationCenters: Array<{ id: string; center: THREE.Vector3 }> = [];
  const stationVisuals: StationVisual[] = [];
  const labels: LabelEntry[] = [];
  const labelById = new Map<string, LabelEntry>();
  let currentLang: 'id' | 'en' = 'id';
  const coarseQuery =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(pointer: coarse)')
      : null;
  let isCoarsePointer = Boolean(coarseQuery?.matches);
  coarseQuery?.addEventListener?.('change', (e) => {
    isCoarsePointer = e.matches;
    const pe = isCoarsePointer ? 'none' : 'auto';
    for (const entry of labels) {
      entry.el.style.pointerEvents = pe;
    }
  });

  document.getElementById('station-labels')?.remove();
  const labelLayer = document.createElement('div');
  labelLayer.id = 'station-labels';
  labelLayer.style.position = 'fixed';
  labelLayer.style.inset = '0';
  labelLayer.style.pointerEvents = 'none';
  labelLayer.style.overflow = 'hidden';
  labelLayer.style.zIndex = '4';
  labelLayer.style.display = 'block';
  const hudEl = document.getElementById('hud');
  if (hudEl?.parentNode) {
    hudEl.parentNode.insertBefore(labelLayer, hudEl);
  } else {
    document.body.appendChild(labelLayer);
  }

  // --- Shared Architectural Station Geometries (sized with full 84m-114m clear trackway for 2.5x trains) ---
  // Regular KRL station: split outer platforms at z = +-52, columns, pitched butterfly canopies, elevated JPO overpass
  const regPlatformGeo = new THREE.BoxGeometry(148, 18, 20);
  const regSafetyGeo = new THREE.BoxGeometry(148, 0.8, 1.8);
  const regPillarGeo = new THREE.BoxGeometry(3.2, 38, 3.2);
  const regCanopyGeo = new THREE.BoxGeometry(138, 3.2, 24);
  const regFasciaGeo = new THREE.BoxGeometry(140, 2.8, 2.0);
  const regLightStripGeo = new THREE.BoxGeometry(126, 1.2, 4.0);
  const regJpoDeckGeo = new THREE.BoxGeometry(18, 7.5, 92);
  const regJpoGlassGeo = new THREE.BoxGeometry(19, 4.2, 82);
  const regStairCoreGeo = new THREE.BoxGeometry(12, 48, 10);

  // Interchange hub station (Manggarai, Tanah Abang, Duri, etc.): 196m outer platforms at z = +-68,
  // 5 portal arch trusses, vaulted dual-slope hall roof, glowing skylight clerestory, transverse concourse
  const intPlazaGeo = new THREE.BoxGeometry(208, 4, 160);
  const intPlatformGeo = new THREE.BoxGeometry(196, 18, 22);
  const intSafetyGeo = new THREE.BoxGeometry(196, 0.8, 2.0);
  const intPortalLegGeo = new THREE.BoxGeometry(4.5, 58, 4.5);
  const intPortalBeamGeo = new THREE.BoxGeometry(4.8, 5.5, 138);
  const intRoofSlopeGeo = new THREE.BoxGeometry(188, 3.8, 72);
  const intClerestoryGeo = new THREE.BoxGeometry(178, 7, 22);
  const intMezzanineGeo = new THREE.BoxGeometry(32, 9, 148);
  const intMezzGlassGeo = new THREE.BoxGeometry(33.5, 5.2, 138);
  const intAccentFasciaGeo = new THREE.BoxGeometry(190, 2.8, 2.2);
  const ringGeo = new THREE.RingGeometry(112, 120, 48);

  // Closed station (Karet)
  const closedPlatformGeo = new THREE.BoxGeometry(84, 12, 12);
  const closedFrameGeo = new THREE.BoxGeometry(72, 2.5, 68);

  // --- Architectural Station Materials ---
  const baseMat = architecturalMaterial({ color: 0x353a44, roughness: 0.9, metalness: 0.06 });
  const baseDimMat = architecturalMaterial({
    color: 0x353a44,
    roughness: 0.9,
    transparent: true,
    opacity: 0.2,
    depthWrite: false,
  });
  const plazaMat = architecturalMaterial({ color: 0x262a31, roughness: 0.94, metalness: 0.02 });
  const plazaDimMat = architecturalMaterial({
    color: 0x262a31,
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
  });
  const steelMat = architecturalMaterial({ color: 0x20252e, roughness: 0.62, metalness: 0.45 });
  const steelDimMat = architecturalMaterial({
    color: 0x20252e,
    transparent: true,
    opacity: 0.2,
    depthWrite: false,
  });
  const safetyMat = architecturalMaterial({
    color: 0xd4a441,
    emissive: 0xd4a441,
    emissiveIntensity: 0.05,
    roughness: 0.78,
  });
  const safetyDimMat = architecturalMaterial({
    color: 0xd4a441,
    transparent: true,
    opacity: 0.18,
    depthWrite: false,
  });
  const canopyMat = architecturalMaterial({
    color: 0xd6dbe2,
    emissive: 0x1e2228,
    emissiveIntensity: 0.04,
    roughness: 0.58,
    metalness: 0.18,
  });
  const canopyDimMat = architecturalMaterial({
    color: 0xd6dbe2,
    emissive: 0x14171c,
    emissiveIntensity: 0.02,
    roughness: 0.65,
    transparent: true,
    opacity: 0.2,
    depthWrite: false,
  });
  const clerestoryMat = architecturalMaterial({
    color: 0x8a9bb0,
    emissive: 0xffd996,
    emissiveIntensity: 0.04,
    roughness: 0.28,
    metalness: 0.25,
  });
  const clerestoryDimMat = architecturalMaterial({
    color: 0x8a9bb0,
    transparent: true,
    opacity: 0.18,
    depthWrite: false,
  });
  const platformLightMat = architecturalMaterial({
    color: 0xf4e8ce,
    emissive: 0xffe4ad,
    emissiveIntensity: 0.05,
    roughness: 0.4,
  });
  const platformLightDimMat = architecturalMaterial({
    color: 0xf4e8ce,
    transparent: true,
    opacity: 0.15,
    depthWrite: false,
  });
  const hubAccentMat = architecturalMaterial({
    color: 0xe5484d,
    emissive: 0xe5484d,
    emissiveIntensity: 0.16,
    roughness: 0.45,
    metalness: 0.14,
  });
  const hubAccentDimMat = architecturalMaterial({
    color: 0xe5484d,
    transparent: true,
    opacity: 0.18,
    depthWrite: false,
  });
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xd4d4d8,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
  });
  const ringDimMat = new THREE.MeshBasicMaterial({
    color: 0xd4d4d8,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.08,
    depthWrite: false,
  });
  const closedMat = architecturalMaterial({ color: 0x4d525a, roughness: 0.92 });
  const closedDimMat = architecturalMaterial({
    color: 0x4d525a,
    transparent: true,
    opacity: 0.2,
    depthWrite: false,
  });

  const CANOPY_DAY_EMISSIVE = new THREE.Color(0x1e2228);
  const CANOPY_NIGHT_EMISSIVE = new THREE.Color(0xffe1a8);
  const capMaterials = new Map<
    string,
    { active: THREE.MeshStandardMaterial; dim: THREE.MeshStandardMaterial }
  >();
  function getCapMaterial(color: string) {
    let pair = capMaterials.get(color);
    if (!pair) {
      pair = {
        active: architecturalMaterial({
          color,
          emissive: color,
          emissiveIntensity: 0.16,
          roughness: 0.45,
          metalness: 0.12,
        }),
        dim: architecturalMaterial({
          color,
          transparent: true,
          opacity: 0.2,
          depthWrite: false,
        }),
      };
      capMaterials.set(color, pair);
    }
    return pair;
  }

  for (const st of Object.values(stations)) {
    const { x, z } = project(st.lat, st.lon);
    stationCenters.push({ id: st.id, center: new THREE.Vector3(x, 30, z) });

    const stationGroup = new THREE.Group();
    stationGroup.position.set(x, 0, z);
    stationGroup.rotation.y = computeStationAngle(st, stations, lines);
    group.add(stationGroup);

    const addPart = (
      parts: StationPart[],
      geo: THREE.BufferGeometry,
      activeMat: THREE.Material,
      dimMat: THREE.Material,
      px: number,
      py: number,
      pz: number,
      opts: { rotX?: number; clickable?: boolean; cast?: boolean; receive?: boolean } = {},
    ) => {
      const mesh = new THREE.Mesh(geo, activeMat);
      mesh.position.set(px, py, pz);
      if (opts.rotX) mesh.rotation.x = opts.rotX;
      if (opts.cast) mesh.castShadow = true;
      if (opts.receive) mesh.receiveShadow = true;
      if (opts.clickable !== false) {
        mesh.userData.stationId = st.id;
        markers.push(mesh);
      }
      stationGroup.add(mesh);
      parts.push({ mesh, activeMat, dimMat });
      return mesh;
    };

    if (st.closed) {
      const parts: StationPart[] = [];
      addPart(parts, closedPlatformGeo, closedMat, closedDimMat, 0, 6, -34, { receive: true });
      addPart(parts, closedPlatformGeo, closedMat, closedDimMat, 0, 6, 34, { receive: true });
      addPart(parts, closedFrameGeo, steelMat, steelDimMat, 0, 38, 0, { clickable: false });
      stationVisuals.push({ station: st, parts });

      const { el, labelText } = createLabelElement(
        st,
        'closed',
        [],
        true,
        currentLang,
        isCoarsePointer,
        onSelect,
        onHover,
      );
      labelLayer.appendChild(el);
      const entry: LabelEntry = {
        station: st,
        el,
        anchor: new THREE.Vector3(x, 48, z),
        tier: 'closed',
        interchange: false,
        isTerminal: false,
        w: estimateLabelWidth(labelText, 0),
        h: 24,
        measured: false,
        visible: false,
        lastX: NaN,
        lastY: NaN,
      };
      labels.push(entry);
      labelById.set(st.id, entry);
      continue;
    }

    const interchange = st.lines.length > 1;
    const parts: StationPart[] = [];

    if (interchange) {
      // Flush plaza deck + twin flanking concrete concourse platforms (clear 114m central zone)
      addPart(parts, intPlazaGeo, plazaMat, plazaDimMat, 0, 2, 0, { clickable: false, receive: true });
      for (const side of [-1, 1] as const) {
        addPart(parts, intPlatformGeo, baseMat, baseDimMat, 0, 9, side * 68, { cast: true, receive: true });
        addPart(parts, intSafetyGeo, safetyMat, safetyDimMat, 0, 18.4, side * 58, { clickable: false });
        addPart(parts, intAccentFasciaGeo, hubAccentMat, hubAccentDimMat, 0, 77, side * 74, { clickable: false });
        addPart(parts, regLightStripGeo, platformLightMat, platformLightDimMat, 0, 70, side * 64, { clickable: false });
      }

      // 5 monumental steel portal frames spanning the entire track corridor at y = 78m
      for (const px of [-74, -37, 0, 37, 74]) {
        addPart(parts, intPortalLegGeo, steelMat, steelDimMat, px, 47, -68, { cast: true, clickable: false });
        addPart(parts, intPortalLegGeo, steelMat, steelDimMat, px, 47, 68, { cast: true, clickable: false });
        addPart(parts, intPortalBeamGeo, steelMat, steelDimMat, px, 76, 0, { cast: true, clickable: false });
      }

      // Twin pitched hall roof planes + raised illuminated clerestory skylight spine
      addPart(parts, intRoofSlopeGeo, canopyMat, canopyDimMat, 0, 81.5, -39, {
        rotX: 0.12,
        cast: true,
        receive: true,
      });
      addPart(parts, intRoofSlopeGeo, canopyMat, canopyDimMat, 0, 81.5, 39, {
        rotX: -0.12,
        cast: true,
        receive: true,
      });
      addPart(parts, intClerestoryGeo, clerestoryMat, clerestoryDimMat, 0, 87, 0, { cast: true });

      // Transverse elevated concourse bridge spanning across platforms at y = 72m
      addPart(parts, intMezzanineGeo, baseMat, baseDimMat, 0, 72.5, 0, { cast: true });
      addPart(parts, intMezzGlassGeo, clerestoryMat, clerestoryDimMat, 0, 72.5, 0);

      const ring = addPart(parts, ringGeo, ringMat, ringDimMat, 0, 4.5, 0, {
        rotX: -Math.PI / 2,
        clickable: false,
      });
      ring.rotation.x = -Math.PI / 2;
    } else {
      // Split outer platforms at z = +-52 (84m wide track clearance), steel pillars, butterfly canopies & JPO bridge
      const primaryColor =
        st.lines.map((k) => lines[k]?.color).find((c): c is string => !!c) ?? '#94a3b8';
      const capPair = getCapMaterial(primaryColor);

      for (const side of [-1, 1] as const) {
        addPart(parts, regPlatformGeo, baseMat, baseDimMat, 0, 9, side * 52, { cast: true, receive: true });
        addPart(parts, regSafetyGeo, safetyMat, safetyDimMat, 0, 18.4, side * 43, { clickable: false });
        for (const px of [-54, -27, 0, 27, 54]) {
          addPart(parts, regPillarGeo, steelMat, steelDimMat, px, 37, side * 52, {
            cast: true,
            clickable: false,
          });
        }
        addPart(parts, regCanopyGeo, canopyMat, canopyDimMat, 0, 57, side * 52, {
          rotX: side * 0.12,
          cast: true,
          receive: true,
        });
        addPart(parts, regFasciaGeo, capPair.active, capPair.dim, 0, 58.2, side * 63.5);
        addPart(parts, regLightStripGeo, platformLightMat, platformLightDimMat, 0, 54.5, side * 50, {
          clickable: false,
        });
        addPart(parts, regStairCoreGeo, steelMat, steelDimMat, 0, 42, side * 54, {
          cast: true,
          clickable: false,
        });
      }

      // Elevated pedestrian JPO footbridge spanning above the tracks at y = 72m
      addPart(parts, regJpoDeckGeo, baseMat, baseDimMat, 0, 72, 0, { cast: true });
      addPart(parts, regJpoGlassGeo, clerestoryMat, clerestoryDimMat, 0, 72, 0);
    }

    stationVisuals.push({ station: st, parts });

    const lineColors = st.lines
      .map((k) => lines[k]?.color)
      .filter((c): c is string => !!c);
    const isTerminal = terminalIds.has(st.id);
    const tier: LabelTier = interchange || isTerminal ? 'major' : 'regular';
    const { el, labelText } = createLabelElement(
      st,
      tier,
      lineColors,
      false,
      currentLang,
      isCoarsePointer,
      onSelect,
      onHover,
    );
    labelLayer.appendChild(el);
    const entry: LabelEntry = {
      station: st,
      el,
      anchor: new THREE.Vector3(x, interchange ? 104 : 84, z),
      tier,
      interchange,
      isTerminal,
      w: estimateLabelWidth(labelText, lineColors.length),
      h: 24,
      measured: false,
      visible: false,
      lastX: NaN,
      lastY: NaN,
    };
    labels.push(entry);
    labelById.set(st.id, entry);
  }

  // Static architectural hairline selection reticle (sized for larger footprints)
  const selectionGroup = new THREE.Group();
  selectionGroup.visible = false;
  const selectionInnerMat = new THREE.MeshBasicMaterial({
    color: 0xededed,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
  });
  const selectionOuterMat = new THREE.MeshBasicMaterial({
    color: 0xe5484d,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.65,
    depthWrite: false,
  });
  const selectionInner = new THREE.Mesh(new THREE.RingGeometry(118, 125, 48), selectionInnerMat);
  selectionInner.rotation.x = -Math.PI / 2;
  const selectionOuter = new THREE.Mesh(new THREE.RingGeometry(134, 141, 48), selectionOuterMat);
  selectionOuter.rotation.x = -Math.PI / 2;
  selectionGroup.add(selectionInner, selectionOuter);
  group.add(selectionGroup);

  // Static muted amber hairline alert rings
  const alertGroup = new THREE.Group();
  group.add(alertGroup);
  const alertRingGeo = new THREE.RingGeometry(108, 117, 40);
  const alertRingMat = new THREE.MeshBasicMaterial({
    color: 0xd9a441,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
  });
  const alertMeshById = new Map<string, THREE.Mesh>();
  let selectedStationId: string | null = null;

  const routeGroup = new THREE.Group();
  group.add(routeGroup);

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let cachedViewRect: DOMRect | null = null;
  function getViewRect(): DOMRect {
    if (!cachedViewRect) cachedViewRect = dom.getBoundingClientRect();
    return cachedViewRect;
  }

  function castAt(e: MouseEvent | PointerEvent) {
    const rect = getViewRect();
    pointer.set(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1,
    );
    raycaster.setFromCamera(pointer, camera);
    return raycaster;
  }

  function pickStation(rc: THREE.Raycaster, isTouch = false): string | null {
    const hit = rc.intersectObjects(markers, false)[0];
    if (hit) {
      return (hit.object.userData.stationId as string) ?? null;
    }
    let bestId: string | null = null;
    let bestAngular = Infinity;
    for (const sc of stationCenters) {
      const dot =
        (sc.center.x - rc.ray.origin.x) * rc.ray.direction.x +
        (sc.center.y - rc.ray.origin.y) * rc.ray.direction.y +
        (sc.center.z - rc.ray.origin.z) * rc.ray.direction.z;
      if (dot <= 0) continue;
      const distToCam = rc.ray.origin.distanceTo(sc.center);
      const maxRadius = isTouch
        ? Math.max(120, Math.min(900, distToCam * 0.03))
        : Math.max(85, Math.min(700, distToCam * 0.022));
      const rayDist = rc.ray.distanceToPoint(sc.center);
      if (rayDist <= maxRadius) {
        const angular = rayDist / Math.max(distToCam, 1);
        if (angular < bestAngular) {
          bestAngular = angular;
          bestId = sc.id;
        }
      }
    }
    return bestId;
  }

  let downX = 0;
  let downY = 0;
  let downPointerType = 'mouse';
  dom.addEventListener('pointerdown', (e) => {
    downX = e.clientX;
    downY = e.clientY;
    downPointerType = e.pointerType;
  });
  dom.addEventListener('click', (e) => {
    const isTouch = downPointerType === 'touch' || isCoarsePointer;
    const threshold = downPointerType === 'touch' ? 14 : 6;
    if (Math.hypot(e.clientX - downX, e.clientY - downY) >= threshold) return;
    const rc = castAt(e);
    const train = pickTrain?.(rc);
    if (train && onSelectTrain) {
      onSelectTrain(train);
      return;
    }
    onSelect(pickStation(rc, isTouch));
  });
  let hoverRaf = 0;
  let pendingHoverEvent: PointerEvent | null = null;
  dom.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    pendingHoverEvent = e;
    if (hoverRaf) return;
    hoverRaf = requestAnimationFrame(() => {
      hoverRaf = 0;
      const ev = pendingHoverEvent;
      pendingHoverEvent = null;
      if (!ev) return;
      const rc = castAt(ev);
      const train = pickTrain?.(rc) ?? null;
      if (train) {
        dom.style.cursor = 'pointer';
        onHover?.({ type: 'train', id: train, x: ev.clientX, y: ev.clientY });
        return;
      }
      const stationId = pickStation(rc);
      dom.style.cursor = stationId ? 'pointer' : '';
      onHover?.(stationId ? { type: 'station', id: stationId, x: ev.clientX, y: ev.clientY } : null);
    });
  });
  dom.addEventListener('pointerleave', () => {
    pendingHoverEvent = null;
    if (hoverRaf) {
      cancelAnimationFrame(hoverRaf);
      hoverRaf = 0;
    }
    dom.style.cursor = '';
    onHover?.(null);
  });

  function clearRouteGroup() {
    while (routeGroup.children.length > 0) {
      const child = routeGroup.children[0];
      if (!child) break;
      routeGroup.remove(child);
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        if (Array.isArray(child.material)) {
          child.material.forEach((m) => m.dispose());
        } else {
          child.material.dispose();
        }
      }
    }
  }

  let labelsVisible = true;
  let labelLayerDisplayed = true;
  let activeLine: string | null = null;
  const tmpVec = new THREE.Vector3();
  const candidates: CandidateLabel[] = [];
  const placedRects: PlacedRect[] = [];
  const unmeasured: LabelEntry[] = [];
  const cachedExclusions: PlacedRect[] = [];
  let lastExclusionAt = -Infinity;
  let lastExclusionW = -1;
  let lastExclusionH = -1;
  let lastExclusionPanelOpen = false;
  let cachedHudEl: HTMLElement | null = hudEl;
  let cachedPlaybackEl: HTMLElement | null = null;
  let cachedPanelEl: HTMLElement | null = null;

  if (typeof window !== 'undefined') {
    window.addEventListener('resize', () => {
      cachedViewRect = null;
      lastExclusionAt = -Infinity;
    });
  }

  function refreshExclusions(nowMs: number, viewRect: DOMRect) {
    if (!cachedHudEl || !cachedHudEl.isConnected) cachedHudEl = document.getElementById('hud');
    if (!cachedPlaybackEl || !cachedPlaybackEl.isConnected) {
      cachedPlaybackEl = document.getElementById('playback');
    }
    if (!cachedPanelEl || !cachedPanelEl.isConnected) cachedPanelEl = document.getElementById('panel');

    const panelOpen = Boolean(cachedPanelEl?.classList.contains('open'));
    if (
      nowMs - lastExclusionAt < 250 &&
      viewRect.width === lastExclusionW &&
      viewRect.height === lastExclusionH &&
      panelOpen === lastExclusionPanelOpen
    ) {
      return;
    }

    lastExclusionAt = nowMs;
    lastExclusionW = viewRect.width;
    lastExclusionH = viewRect.height;
    lastExclusionPanelOpen = panelOpen;
    cachedExclusions.length = 0;

    if (document.body.classList.contains('zen-mode')) return;

    const targets: Array<HTMLElement | null> = [
      cachedHudEl,
      cachedPlaybackEl,
      panelOpen ? cachedPanelEl : null,
    ];
    for (const el of targets) {
      if (!el) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      cachedExclusions.push({
        left: r.left - viewRect.left,
        right: r.right - viewRect.left,
        top: r.top - viewRect.top,
        bottom: r.bottom - viewRect.top,
      });
    }
  }

  function hideLabel(entry: LabelEntry) {
    if (entry.visible) {
      entry.el.style.display = 'none';
      entry.visible = false;
    }
  }

  return {
    updateLabels(cameraDistance: number, timeMs?: number) {
      const tZoom = Math.max(0, Math.min(1, (cameraDistance - 1800) / (38000 - 1800)));
      railScaleUniform.value = 1.0 + 7.5 * Math.pow(tZoom, 0.78);

      const nowMs = timeMs ?? performance.now();

      if (!labelsVisible) {
        if (labelLayerDisplayed) {
          labelLayer.style.display = 'none';
          labelLayerDisplayed = false;
        }
        return;
      }
      if (!labelLayerDisplayed) {
        labelLayer.style.display = 'block';
        labelLayerDisplayed = true;
      }

      const rect = getViewRect();
      const viewW = rect.width;
      const viewH = rect.height;
      if (viewW <= 0 || viewH <= 0) return;

      const isNarrow = viewW <= 640;
      refreshExclusions(nowMs, rect);

      candidates.length = 0;
      placedRects.length = 0;
      for (const ex of cachedExclusions) placedRects.push(ex);
      unmeasured.length = 0;

      for (const entry of labels) {
        tmpVec.copy(entry.anchor).project(camera);
        if (tmpVec.z < -1 || tmpVec.z > 1) {
          hideLabel(entry);
          continue;
        }

        const sx = (tmpVec.x * 0.5 + 0.5) * viewW;
        const sy = (-tmpVec.y * 0.5 + 0.5) * viewH;
        if (sx < -80 || sx > viewW + 80 || sy < -40 || sy > viewH + 40) {
          hideLabel(entry);
          continue;
        }

        const isSelected = entry.station.id === selectedStationId;
        const onActiveLine = activeLine !== null && entry.station.lines.includes(activeLine);
        let eligible = isSelected;
        if (!eligible) {
          if (entry.tier === 'major') {
            eligible = cameraDistance < 75000;
          } else if (entry.tier === 'regular') {
            const regularLimit = isNarrow
              ? onActiveLine
                ? 22000
                : 14500
              : onActiveLine
                ? 40000
                : 24000;
            eligible = cameraDistance < regularLimit;
          } else {
            eligible = cameraDistance < 7000;
          }
        }
        if (!eligible) {
          hideLabel(entry);
          continue;
        }

        const priority =
          (isSelected ? 1000 : 0) +
          (onActiveLine ? 200 : 0) +
          (entry.interchange ? 120 : 0) +
          (entry.isTerminal ? 80 : 0) -
          tmpVec.z * 10;
        candidates.push({ entry, sx, sy, priority });
      }

      candidates.sort((a, b) => b.priority - a.priority);

      const padX = isNarrow ? 12 : 8;
      const padY = isNarrow ? 8 : 6;
      const maxVisible = isNarrow ? 14 : Infinity;
      let visibleCount = 0;
      for (const { entry, sx, sy } of candidates) {
        if (visibleCount >= maxVisible) {
          hideLabel(entry);
          continue;
        }
        const w = entry.w;
        const h = entry.h;
        const boxLeft = sx - w * 0.5;
        const boxRight = sx + w * 0.5;
        const boxTop = sy - 8 - h;
        const boxBottom = sy - 8;
        if (boxLeft < 20 || boxRight > viewW - 20 || boxTop < 20 || boxBottom > viewH - 20) {
          hideLabel(entry);
          continue;
        }

        const left = boxLeft - padX;
        const right = boxRight + padX;
        const top = boxTop - padY;
        const bottom = boxBottom + padY;

        let overlaps = false;
        for (const placed of placedRects) {
          if (left < placed.right && right > placed.left && top < placed.bottom && bottom > placed.top) {
            overlaps = true;
            break;
          }
        }
        if (overlaps) {
          hideLabel(entry);
          continue;
        }

        placedRects.push({ left, right, top, bottom });
        visibleCount++;
        const rx = Math.round(sx);
        const ry = Math.round(sy - 8);
        if (!entry.visible) {
          entry.el.style.display = 'inline-flex';
          entry.visible = true;
        }
        if (entry.lastX !== rx || entry.lastY !== ry) {
          entry.el.style.transform = `translate3d(${rx}px, ${ry}px, 0) translate(-50%, -100%)`;
          entry.lastX = rx;
          entry.lastY = ry;
        }
        if (!entry.measured) {
          unmeasured.push(entry);
        }
      }

      for (const entry of unmeasured) {
        const ow = entry.el.offsetWidth;
        const oh = entry.el.offsetHeight;
        if (ow > 0) entry.w = ow;
        if (oh > 0) entry.h = oh;
        entry.measured = true;
      }
    },

    setLang(lang: 'id' | 'en') {
      if (currentLang === lang) return;
      currentLang = lang;
      for (const entry of labels) {
        if (!entry.station.closed) continue;
        const text = formatClosedLabel(entry.station.name, lang);
        const nameSpan = entry.el.querySelector('.st-label-name');
        if (nameSpan) nameSpan.textContent = text;
        entry.w = estimateLabelWidth(text, 0);
        entry.measured = false;
      }
    },

    setActiveLine(lineKey: string | null) {
      activeLine = lineKey;
      for (const [key, meshes] of lineMeshes.entries()) {
        const active = lineKey === null || key === lineKey;
        for (const mesh of meshes) {
          mesh.material = active
            ? (mesh.userData.activeMat as THREE.Material)
            : (mesh.userData.dimMat as THREE.Material);
        }
      }
      for (const sv of stationVisuals) {
        const active = lineKey === null || sv.station.lines.includes(lineKey);
        for (const part of sv.parts) {
          part.mesh.material = active ? part.activeMat : part.dimMat;
        }
      }
      for (const entry of labels) {
        const active = lineKey === null || entry.station.lines.includes(lineKey);
        entry.el.classList.toggle('is-dimmed', !active);
      }
    },

    setSelectedStation(id: string | null) {
      const prevSelected = selectedStationId;
      const st = id ? stations[id] : undefined;
      selectedStationId = st ? id : null;
      if (prevSelected && prevSelected !== selectedStationId) {
        labelById.get(prevSelected)?.el.classList.remove('is-selected');
      }
      if (selectedStationId) {
        labelById.get(selectedStationId)?.el.classList.add('is-selected');
      }
      for (const [stationId, mesh] of alertMeshById) {
        mesh.visible = stationId !== selectedStationId;
      }
      if (!st) {
        selectionGroup.visible = false;
        return;
      }
      const { x, z } = project(st.lat, st.lon);
      selectionGroup.position.set(x, 22, z);
      selectionGroup.visible = true;
    },

    setLabelsVisible(visible: boolean) {
      labelsVisible = visible;
      if (!visible && labelLayerDisplayed) {
        labelLayer.style.display = 'none';
        labelLayerDisplayed = false;
      } else if (visible && !labelLayerDisplayed) {
        labelLayer.style.display = 'block';
        labelLayerDisplayed = true;
      }
    },

    setAlertsVisible(visible: boolean) {
      alertGroup.visible = visible;
    },

    setAlertStations(ids: Set<string>) {
      while (alertGroup.children.length > 0) {
        const child = alertGroup.children[0];
        if (child) alertGroup.remove(child);
      }
      alertMeshById.clear();

      for (const id of ids) {
        const st = stations[id];
        if (!st) continue;
        const { x, z } = project(st.lat, st.lon);
        const mesh = new THREE.Mesh(alertRingGeo, alertRingMat);
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(x, 21, z);
        mesh.visible = id !== selectedStationId;
        alertGroup.add(mesh);
        alertMeshById.set(id, mesh);
      }
    },

    setNightFactor(night: number) {
      const n = Math.max(0, Math.min(1, night));
      canopyMat.emissive.copy(CANOPY_DAY_EMISSIVE).lerp(CANOPY_NIGHT_EMISSIVE, n);
      canopyMat.emissiveIntensity = 0.04 + n * 0.22;
      clerestoryMat.emissiveIntensity = 0.04 + n * 0.72;
      platformLightMat.emissiveIntensity = 0.05 + n * 0.75;
      hubAccentMat.emissiveIntensity = 0.16 + n * 0.3;
      for (const { mat, isAirport } of railMaterials) {
        mat.emissiveIntensity = (isAirport ? 0.28 : 0.44) + n * (isAirport ? 0.26 : 0.4);
      }
      for (const pair of capMaterials.values()) {
        pair.active.emissiveIntensity = 0.16 + n * 0.32;
      }
    },

    setRouteHighlight(stationIds: string[] | null) {
      clearRouteGroup();
      if (!stationIds || stationIds.length < 2) return;
      const pts = stationIds
        .map((code) => stations[code])
        .filter((s): s is Station => !!s)
        .map((s) => {
          const { x, z } = project(s.lat, s.lon);
          return new THREE.Vector3(x, 0, z);
        });
      if (pts.length < 2) return;

      const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.05);
      const segs = Math.max(24, pts.length * 12);

      const casingMat = new THREE.MeshBasicMaterial({
        color: 0x181b20,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      });
      attachZoomWidthShader(casingMat, railScaleUniform);
      const casingMesh = new THREE.Mesh(
        buildTrackRibbonGeometry(curve, segs, 14, 2.0, 4.2),
        casingMat,
      );

      const routeMat = new THREE.MeshBasicMaterial({
        color: 0xededed,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
      });
      attachZoomWidthShader(routeMat, railScaleUniform);
      const routeMesh = new THREE.Mesh(
        buildTrackRibbonGeometry(curve, segs, 8.5, 2.4, 5.4),
        routeMat,
      );

      const centerMat = new THREE.MeshBasicMaterial({
        color: 0xe5484d,
        depthWrite: false,
      });
      attachZoomWidthShader(centerMat, railScaleUniform);
      const centerMesh = new THREE.Mesh(
        buildTrackRibbonGeometry(curve, segs, 3.2, 2.8, 6.2),
        centerMat,
      );

      casingMesh.frustumCulled = false;
      routeMesh.frustumCulled = false;
      centerMesh.frustumCulled = false;
      casingMesh.renderOrder = 14;
      routeMesh.renderOrder = 15;
      centerMesh.renderOrder = 16;
      routeGroup.add(casingMesh, routeMesh, centerMesh);
    },

    getLineBounds(lineKey: string): { center: THREE.Vector3; radius: number } | null {
      const line = lines[lineKey];
      if (!line) return null;

      const ids = new Set<string>();
      for (const seg of line.segments ?? [line.stations]) {
        for (const code of seg) ids.add(code);
      }
      if (ids.size === 0) {
        for (const st of Object.values(stations)) {
          if (st.lines.includes(lineKey)) ids.add(st.id);
        }
      }

      const pts: THREE.Vector3[] = [];
      for (const id of ids) {
        const st = stations[id];
        if (!st) continue;
        const { x, z } = project(st.lat, st.lon);
        pts.push(new THREE.Vector3(x, 14, z));
      }
      if (pts.length === 0) return null;

      const box = new THREE.Box3().setFromPoints(pts);
      const center = box.getCenter(new THREE.Vector3());
      let radius = 0;
      for (const pt of pts) {
        const d = pt.distanceTo(center);
        if (d > radius) radius = d;
      }
      return { center, radius: Math.max(radius, 1500) };
    },
  };
}
