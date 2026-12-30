import * as THREE from 'three';
import { project } from './geo';
import type { IconName } from './icons';
import { architecturalMaterial } from './toon';

export interface Landmark {
  id: string;
  name: string;
  icon: IconName;
  stationId: string;
  lat: number;
  lon: number;
  descId: string;
  descEn: string;
  keywords: string[];
}

export const LANDMARKS: Landmark[] = [
  {
    id: 'kota-tua',
    name: 'Kota Tua Jakarta',
    icon: 'bankOutline',
    stationId: 'JAKK',
    lat: -6.1352,
    lon: 106.8133,
    descId:
      'Kawasan bersejarah Batavia dengan Taman Fatahillah, museum klasik, dan sepeda ontel warna-warni tepat di depan Stasiun Jakarta Kota.',
    descEn:
      'Historic Old Batavia around Fatahillah Square with classic museums and colorful vintage bicycles right outside Jakarta Kota Station.',
    keywords: ['kota tua', 'fatahillah', 'batavia', 'museum', 'jakarta kota', 'jakk', 'old town'],
  },
  {
    id: 'monas',
    name: 'Monas (Monumen Nasional)',
    icon: 'monument',
    stationId: 'GDD',
    lat: -6.1754,
    lon: 106.8272,
    descId:
      'Ikon kebanggaan Jakarta setinggi 132 meter dengan lidah api emas di puncaknya dan taman luas di Lapangan Merdeka, ~1,0–1,3 km dari Stasiun Gondangdia (GDD) atau Juanda (JUA) via TransJakarta, ojek, atau jalan kaki.',
    descEn:
      'Jakarta’s 132-meter National Monument topped with a golden flame inside Merdeka Square park, ~1.0–1.3 km from Gondangdia (GDD) or Juanda (JUA) via a short TransJakarta/ojek ride or walk.',
    keywords: ['monas', 'monumen nasional', 'merdeka', 'gondangdia', 'juanda', 'gdd', 'jua', 'flame'],
  },
  {
    id: 'istiqlal-katedral',
    name: 'Masjid Istiqlal & Katedral',
    icon: 'mosque',
    stationId: 'JUA',
    lat: -6.1702,
    lon: 106.8314,
    descId:
      'Masjid terbesar di Asia Tenggara yang berdiri berdampingan harmonis dengan Gereja Katedral Jakarta, hanya selangkah dari Stasiun Juanda.',
    descEn:
      'Southeast Asia’s largest mosque standing harmoniously across from the neo-gothic Jakarta Cathedral, steps away from Juanda Station.',
    keywords: ['istiqlal', 'katedral', 'cathedral', 'masjid', 'juanda', 'jua', 'toleransi'],
  },
  {
    id: 'bundaran-hi',
    name: 'Bundaran HI & Grand Indonesia',
    icon: 'fountain',
    stationId: 'SUD',
    lat: -6.1950,
    lon: 106.8230,
    descId:
      'Bundaran ikonik Monumen Selamat Datang dengan air mancur di jantung Jalan Thamrin dan pusat belanja Grand Indonesia, dekat Stasiun Sudirman.',
    descEn:
      'Iconic Welcome Monument fountain roundabout in the heart of Thamrin near Grand Indonesia mall, easily reached from Sudirman Station.',
    keywords: ['bundaran hi', 'selamat datang', 'grand indonesia', 'plaza indonesia', 'thamrin', 'sudirman', 'sud', 'fountain'],
  },
  {
    id: 'gbk-senayan',
    name: 'GBK Senayan',
    icon: 'stadium',
    stationId: 'PLM',
    lat: -6.2186,
    lon: 106.8025,
    descId:
      'Kompleks Stadion Utama Gelora Bung Karno dan taman olahraga hijau favorit warga Jakarta, ~1,3 km dari Stasiun Palmerah (PLM) via ojek/TransJakarta singkat atau jalan kaki ~15 menit.',
    descEn:
      'Gelora Bung Karno Main Stadium and lush sports park complex, ~1.3 km from Palmerah (PLM) via a quick ojek/TransJakarta ride or ~15-min walk.',
    keywords: ['gbk', 'gelora bung karno', 'senayan', 'stadion', 'stadium', 'palmerah', 'plm', 'olahraga'],
  },
  {
    id: 'ancol-dufan',
    name: 'Ancol & Dufan',
    icon: 'ferrisWheel',
    stationId: 'AC',
    lat: -6.1256,
    lon: 106.8335,
    descId:
      'Taman rekreasi tepi pantai Teluk Jakarta dengan Dunia Fantasi (Dufan), Sea World, dan pantai keluarga via Stasiun Ancol (AC) di Lin Tanjung Priok atau transit terdekat di Kampung Bandan (KPB).',
    descEn:
      'Jakarta Bay waterfront playground home to Dunia Fantasi theme park, Sea World aquarium, and beaches, reached via Ancol (AC) on the Tanjung Priok Line or nearby Kampung Bandan (KPB) interchange.',
    keywords: ['ancol', 'dufan', 'dunia fantasi', 'pantai', 'beach', 'sea world', 'ac', 'tanjung priok', 'kampung bandan', 'kpb'],
  },
  {
    id: 'kebun-raya-bogor',
    name: 'Kebun Raya Bogor',
    icon: 'leaf',
    stationId: 'BOO',
    lat: -6.5976,
    lon: 106.7996,
    descId:
      'Kebun botani bersejarah nan sejuk dengan ribuan koleksi pohon tropis dan Istana Bogor, mudah dicapai dari Stasiun Bogor.',
    descEn:
      'Cool historic botanical garden filled with giant tropical trees and Bogor Palace, a pleasant stroll from Bogor Station.',
    keywords: ['kebun raya', 'bogor', 'botanical', 'istana bogor', 'boo', 'taman', 'rusa'],
  },
  {
    id: 'universitas-indonesia',
    name: 'Universitas Indonesia',
    icon: 'school',
    stationId: 'UI',
    lat: -6.3628,
    lon: 106.8272,
    descId:
      'Kampus hijau asri dengan danau tenang, hutan kota, dan jalur sepeda ramah pejalan kaki tepat di Stasiun Univ. Indonesia.',
    descEn:
      'Leafy lakeside university campus with city forest trails and cycling paths right next to Univ. Indonesia Station.',
    keywords: ['ui', 'universitas indonesia', 'depok', 'kampus', 'danau', 'campus'],
  },
  {
    id: 'bandara-soetta',
    name: 'Bandara Soekarno-Hatta',
    icon: 'airplane',
    stationId: 'BST',
    lat: -6.1256,
    lon: 106.6558,
    descId:
      'Gerbang penerbangan internasional utama Jabodetabek yang terhubung langsung ke pusat kota lewat Kereta Bandara di Stasiun BST.',
    descEn:
      'Greater Jakarta’s main international airport connected directly to central Jakarta via the Airport Rail Link at Soekarno-Hatta Station.',
    keywords: ['bandara', 'airport', 'soekarno hatta', 'soetta', 'cgk', 'bst', 'pesawat', 'flight'],
  },
  {
    id: 'tanah-abang',
    name: 'Pusat Grosir Tanah Abang',
    icon: 'shopping',
    stationId: 'THB',
    lat: -6.1885,
    lon: 106.8135,
    descId:
      'Pusat tekstil dan belanja grosir terbesar di Asia Tenggara yang ramai dan penuh warna di sebelah Stasiun Tanah Abang.',
    descEn:
      'Southeast Asia’s largest and liveliest textile and wholesale shopping market right beside Tanah Abang Station.',
    keywords: ['tanah abang', 'pasar', 'grosir', 'belanja', 'tekstil', 'thb', 'market', 'shopping'],
  },
];

