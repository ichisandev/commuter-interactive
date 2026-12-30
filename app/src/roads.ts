import * as THREE from 'three';
import { project } from './geo';
import { fetchCachedJson } from './cache';

type RoadKind = 'toll' | 'arterial';

interface RoadEntry {
  name: string;
  kind: RoadKind;
  points: Array<[number, number]>;
}

interface RoadsData {
  roads?: RoadEntry[];
}

const TOLL_WIDTH = 22;
const TOLL_Y = 2.2;
const TOLL_DAY = new THREE.Color(0x5c6068);
const TOLL_NIGHT = new THREE.Color(0x262c36);

const ART_WIDTH = 14;
const ART_Y = 1.6;
const ART_DAY = new THREE.Color(0x52565e);
const ART_NIGHT = new THREE.Color(0x1e232c);

function buildRibbonGeometry(
  roads: RoadEntry[],
  width: number,
  y: number,
): THREE.BufferGeometry | null {
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const halfW = width * 0.5;

  for (const road of roads) {
    if (!Array.isArray(road.points) || road.points.length < 2) continue;

    const controlPts: THREE.Vector3[] = [];
    for (const pair of road.points) {
      if (!Array.isArray(pair) || pair.length < 2) continue;
      const lat = pair[0];
      const lon = pair[1];
      if (typeof lat !== 'number' || typeof lon !== 'number') continue;
      const { x, z } = project(lat, lon);
      controlPts.push(new THREE.Vector3(x, y, z));
    }
    if (controlPts.length < 2) continue;

    const curve = new THREE.CatmullRomCurve3(controlPts, false, 'centripetal', 0.2);
    const len = curve.getLength();
    if (len < 1) continue;

    const segments = Math.max(24, Math.min(220, Math.round(len / 350)));
    const sampled = curve.getSpacedPoints(segments);
    const baseVertex = positions.length / 3;

    let lastRx = 1;
    let lastRz = 0;

    for (let i = 0; i < sampled.length; i++) {
      const curr = sampled[i]!;
      const prev = sampled[Math.max(0, i - 1)]!;
      const next = sampled[Math.min(sampled.length - 1, i + 1)]!;

      const dx = next.x - prev.x;
      const dz = next.z - prev.z;
      const tLen = Math.hypot(dx, dz);

      let rx = lastRx;
      let rz = lastRz;
      if (tLen > 1e-5) {
        const tx = dx / tLen;
        const tz = dz / tLen;
        rx = -tz;
        rz = tx;
        lastRx = rx;
        lastRz = rz;
      }

      positions.push(
        curr.x - rx * halfW,
        y,
        curr.z - rz * halfW,
        curr.x + rx * halfW,
        y,
        curr.z + rz * halfW,
      );
      normals.push(0, 1, 0, 0, 1, 0);
    }

    for (let i = 0; i < sampled.length - 1; i++) {
      const l0 = baseVertex + i * 2;
      const r0 = l0 + 1;
      const l1 = l0 + 2;
      const r1 = l0 + 3;
      indices.push(l0, r0, r1, l0, r1, l1);
    }
  }

  if (positions.length === 0) return null;

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Loads Jakarta/Jabodetabek road corridors and renders them as subtle,
 * non-distracting low-elevation ribbon strips below the KRL rail network.
 */
export function createRoads(scene: THREE.Scene): {
  setVisible(visible: boolean): void;
  setNightFactor(night: number): void;
} {
  const group = new THREE.Group();
  group.name = 'jakarta-roads';
  group.visible = true;
  scene.add(group);

  const tollMat = new THREE.MeshBasicMaterial({
    color: TOLL_DAY.clone(),
    opacity: 0.52,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -0.25,
    polygonOffsetUnits: -18,
  });

  const arterialMat = new THREE.MeshBasicMaterial({
    color: ART_DAY.clone(),
    opacity: 0.36,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -0.25,
    polygonOffsetUnits: -16,
  });

  void (async () => {
    try {
      const data = await fetchCachedJson<RoadsData>('/data/roads.json');
      const entries = Array.isArray(data?.roads) ? data.roads : [];
      if (entries.length === 0) return;

      const tolls = entries.filter((r) => r.kind === 'toll');
      const arterials = entries.filter((r) => r.kind === 'arterial');

      const arterialGeo = buildRibbonGeometry(arterials, ART_WIDTH, ART_Y);
      if (arterialGeo) {
        const arterialMesh = new THREE.Mesh(arterialGeo, arterialMat);
        arterialMesh.name = 'jakarta-arterials';
        arterialMesh.renderOrder = 8;
        group.add(arterialMesh);
      }

      const tollGeo = buildRibbonGeometry(tolls, TOLL_WIDTH, TOLL_Y);
      if (tollGeo) {
        const tollMesh = new THREE.Mesh(tollGeo, tollMat);
        tollMesh.name = 'jakarta-tollways';
        tollMesh.renderOrder = 9;
        group.add(tollMesh);
      }
    } catch {
      // Fail silently if roads data is missing or invalid.
    }
  })();

  function setVisible(visible: boolean): void {
    group.visible = visible;
  }

  function setNightFactor(night: number): void {
    const t = Math.min(Math.max(night, 0), 1);
    tollMat.color.copy(TOLL_DAY).lerp(TOLL_NIGHT, t);
    arterialMat.color.copy(ART_DAY).lerp(ART_NIGHT, t);
  }

  return { setVisible, setNightFactor };
}
