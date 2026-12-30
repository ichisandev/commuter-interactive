import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { project } from './geo';
import { architecturalMaterial } from './toon';

type LatLon = readonly [number, number];

function seededHash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function createBoardGrainTexture(): THREE.DataTexture {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      // Subtle 3-4% mineral paper/stone luminance grain around neutral white
      const fine = seededHash(x * 19.3 + y * 97.7) - 0.5;
      const coarse =
        Math.sin((x / size) * Math.PI * 4) * Math.cos((y / size) * Math.PI * 4) * 0.25;
      const val = Math.round(248 + fine * 10 + coarse * 6);
      const clamped = Math.max(232, Math.min(255, val));
      data[idx] = clamped;
      data[idx + 1] = clamped;
      data[idx + 2] = Math.max(228, clamped - 2);
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(320, 320);
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// Build a flat horizontal quad-strip BufferGeometry in XZ along a polyline.
// `offsetLeft` / `offsetRight` are signed offsets along the left-hand XZ normal
// N = (tz, -tx) (points seaward when tracing coastline SW -> N -> E).
// `taperEnds` smoothly narrows the first and last 2 vertices down to 25% width
// so river channels never terminate as blunt thick paint strokes.
function buildRibbonGeometry(
  pointsXZ: ReadonlyArray<{ x: number; z: number }>,
  offsetLeft: number,
  offsetRight: number,
  y: number,
  taperEnds = false,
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
    const dot = mx * nNext.nx + mz * nNext.nz;
    const miterScale = 1 / Math.max(0.55, dot);
    const nx = mx * miterScale;
    const nz = mz * miterScale;

    let endScale = 1;
    if (taperEnds && n >= 6) {
      const edgeDist = Math.min(i, n - 1 - i);
      if (edgeDist === 0) endScale = 0.25;
      else if (edgeDist === 1) endScale = 0.55;
      else if (edgeDist === 2) endScale = 0.82;
    }

    const p = pointsXZ[i]!;
    const base = i * 6;
    positions[base] = p.x + nx * offsetLeft * endScale;
    positions[base + 1] = y;
    positions[base + 2] = p.z + nz * offsetLeft * endScale;
    positions[base + 3] = p.x + nx * offsetRight * endScale;
    positions[base + 4] = y;
    positions[base + 5] = p.z + nz * offsetRight * endScale;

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
      indices.push(b, d, a, d, c, a);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setIndex(indices);
  return geo;
}

function groundDecalMaterial(
  color: number,
  order: number,
  extra: THREE.MeshStandardMaterialParameters = {},
): THREE.MeshStandardMaterial {
  const mat = architecturalMaterial({
    color,
    roughness: 0.94,
    metalness: 0.0,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -0.25,
    polygonOffsetUnits: -order * 2,
    ...extra,
  });
  return mat;
}

function createOrganicLayerMesh(
  latLons: ReadonlyArray<LatLon>,
  y: number,
  color: number,
  segments: number,
  order: number,
  scaleAboutCenter = 1,
  opacity = 1,
): THREE.Mesh {
  const pts2D = latLons.map(([lat, lon]) => {
    const p = project(lat, lon);
    return new THREE.Vector2(p.x, -p.z);
  });
  const first = pts2D[0];
  if (!first) return new THREE.Mesh();

  let workingPts = pts2D;
  if (scaleAboutCenter !== 1) {
    const cx = pts2D.reduce((s, p) => s + p.x, 0) / pts2D.length;
    const cy = pts2D.reduce((s, p) => s + p.y, 0) / pts2D.length;
    workingPts = pts2D.map(
      (p) => new THREE.Vector2(cx + (p.x - cx) * scaleAboutCenter, cy + (p.y - cy) * scaleAboutCenter),
    );
  }

  const curve = new THREE.SplineCurve([...workingPts, workingPts[0]!]);
  const sampled = curve.getPoints(segments);
  const shape = new THREE.Shape(sampled);
  const mesh = new THREE.Mesh(
    new THREE.ShapeGeometry(shape),
    groundDecalMaterial(
      color,
      order,
      opacity < 1 ? { transparent: true, opacity } : {},
    ),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = y;
  mesh.renderOrder = order;
  mesh.receiveShadow = true;
  return mesh;
}

// Add a clean urban land-cover polygon
function addSoftUrbanPatch(
  scene: THREE.Scene,
  latLons: ReadonlyArray<LatLon>,
  y: number,
  color: number,
  segments: number,
  order: number,
): void {
  const core = createOrganicLayerMesh(latLons, y, color, segments, order, 1, 1);
  scene.add(core);
}

// Build a layered, smooth-shaded volcanic ridge massif with vertex-colored elevation gradient.
function createMountainMassif(
  radius: number,
  height: number,
  seed: number,
): THREE.Mesh {
  const radialSegs = 20;
  const heightSegs = 5;
  const geo = new THREE.ConeGeometry(radius, height, radialSegs, heightSegs, false);
  const pos = geo.getAttribute('position');
  const count = pos.count;
  const colors = new Float32Array(count * 3);

  const baseColor = new THREE.Color(0x445047);
  const ridgeColor = new THREE.Color(0x5b665f);
  const tmpColor = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const hNorm = Math.max(0, Math.min(1, (y + height * 0.5) / height));
    const angle = Math.atan2(z, x);

    // Gentle ridge ribs on mid-slopes while keeping apex and base clean
    const rib =
      Math.sin(angle * 3 + seed * 1.7) * 0.09 +
      Math.cos(angle * 5 - seed * 2.3) * 0.05;
    const radialScale = 1 + rib * Math.sin(hNorm * Math.PI);
    const nx = x * radialScale;
    const nz = z * radialScale;
    const ny = hNorm > 0.92 ? y - height * 0.04 : y + rib * height * 0.04 * (1 - hNorm);
    pos.setXYZ(i, nx, ny, nz);

    tmpColor.copy(baseColor).lerp(ridgeColor, Math.pow(hNorm, 0.85));
    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const mat = architecturalMaterial({
    vertexColors: true,
    roughness: 0.95,
    metalness: 0.0,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export function createScene() {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.18;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.style.touchAction = 'none';
  const mount = document.getElementById('map-viewport') ?? document.body;
  mount.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x161b24);
  scene.fog = new THREE.Fog(0x161b24, 22000, 88000);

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

  // Matte architectural mineral base terrain with subtle grain
  const grainTex = createBoardGrainTexture();
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(420000, 420000),
    architecturalMaterial({
      color: 0x687065,
      map: grainTex,
      roughness: 0.96,
      metalness: 0.0,
    }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // Real Northwest Java & Sunda Strait coastline polyline (SW -> N -> E)
  // Keeps Merak, Krenceng, Cilegon, Tonjong Baru, Karangantu, Soetta, Ancol, Priok on land.
  const coastLatLon: ReadonlyArray<LatLon> = [
    [-6.80, 105.70],
    [-6.45, 105.82],
    [-6.25, 105.84],
    [-6.09, 105.87], // Anyer
    [-5.99, 105.94],
    [-5.93, 105.985], // Merak port
    [-5.885, 106.01], // Pulo Merak headland
    [-5.875, 106.08], // Bojonegara
    [-5.98, 106.13],
    [-6.025, 106.17], // Karangantu bay
    [-6.01, 106.26],
    [-5.97, 106.38], // Kronjo
    [-6.00, 106.54], // Mauk
    [-6.015, 106.67], // Tanjung Pasir
    [-6.095, 106.74], // PIK
    [-6.105, 106.79], // Pluit / Muara Angke
    [-6.115, 106.845], // Ancol
    [-6.095, 106.885], // Tanjung Priok
    [-6.095, 106.95], // Marunda
    [-6.02, 106.99],
    [-5.94, 107.02], // Muara Gembong
    [-5.99, 107.14],
    [-6.03, 107.30],
    [-6.08, 107.60],
    [-6.15, 108.40],
  ];

  const coastControlXZ = coastLatLon.map(([lat, lon]) => {
    const p = project(lat, lon);
    return new THREE.Vector3(p.x, 0, p.z);
  });
  const coastCurve = new THREE.CatmullRomCurve3(coastControlXZ, false, 'centripetal', 0.5);
  const coastSampled = coastCurve.getSpacedPoints(140);
  const coastXZ = coastSampled.map((v) => ({ x: v.x, z: v.z }));

  // Calm slate harbor water covering Java Sea + Sunda Strait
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

  const SEA_DAY = new THREE.Color(0x2d4861);
  const SEA_NIGHT = new THREE.Color(0x1c2f44);
  const SHALLOW_DAY = new THREE.Color(0x385772);
  const SHALLOW_NIGHT = new THREE.Color(0x22384f);
  const RIVER_DAY = new THREE.Color(0x314f68);
  const RIVER_NIGHT = new THREE.Color(0x1e3247);

  const deepSeaMat = groundDecalMaterial(0x2d4861, 4, {
    roughness: 0.36,
    metalness: 0.14,
  });
  const deepSea = new THREE.Mesh(new THREE.ShapeGeometry(seaShape), deepSeaMat);
  deepSea.rotation.x = -Math.PI / 2;
  deepSea.position.y = 0.52;
  deepSea.renderOrder = 4;
  deepSea.receiveShadow = true;
  scene.add(deepSea);

  const shallowSeaMat = groundDecalMaterial(0x385772, 5, {
    transparent: true,
    opacity: 0.55,
    roughness: 0.42,
    metalness: 0.12,
  });
  const shallowSea = new THREE.Mesh(
    buildRibbonGeometry(coastXZ, 2800, -60, 0.62),
    shallowSeaMat,
  );
  shallowSea.renderOrder = 5;
  shallowSea.receiveShadow = true;
  scene.add(shallowSea);

  // Narrow mineral coastal embankment (~95m wide) instead of wide cartoon sand strip
  const quayStrip = new THREE.Mesh(
    buildRibbonGeometry(coastXZ, 55, -40, 0.85),
    groundDecalMaterial(0x6f6b60, 6, { roughness: 0.92 }),
  );
  quayStrip.renderOrder = 6;
  quayStrip.receiveShadow = true;
  scene.add(quayStrip);

  // Feathered urban Jabodetabek & Banten fabric
  addSoftUrbanPatch(
    scene,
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
    0x595e66,
    72,
    2,
  );

  // Dense Central / South / West Jakarta inner core
  addSoftUrbanPatch(
    scene,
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
    0x50555d,
    56,
    3,
  );

  // Cikarang industrial corridor
  addSoftUrbanPatch(
    scene,
    [
      [-6.23, 107.06],
      [-6.235, 107.16],
      [-6.27, 107.19],
      [-6.31, 107.17],
      [-6.305, 107.07],
      [-6.265, 107.05],
    ],
    0.35,
    0x595e66,
    44,
    2,
  );

  // Serang–Cilegon urban corridor
  addSoftUrbanPatch(
    scene,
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
    0x595e66,
    48,
    2,
  );

  // Bogor city patch
  addSoftUrbanPatch(
    scene,
    [
      [-6.56, 106.78],
      [-6.57, 106.83],
      [-6.61, 106.84],
      [-6.63, 106.80],
      [-6.61, 106.76],
      [-6.58, 106.76],
    ],
    0.35,
    0x595e66,
    40,
    2,
  );

  // Restrained botanical sage parks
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
    scene.add(createOrganicLayerMesh(loop, 0.72, 0x445c49, 32, 4));
  }

  // Layered smooth-shaded southern mountain massifs (Gunung Salak & Gede-Pangrango)
  const foothills: Array<{ lat: number; lon: number; radius: number; height: number; rot: number; seed: number }> = [
    { lat: -6.71, lon: 106.73, radius: 11000, height: 2250, rot: 0.3, seed: 1.1 },
    { lat: -6.68, lon: 106.67, radius: 7600, height: 1250, rot: 1.1, seed: 2.4 },
    { lat: -6.73, lon: 106.81, radius: 7800, height: 1150, rot: 0.7, seed: 3.7 },
    { lat: -6.78, lon: 106.97, radius: 13200, height: 2950, rot: 0.5, seed: 4.9 },
    { lat: -6.72, lon: 106.93, radius: 8800, height: 1550, rot: 1.6, seed: 5.5 },
    { lat: -6.75, lon: 107.04, radius: 9000, height: 1450, rot: 2.1, seed: 6.2 },
  ];
  for (const fh of foothills) {
    const pos = project(fh.lat, fh.lon);
    const massif = createMountainMassif(fh.radius, fh.height, fh.seed);
    massif.position.set(pos.x, 0.7 + fh.height / 2, pos.z);
    massif.rotation.y = fh.rot;
    scene.add(massif);
  }

  // Architectural-scale rivers with tapered channel endpoints so rail lines always lead
  const riverMat = groundDecalMaterial(0x314f68, 7, {
    roughness: 0.34,
    metalness: 0.12,
  });
  const rivers: Array<{ width: number; coords: ReadonlyArray<LatLon> }> = [
    {
      // Ciliwung River
      width: 48,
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
      // Banjir Kanal Barat
      width: 44,
      coords: [
        [-6.208, 106.849],
        [-6.202, 106.822],
        [-6.186, 106.809],
        [-6.165, 106.793],
        [-6.105, 106.788],
      ],
    },
    {
      // Banjir Kanal Timur
      width: 46,
      coords: [
        [-6.235, 106.898],
        [-6.215, 106.942],
        [-6.175, 106.952],
        [-6.095, 106.958],
      ],
    },
    {
      // Cisadane River
      width: 56,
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
      width: 44,
      coords: [
        [-6.31, 106.97],
        [-6.235, 107.002],
        [-6.12, 107.015],
        [-5.95, 107.015],
      ],
    },
    {
      // Ciujung River
      width: 50,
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
    const riverMesh = new THREE.Mesh(
      buildRibbonGeometry(ribbonXZ, halfW, -halfW, 0.95, true),
      riverMat,
    );
    riverMesh.renderOrder = 7;
    riverMesh.receiveShadow = true;
    scene.add(riverMesh);
  }

  // Thousand Islands: low matte architectural islands in Jakarta Bay (north of -6.05)
  const islandGeo = new THREE.CylinderGeometry(0.92, 1.0, 1, 16);
  const islandMat = architecturalMaterial({ color: 0x526856, roughness: 0.94, metalness: 0.0 });
  const islands = new THREE.InstancedMesh(islandGeo, islandMat, 14);
  const im = new THREE.Matrix4();
  const rng = (i: number) => {
    const s = Math.sin(i * 127.1) * 43758.5453;
    return s - Math.floor(s);
  };
  for (let i = 0; i < 14; i++) {
    const lat = -5.78 - rng(i + 50) * 0.21;
    const lon = 106.68 + rng(i) * 0.26;
    const p = project(lat, lon);
    const r = 420 + rng(i + 99) * 860;
    im.makeScale(r, 10, r);
    im.setPosition(p.x, 3, p.z);
    islands.setMatrixAt(i, im);
  }
  islands.instanceMatrix.needsUpdate = true;
  islands.computeBoundingSphere();
  islands.receiveShadow = true;
  scene.add(islands);

  addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(innerWidth, innerHeight);
  });

  function update(_dt = 0.016) {
    if (controls.enabled) controls.update();
    // Scale camera.near with distance to keep 24-bit depth precision sharp at overview altitudes
    const camDist = camera.position.distanceTo(controls.target);
    const desiredNear = Math.max(10, Math.min(250, camDist * 0.005));
    if (Math.abs(camera.near - desiredNear) > 0.5) {
      camera.near = desiredNear;
      camera.updateProjectionMatrix();
    }
  }

  function setNightFactor(night: number): void {
    const t = Math.min(Math.max(night, 0), 1);
    deepSeaMat.color.copy(SEA_DAY).lerp(SEA_NIGHT, t);
    shallowSeaMat.color.copy(SHALLOW_DAY).lerp(SHALLOW_NIGHT, t);
    riverMat.color.copy(RIVER_DAY).lerp(RIVER_NIGHT, t);
  }

  return { renderer, scene, camera, controls, update, setNightFactor };
}
