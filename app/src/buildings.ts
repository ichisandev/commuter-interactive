import * as THREE from 'three';
import { toonMaterial } from './toon';
import { fetchCachedBinary } from './cache';

// Real OSM building footprints, baked by scripts/fetch_data.py to oriented
// boxes: [cx, cz, w, d, h, rot, r, g, b] float32 per building. Rail-corridor
// buildings are already excluded at bake time so tracks/stations stay clear.
export async function loadBuildings(parent: THREE.Object3D): Promise<number> {
  let buf: ArrayBuffer;
  try {
    buf = await fetchCachedBinary('/data/buildings.bin');
  } catch {
    return 0;
  }
  const n = Math.floor(buf.byteLength / 36);
  if (!n) return 0;
  const f = new Float32Array(buf, 0, n * 9);
  const box = new THREE.BoxGeometry(1, 1, 1);
  const mesh = new THREE.InstancedMesh(box, toonMaterial(), n);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const col = new THREE.Color();

  for (let i = 0; i < n; i++) {
    const o = i * 9;
    const cx = f[o]!;
    const cz = f[o + 1]!;
    const w = f[o + 2]!;
    const d = f[o + 3]!;
    const h = f[o + 4]!;
    const rot = f[o + 5]!;
    m.compose(
      pos.set(cx, h / 2, cz),
      q.setFromAxisAngle(up, -rot),
      scl.set(w, h, d),
    );
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, col.setRGB(f[o + 6]!, f[o + 7]!, f[o + 8]!, THREE.SRGBColorSpace));
  }

  mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) {
    mesh.instanceColor.setUsage(THREE.StaticDrawUsage);
    mesh.instanceColor.needsUpdate = true;
  }
  mesh.computeBoundingSphere();
  parent.add(mesh);
  return n;
}