const STAR_COUNT = 90;

function seeded(i: number): number {
  const s = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function createStarTexture(): THREE.DataTexture {
  const size = 16;
  const data = new Uint8Array(size * size * 4);
  const half = (size - 1) / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x - half) / half;
      const dy = (y - half) / half;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const glow = Math.max(0, 1 - dist);
      const alpha = Math.round(glow * glow * 255);
      const idx = (y * size + x) * 4;
      data[idx] = 255;
      data[idx + 1] = 255;
      data[idx + 2] = 255;
      data[idx + 3] = alpha;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export function createLandmarks3D(scene: THREE.Scene): {
  update(dt: number, nightFactor: number): void;
  setLandmarksVisible(visible: boolean): void;
} {
  const root = new THREE.Group();
  root.name = 'jakarta-landmarks';
  scene.add(root);

  const monumentsGroup = new THREE.Group();
  monumentsGroup.name = 'jakarta-monuments';
  root.add(monumentsGroup);

  // 1. Monas (-6.1754, 106.8272)
  const monasCoord = project(-6.1754, 106.8272);
  const monasGroup = new THREE.Group();
  monasGroup.position.set(monasCoord.x, 0, monasCoord.z);

  const monasPlaza = new THREE.Mesh(
    new THREE.CylinderGeometry(440, 460, 14, 4),
    architecturalMaterial({ color: 0x445a48, roughness: 0.92 }),
  );
  monasPlaza.rotation.y = Math.PI / 4;
  monasPlaza.position.y = 7;
  monasPlaza.receiveShadow = true;

  const monasWhiteMat = architecturalMaterial({
    color: 0xdad7cf,
    roughness: 0.64,
    metalness: 0.04,
    emissive: 0xfff0d0,
    emissiveIntensity: 0,
  });

  const monasPedestal = new THREE.Mesh(
    new THREE.BoxGeometry(310, 56, 310),
    monasWhiteMat,
  );
  monasPedestal.position.y = 36;
  monasPedestal.castShadow = true;
  monasPedestal.receiveShadow = true;

  const monasChalice = new THREE.Mesh(
    new THREE.CylinderGeometry(225, 110, 96, 4),
    monasWhiteMat,
  );
  monasChalice.rotation.y = Math.PI / 4;
  monasChalice.position.y = 112;
  monasChalice.castShadow = true;
  monasChalice.receiveShadow = true;

  const monasShaft = new THREE.Mesh(
    new THREE.CylinderGeometry(48, 86, 720, 4),
    monasWhiteMat,
  );
  monasShaft.rotation.y = Math.PI / 4;
  monasShaft.position.y = 520;
  monasShaft.castShadow = true;
  monasShaft.receiveShadow = true;

  const monasDeckMat = architecturalMaterial({
    color: 0xcfcbc2,
    roughness: 0.6,
    metalness: 0.08,
    emissive: 0xfff0d0,
    emissiveIntensity: 0,
  });
  const monasDeck = new THREE.Mesh(
    new THREE.CylinderGeometry(138, 76, 52, 4),
    monasDeckMat,
  );
  monasDeck.rotation.y = Math.PI / 4;
  monasDeck.position.y = 900;
  monasDeck.castShadow = true;

  const monasSpire = new THREE.Mesh(
    new THREE.CylinderGeometry(16, 38, 140, 4),
    monasWhiteMat,
  );
  monasSpire.rotation.y = Math.PI / 4;
  monasSpire.position.y = 994;
  monasSpire.castShadow = true;

  const flameMat = architecturalMaterial({
    color: 0xd4a442,
    roughness: 0.26,
    metalness: 0.72,
    emissive: 0xc98a2c,
    emissiveIntensity: 0.08,
  });
  const flameBase = new THREE.Mesh(new THREE.SphereGeometry(42, 10, 8), flameMat);
  flameBase.position.y = 1075;
  const flameTip = new THREE.Mesh(new THREE.ConeGeometry(44, 125, 8), flameMat);
  flameTip.position.y = 1135;

  monasGroup.add(
    monasPlaza,
    monasPedestal,
    monasChalice,
    monasShaft,
    monasDeck,
    monasSpire,
    flameBase,
    flameTip,
  );
  monasGroup.scale.setScalar(0.24);
  monumentsGroup.add(monasGroup);

  // 2. GBK Stadium (-6.2186, 106.8025)
  const gbkCoord = project(-6.2186, 106.8025);
  const gbkGroup = new THREE.Group();
  gbkGroup.position.set(gbkCoord.x, 0, gbkCoord.z);

  const gbkPitch = new THREE.Mesh(
    new THREE.CylinderGeometry(410, 410, 16, 28),
    architecturalMaterial({ color: 0x3e5d46, roughness: 0.92 }),
  );
  gbkPitch.scale.set(1.12, 1, 0.94);
  gbkPitch.position.y = 8;
  gbkPitch.receiveShadow = true;

  const gbkCenterRing = new THREE.Mesh(
    new THREE.RingGeometry(55, 68, 28),
    architecturalMaterial({ color: 0xd6d4cc, side: THREE.DoubleSide, roughness: 0.85 }),
  );
  gbkCenterRing.rotation.x = -Math.PI / 2;
  gbkCenterRing.position.y = 18;

  const gbkTerracottaRing = new THREE.Mesh(
    new THREE.TorusGeometry(475, 92, 12, 36),
    architecturalMaterial({ color: 0x88645a, roughness: 0.82, metalness: 0.04 }),
  );
  gbkTerracottaRing.rotation.x = Math.PI / 2;
  gbkTerracottaRing.scale.set(1.12, 0.94, 0.72);
  gbkTerracottaRing.position.y = 66;
  gbkTerracottaRing.castShadow = true;
  gbkTerracottaRing.receiveShadow = true;

  const gbkRoofMat = architecturalMaterial({
    color: 0xd4d8de,
    roughness: 0.65,
    metalness: 0.14,
    emissive: 0xffeec2,
    emissiveIntensity: 0.02,
  });
  const gbkRoofRing = new THREE.Mesh(
    new THREE.TorusGeometry(455, 44, 10, 36),
    gbkRoofMat,
  );
  gbkRoofRing.rotation.x = Math.PI / 2;
  gbkRoofRing.scale.set(1.12, 0.94, 0.45);
  gbkRoofRing.position.y = 122;
  gbkRoofRing.castShadow = true;

  const stadiumLightMat = architecturalMaterial({
    color: 0xede6d3,
    roughness: 0.35,
    metalness: 0.2,
    emissive: 0xffe4a8,
    emissiveIntensity: 0.04,
  });
  const lightGeo = new THREE.SphereGeometry(24, 8, 6);
  const lightAngles = [0.4, 1.15, 1.99, 2.74, 3.54, 4.29, 5.13, 5.88];
  for (const ang of lightAngles) {
    const pod = new THREE.Mesh(lightGeo, stadiumLightMat);
    pod.position.set(Math.cos(ang) * 455 * 1.12, 146, Math.sin(ang) * 455 * 0.94);
    gbkGroup.add(pod);
  }

  gbkGroup.add(gbkPitch, gbkCenterRing, gbkTerracottaRing, gbkRoofRing);
  gbkGroup.scale.setScalar(0.36);
  monumentsGroup.add(gbkGroup);

  // 3. Bundaran HI (-6.1950, 106.8230)
  const hiCoord = project(-6.195, 106.823);
  const hiGroup = new THREE.Group();
  hiGroup.position.set(hiCoord.x, 0, hiCoord.z);

  const hiPlaza = new THREE.Mesh(
    new THREE.CylinderGeometry(375, 390, 10, 32),
    architecturalMaterial({ color: 0x76746e, roughness: 0.9 }),
  );
  hiPlaza.position.y = 5;
  hiPlaza.receiveShadow = true;

  const hiPoolMat = architecturalMaterial({
    color: 0x2d4e61,
    roughness: 0.24,
    metalness: 0.15,
    emissive: 0x163345,
    emissiveIntensity: 0.03,
  });
  const hiPool = new THREE.Mesh(
    new THREE.CylinderGeometry(305, 305, 18, 32),
    hiPoolMat,
  );
  hiPool.position.y = 14;
  hiPool.receiveShadow = true;

  const hiSprayMat = architecturalMaterial({
    color: 0x8ea8b8,
    roughness: 0.45,
    metalness: 0.1,
    transparent: true,
    opacity: 0.48,
  });
  const hiSprayRing = new THREE.Mesh(
    new THREE.TorusGeometry(190, 9, 8, 28),
    hiSprayMat,
  );
  hiSprayRing.rotation.x = Math.PI / 2;
  hiSprayRing.position.y = 24;

  const hiMonumentMat = architecturalMaterial({
    color: 0xdad7cf,
    roughness: 0.65,
    metalness: 0.05,
    emissive: 0xffe8c2,
    emissiveIntensity: 0,
  });
  const hiPlinth = new THREE.Mesh(
    new THREE.CylinderGeometry(72, 92, 46, 20),
    hiMonumentMat,
  );
  hiPlinth.position.y = 44;
  hiPlinth.castShadow = true;

  const hiPillar = new THREE.Mesh(
    new THREE.CylinderGeometry(34, 46, 225, 16),
    hiMonumentMat,
  );
  hiPillar.position.y = 178;
  hiPillar.castShadow = true;

  const hiArch = new THREE.Mesh(
    new THREE.TorusGeometry(42, 11, 8, 16, Math.PI),
    architecturalMaterial({
      color: 0x9d8a64,
      roughness: 0.4,
      metalness: 0.55,
      emissive: 0xb8964e,
      emissiveIntensity: 0.04,
    }),
  );
  hiArch.position.y = 295;
  hiArch.castShadow = true;

  hiGroup.add(hiPlaza, hiPool, hiSprayRing, hiPlinth, hiPillar, hiArch);
  hiGroup.scale.setScalar(0.30);
  monumentsGroup.add(hiGroup);

  // 4. Subtle static high-altitude night starfield (90 quiet stars)
  const starPositions = new Float32Array(STAR_COUNT * 3);
  const starColors = new Float32Array(STAR_COUNT * 3);

  const palette = [
    new THREE.Color(0xe6ebf5),
    new THREE.Color(0xf2ead7),
    new THREE.Color(0xd0deef),
  ];

  for (let i = 0; i < STAR_COUNT; i++) {
    const theta = seeded(i * 5 + 1) * Math.PI * 2;
    const phi = 0.16 + seeded(i * 5 + 2) * (Math.PI * 0.46 - 0.16);
    const radius = 160000 + seeded(i * 5 + 3) * 28000;

    const cosPhi = Math.cos(phi);
    starPositions[i * 3] = Math.cos(theta) * cosPhi * radius;
    starPositions[i * 3 + 1] = Math.sin(phi) * radius;
    starPositions[i * 3 + 2] = Math.sin(theta) * cosPhi * radius;

    const baseCol = palette[i % palette.length]!;
    const brightness = 0.55 + seeded(i * 5 + 4) * 0.35;
    starColors[i * 3] = baseCol.r * brightness;
    starColors[i * 3 + 1] = baseCol.g * brightness;
    starColors[i * 3 + 2] = baseCol.b * brightness;
  }

  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  starGeo.setAttribute('color', new THREE.BufferAttribute(starColors, 3));

  const starMat = new THREE.PointsMaterial({
    size: 240,
    map: createStarTexture(),
    vertexColors: true,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    fog: false,
    sizeAttenuation: true,
    blending: THREE.NormalBlending,
  });

  const starField = new THREE.Points(starGeo, starMat);
  starField.frustumCulled = false;
  starField.visible = false;
  root.add(starField);

  function update(_dt: number, nightFactor: number): void {
    const night = Math.min(Math.max(nightFactor, 0), 1);

    // Steady architectural uplight at night (no flickering/bobbing loops)
    flameMat.emissiveIntensity = 0.08 + night * 0.72;
    monasWhiteMat.emissiveIntensity = night * 0.18;
    monasDeckMat.emissiveIntensity = night * 0.18;

    gbkRoofMat.emissiveIntensity = 0.02 + night * 0.24;
    stadiumLightMat.emissiveIntensity = 0.04 + night * 0.9;

    hiPoolMat.emissiveIntensity = 0.03 + night * 0.14;
    hiMonumentMat.emissiveIntensity = night * 0.18;

    if (night > 0.2) {
      const fade = Math.min(1, (night - 0.2) / 0.55);
      starField.visible = true;
      starMat.opacity = fade * 0.28;
    } else {
      starField.visible = false;
      starMat.opacity = 0;
    }
  }

  function setLandmarksVisible(visible: boolean): void {
    monumentsGroup.visible = visible;
  }

  return { update, setLandmarksVisible };
}
