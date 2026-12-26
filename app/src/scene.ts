import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { project } from './geo';
import { toonMaterial } from './toon';

type LatLon = readonly [number, number];

// Build a flat horizontal quad-strip BufferGeometry in XZ along a polyline.
// `offsetLeft` / `offsetRight` are signed offsets along the left-hand XZ normal
// N = (tz, -tx) (points seaward when tracing coastline SW -> N -> E).
// Requires offsetRight < offsetLeft so triangles remain wound front-facing (+Y).
function buildRibbonGeometry(
  pointsXZ: ReadonlyArray<{ x: number; z: number }>,
  offsetLeft: number,
  offsetRight: number,
  y: number,
): THREE.BufferGeometry {
  const n = pointsXZ.length;
  const positions = new Float32Array(n * 2 * 3);
  const normals = new Float32Array(n * 2 * 3);
  const indices: number[] = [];

  const segNormals: Array<{ nx: number; nz: number }> = [];
  for (let i = 0; i < n - 1; i++) {
    const p0 = pointsXZ[i]!;
    const p1 = pointsXZ[i + 1]!;
    const dx = p1.x - p0.x;
    const dz = p1.z - p0.z;
    const len = Math.hypot(dx, dz) || 1;
    // Left-hand normal in XZ (looking down from +Y): (dz, -dx)
    segNormals.push({ nx: dz / len, nz: -dx / len });
  }

  for (let i = 0; i < n; i++) {
    const nPrev = segNormals[Math.max(0, i - 1)]!;
    const nNext = segNormals[Math.min(segNormals.length - 1, i)]!;
    let mx = nPrev.nx + nNext.nx;
    let mz = nPrev.nz + nNext.nz;
    const mLen = Math.hypot(mx, mz) || 1;
    mx /= mLen;
    mz /= mLen;
    // Clamp miter scale so sharp corners never spike or fold
    const dot = mx * nNext.nx + mz * nNext.nz;
    const miterScale = 1 / Math.max(0.55, dot);
    const nx = mx * miterScale;
    const nz = mz * miterScale;

    const p = pointsXZ[i]!;
    const base = i * 6;
    // Left vertex (more positive along N)
    positions[base] = p.x + nx * offsetLeft;
    positions[base + 1] = y;
    positions[base + 2] = p.z + nz * offsetLeft;
    // Right vertex (less positive along N)
    positions[base + 3] = p.x + nx * offsetRight;
    positions[base + 4] = y;
    positions[base + 5] = p.z + nz * offsetRight;

    normals[base] = 0;
    normals[base + 1] = 1;
    normals[base + 2] = 0;
    normals[base + 3] = 0;
    normals[base + 4] = 1;
    normals[base + 5] = 0;

    if (i < n - 1) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      // Winding verified: (R0 -> R1 -> L0) has cross product (0, +1, 0)
      indices.push(b, d, a, d, c, a);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setIndex(indices);
  return geo;
}

function groundDecalMaterial(color: number, order: number): THREE.MeshToonMaterial {
  const mat = toonMaterial({ color });
  mat.depthWrite = false;
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = -order;
  mat.polygonOffsetUnits = -order;
  return mat;
}

// Project [lat, lon] loop into a smooth organic horizontal Shape mesh at height y.
function createOrganicLayer(
  latLons: ReadonlyArray<LatLon>,
  y: number,
  color: number,
  segments = 64,
  order = y < 0.4 ? 1 : y < 0.6 ? 2 : 3,
): THREE.Mesh {
  const pts2D = latLons.map(([lat, lon]) => {
    const p = project(lat, lon);
    // Shape lives in XY; rotated -90° about X maps shapeY -> -z
    return new THREE.Vector2(p.x, -p.z);
  });
  const first = pts2D[0];
  if (!first) return new THREE.Mesh();
  const curve = new THREE.SplineCurve([...pts2D, first]);
  const sampled = curve.getPoints(segments);
  const shape = new THREE.Shape(sampled);
  const mesh = new THREE.Mesh(
    new THREE.ShapeGeometry(shape),
    groundDecalMaterial(color, order),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = y;
  mesh.renderOrder = order;
  return mesh;
}

export function createScene() {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight);
  renderer.domElement.style.touchAction = 'none';
  const mount = document.getElementById('map-viewport') ?? document.body;
  mount.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b0e14);
  scene.fog = new THREE.Fog(0x0b0e14, 28000, 96000);

  const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 10, 260000);
  camera.position.set(0, 11500, 15000);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 0, 2500);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = 1.45;
  controls.minDistance = 90;
  controls.maxDistance = 90000;
  controls.update();

  // Rich tropical countryside green base terrain
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(420000, 420000),
    toonMaterial({ color: 0x4d7c52 }),
  );
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  // Real Northwest Java & Sunda Strait coastline polyline (SW -> N -> E)
  // Keeps Merak, Krenceng, Cilegon, Tonjong Baru, Karangantu, Soetta, Ancol, Priok on land.
  const coastLatLon: ReadonlyArray<LatLon> = [
    // West Sunda Strait coast
    [-6.80, 105.70],
    [-6.45, 105.82],
    [-6.25, 105.84],
    [-6.09, 105.87], // Anyer
    [-5.99, 105.94],
    [-5.93, 105.985], // Merak port (~1.3 km west of Merak station 105.997)
    [-5.885, 106.01], // Pulo Merak headland
    [-5.875, 106.08], // Bojonegara
    // Teluk Banten & Tangerang north coast
    [-5.98, 106.13],
    [-6.025, 106.17], // Karangantu bay (north of -6.039)
    [-6.01, 106.26],
    [-5.97, 106.38], // Kronjo
    [-6.00, 106.54], // Mauk
    [-6.015, 106.67], // Tanjung Pasir
    // Jakarta Bay
    [-6.095, 106.74], // PIK
    [-6.105, 106.79], // Pluit / Muara Angke
    [-6.115, 106.845], // Ancol (north of -6.128)
    [-6.095, 106.885], // Tanjung Priok (north of -6.111)
    [-6.095, 106.95], // Marunda
    // Bekasi & Karawang north coast
    [-6.02, 106.99],
    [-5.94, 107.02], // Muara Gembong
    [-5.99, 107.14],
    [-6.03, 107.30],
    [-6.08, 107.60],
    [-6.15, 108.40],
  ];

  // Smooth the coastline gently with centripetal Catmull-Rom (no overshoot)
  const coastControlXZ = coastLatLon.map(([lat, lon]) => {
    const p = project(lat, lon);
    return new THREE.Vector3(p.x, 0, p.z);
  });
  const coastCurve = new THREE.CatmullRomCurve3(coastControlXZ, false, 'centripetal', 0.5);
  const coastSampled = coastCurve.getSpacedPoints(140);
  const coastXZ = coastSampled.map((v) => ({ x: v.x, z: v.z }));

  // Deep Java Sea + Sunda Strait covering everything west & north of coastline
  // Shape lives in XY; rotated -90° about X maps shapeY = -z.
  const seaShape = new THREE.Shape();
  const firstCoast = coastXZ[0]!;
  const lastCoast = coastXZ[coastXZ.length - 1]!;
  seaShape.moveTo(firstCoast.x, -firstCoast.z);
  for (let i = 1; i < coastXZ.length; i++) {
    const c = coastXZ[i]!;
    seaShape.lineTo(c.x, -c.z);
  }
  seaShape.lineTo(240000, -lastCoast.z);
  seaShape.lineTo(240000, 240000);
  seaShape.lineTo(-240000, 240000);
  seaShape.lineTo(-240000, -240000);
  seaShape.lineTo(-160000, -240000);
  seaShape.closePath();

  const deepSea = new THREE.Mesh(
    new THREE.ShapeGeometry(seaShape),
    groundDecalMaterial(0x1c6da6, 4),
  );
  deepSea.rotation.x = -Math.PI / 2;
  deepSea.position.y = 0.52;
  deepSea.renderOrder = 4;
  scene.add(deepSea);

  // Shallower coastal water band hugging the shoreline
  const shallowSea = new THREE.Mesh(
    buildRibbonGeometry(coastXZ, 3400, -100, 0.62),
    groundDecalMaterial(0x2d8bc4, 5),
  );
  shallowSea.renderOrder = 5;
  scene.add(shallowSea);

  // Warm sand / harbor shoreline strip (~450m wide)
  const sandStrip = new THREE.Mesh(
    buildRibbonGeometry(coastXZ, 225, -225, 1.1),
    groundDecalMaterial(0xd8c38e, 6),
  );
  sandStrip.renderOrder = 6;
  scene.add(sandStrip);

  // Urban Jabodetabek & Banten fabric (smooth organic polygons)
  // 1. Greater Jakarta / Bekasi / Depok / Tangerang urban core (-6.11..-6.38, 106.62..107.04)
  scene.add(
    createOrganicLayer(
      [
        [-6.145, 106.63],
        [-6.125, 106.74],
        [-6.13, 106.84],
        [-6.12, 106.89],
        [-6.125, 106.96],
        [-6.18, 107.04],
        [-6.27, 107.03],
        [-6.34, 106.96],
        [-6.38, 106.85],
        [-6.36, 106.73],
        [-6.30, 106.64],
        [-6.22, 106.62],
      ],
      0.35,
      0x676f78,
      72,
    ),
  );

  // 2. Dense Central / South / West Jakarta inner core (-6.13..-6.27, 106.77..106.89)
  scene.add(
    createOrganicLayer(
      [
        [-6.135, 106.80],
        [-6.13, 106.86],
        [-6.15, 106.89],
        [-6.22, 106.89],
        [-6.27, 106.85],
        [-6.27, 106.79],
        [-6.22, 106.77],
        [-6.16, 106.77],
      ],
      0.46,
      0x59616a,
      56,
    ),
  );

  // 3. Cikarang industrial corridor (-6.23..-6.31, 107.05..107.19)
  scene.add(
    createOrganicLayer(
      [
        [-6.23, 107.06],
        [-6.235, 107.16],
        [-6.27, 107.19],
        [-6.31, 107.17],
        [-6.305, 107.07],
        [-6.265, 107.05],
      ],
      0.35,
      0x676f78,
      44,
    ),
  );

  // 4. Serang–Cilegon urban corridor (-6.00..-6.14, 106.01..106.19)
  scene.add(
    createOrganicLayer(
      [
        [-6.00, 106.02],
        [-5.995, 106.08],
        [-6.04, 106.15],
        [-6.09, 106.19],
        [-6.14, 106.17],
        [-6.135, 106.07],
        [-6.06, 106.01],
      ],
      0.35,
      0x676f78,
      48,
    ),
  );

  // 5. Bogor city patch (-6.56..-6.63, 106.76..106.84)
  scene.add(
    createOrganicLayer(
      [
        [-6.56, 106.78],
        [-6.57, 106.83],
        [-6.61, 106.84],
        [-6.63, 106.80],
        [-6.61, 106.76],
        [-6.58, 106.76],
      ],
      0.35,
      0x676f78,
      40,
    ),
  );

  // Lush urban green parks (y = 0.7)
  const parks: Array<{ lat: number; lon: number; rx: number; rz: number }> = [
    { lat: -6.175, lon: 106.827, rx: 0.0055, rz: 0.0055 }, // Monas
    { lat: -6.218, lon: 106.802, rx: 0.0065, rz: 0.005 },  // GBK Senayan
    { lat: -6.312, lon: 106.820, rx: 0.007, rz: 0.0065 },  // Ragunan
    { lat: -6.362, lon: 106.827, rx: 0.008, rz: 0.011 },   // UI Depok
    { lat: -6.597, lon: 106.799, rx: 0.0065, rz: 0.0055 }, // Kebun Raya Bogor
    { lat: -6.295, lon: 106.895, rx: 0.017, rz: 0.013 },   // Halim / TMII green belt
  ];
  for (const pk of parks) {
    const loop: LatLon[] = [];
    const lobes = 10;
    for (let i = 0; i < lobes; i++) {
      const a = (i / lobes) * Math.PI * 2;
      const wobble = 0.88 + 0.14 * Math.sin(i * 2.3);
      loop.push([
        pk.lat + Math.sin(a) * pk.rz * wobble,
        pk.lon + Math.cos(a) * pk.rx * wobble,
      ]);
    }
    scene.add(createOrganicLayer(loop, 0.7, 0x3e8c4c, 32));
  }

  // Soft low-poly southern mountain foothills (Gunung Salak & Gunung Gede-Pangrango)
  const foothillMat = toonMaterial({ color: 0x35623d });
  const foothills: Array<{ lat: number; lon: number; radius: number; height: number; sides: number; rot: number }> = [
    // Gunung Salak & surrounding ridges
    { lat: -6.71, lon: 106.73, radius: 10500, height: 2250, sides: 8, rot: 0.3 },
    { lat: -6.68, lon: 106.67, radius: 7200, height: 1250, sides: 7, rot: 1.1 },
    { lat: -6.73, lon: 106.81, radius: 7500, height: 1150, sides: 7, rot: 0.7 },
    // Gunung Gede-Pangrango & Puncak foothills
    { lat: -6.78, lon: 106.97, radius: 13000, height: 2950, sides: 9, rot: 0.5 },
    { lat: -6.72, lon: 106.93, radius: 8500, height: 1550, sides: 7, rot: 1.6 },
    { lat: -6.75, lon: 107.04, radius: 8800, height: 1450, sides: 7, rot: 2.1 },
  ];
  for (const fh of foothills) {
    const pos = project(fh.lat, fh.lon);
    const coneGeo = new THREE.ConeGeometry(fh.radius, fh.height, fh.sides).toNonIndexed();
    coneGeo.computeVertexNormals();
    const cone = new THREE.Mesh(coneGeo, foothillMat);
    cone.position.set(pos.x, 0.7 + fh.height / 2, pos.z);
    cone.rotation.y = fh.rot;
    scene.add(cone);
  }

  // Real rivers of Jakarta & Banten (y = 1.6, crisp river blue 0x2b86c6)
  const riverMat = groundDecalMaterial(0x2b86c6, 7);
  const rivers: Array<{ width: number; coords: ReadonlyArray<LatLon> }> = [
    {
      // Ciliwung River
      width: 170,
      coords: [
        [-6.62, 106.80],
        [-6.48, 106.82],
        [-6.39, 106.835],
        [-6.32, 106.845],
        [-6.275, 106.855],
        [-6.245, 106.862],
        [-6.208, 106.849],
        [-6.185, 106.838],
        [-6.168, 106.831],
        [-6.112, 106.838],
      ],
    },
    {
      // Banjir Kanal Barat (West Flood Canal)
      width: 160,
      coords: [
        [-6.208, 106.849],
        [-6.202, 106.822],
        [-6.186, 106.809],
        [-6.165, 106.793],
        [-6.105, 106.788],
      ],
    },
    {
      // Banjir Kanal Timur (East Flood Canal)
      width: 170,
      coords: [
        [-6.235, 106.898],
        [-6.215, 106.942],
        [-6.175, 106.952],
        [-6.095, 106.958],
      ],
    },
    {
      // Cisadane River
      width: 210,
      coords: [
        [-6.58, 106.71],
        [-6.32, 106.66],
        [-6.23, 106.64],
        [-6.178, 106.628],
        [-6.012, 106.632],
      ],
    },
    {
      // Kali Bekasi
      width: 165,
      coords: [
        [-6.31, 106.97],
        [-6.235, 107.002],
        [-6.12, 107.015],
        [-5.95, 107.015],
      ],
    },
    {
      // Ciujung River (Banten)
      width: 185,
      coords: [
        [-6.355, 106.25],
        [-6.21, 106.29],
        [-6.12, 106.28],
        [-5.99, 106.29],
      ],
    },
  ];
  for (const r of rivers) {
    const ctrl = r.coords.map(([lat, lon]) => {
      const p = project(lat, lon);
      return new THREE.Vector3(p.x, 0, p.z);
    });
    const curve = new THREE.CatmullRomCurve3(ctrl, false, 'centripetal', 0.5);
    const sampled = curve.getSpacedPoints(Math.max(40, r.coords.length * 14));
    const ribbonXZ = sampled.map((v) => ({ x: v.x, z: v.z }));
    const halfW = r.width / 2;
    const riverMesh = new THREE.Mesh(buildRibbonGeometry(ribbonXZ, halfW, -halfW, 1.6), riverMat);
    riverMesh.renderOrder = 7;
    scene.add(riverMesh);
  }

  // Thousand Islands dots + cartoon boats strictly in Jakarta Bay (north of -6.05, lon 106.68–106.98)
  const islandGeo = new THREE.CylinderGeometry(1, 1.3, 1, 10);
  const islandMat = toonMaterial({ color: 0x5cae52 });
  const islands = new THREE.InstancedMesh(islandGeo, islandMat, 14);
  const im = new THREE.Matrix4();
  const rng = (i: number) => {
    const s = Math.sin(i * 127.1) * 43758.5453;
    return s - Math.floor(s);
  };
  for (let i = 0; i < 14; i++) {
    const lat = -5.78 - rng(i + 50) * 0.21; // -5.78 to -5.99 (well north of -6.05)
    const lon = 106.68 + rng(i) * 0.26;     // 106.68 to 106.94 (open Jakarta Bay)
    const p = project(lat, lon);
    const r = 450 + rng(i + 99) * 950;
    im.makeScale(r, 220, r);
    im.setPosition(p.x, 100, p.z);
    islands.setMatrixAt(i, im);
  }
  islands.instanceMatrix.needsUpdate = true;
  islands.computeBoundingSphere();
  scene.add(islands);

  const boatHull = new THREE.BoxGeometry(500, 140, 180);
  const boatSailGeo = new THREE.ConeGeometry(140, 360, 4);
  const boatMat = toonMaterial({ color: 0xf2f2ee });
  const sailMat = toonMaterial({ color: 0xe2574c });
  const boats: Array<{ group: THREE.Group; phase: number; baseRot: number }> = [];
  for (let i = 0; i < 6; i++) {
    const boat = new THREE.Group();
    const hull = new THREE.Mesh(boatHull, boatMat);
    hull.position.y = 100;
    const sail = new THREE.Mesh(boatSailGeo, sailMat);
    sail.position.y = 350;
    boat.add(hull, sail);
    const lat = -5.94 - rng(i + 31) * 0.10; // -5.94 to -6.04 (north of -6.05)
    const lon = 106.74 + rng(i + 7) * 0.20; // 106.74 to 106.94 (open Jakarta Bay)
    const p = project(lat, lon);
    boat.position.set(p.x, 0, p.z);
    const baseRot = rng(i + 13) * Math.PI * 2;
    boat.rotation.y = baseRot;
    boat.scale.setScalar(0.55);
    scene.add(boat);
    boats.push({ group: boat, phase: rng(i + 73) * Math.PI * 2, baseRot });
  }

  addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(innerWidth, innerHeight);
  });

  let elapsed = 0;
  function update(dt = 0.016) {
    elapsed += Math.min(Math.max(dt, 0), 0.1);
    if (controls.enabled) controls.update();
    // Scale camera.near with distance to keep 24-bit depth precision sharp at overview altitudes
    const camDist = camera.position.distanceTo(controls.target);
    const desiredNear = Math.max(10, Math.min(250, camDist * 0.005));
    if (Math.abs(camera.near - desiredNear) > 0.5) {
      camera.near = desiredNear;
      camera.updateProjectionMatrix();
    }
    for (const b of boats) {
      b.group.position.y = Math.sin(elapsed * 1.4 + b.phase) * 8;
      b.group.rotation.z = Math.sin(elapsed * 1.1 + b.phase) * 0.04;
      b.group.rotation.y = b.baseRot + Math.sin(elapsed * 0.35 + b.phase) * 0.06;
    }
  }

  return { renderer, scene, camera, controls, update };
}
