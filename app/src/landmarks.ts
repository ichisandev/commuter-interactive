import * as THREE from 'three';
import { project } from './geo';
import type { IconName } from './icons';
import { toonMaterial } from './toon';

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

const STAR_COUNT = 600;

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
    toonMaterial({ color: 0x67b95b }),
  );
  monasPlaza.rotation.y = Math.PI / 4;
  monasPlaza.position.y = 7;

  const monasWhiteMat = toonMaterial({
    color: 0xf8fafc,
    emissive: 0xfff3d6,
    emissiveIntensity: 0,
  });

  const monasPedestal = new THREE.Mesh(
    new THREE.BoxGeometry(310, 56, 310),
    monasWhiteMat,
  );
  monasPedestal.position.y = 36;

  const monasChalice = new THREE.Mesh(
    new THREE.CylinderGeometry(225, 110, 96, 4),
    monasWhiteMat,
  );
  monasChalice.rotation.y = Math.PI / 4;
  monasChalice.position.y = 112;

  const monasShaft = new THREE.Mesh(
    new THREE.CylinderGeometry(48, 86, 720, 4),
    monasWhiteMat,
  );
  monasShaft.rotation.y = Math.PI / 4;
  monasShaft.position.y = 520;

  const monasDeckMat = toonMaterial({ color: 0xe2e8f0, emissive: 0xfff3d6, emissiveIntensity: 0 });
  const monasDeck = new THREE.Mesh(
    new THREE.CylinderGeometry(138, 76, 52, 4),
    monasDeckMat,
  );
  monasDeck.rotation.y = Math.PI / 4;
  monasDeck.position.y = 900;

  const monasSpire = new THREE.Mesh(
    new THREE.CylinderGeometry(16, 38, 140, 4),
    monasWhiteMat,
  );
  monasSpire.rotation.y = Math.PI / 4;
  monasSpire.position.y = 994;

  const flameMat = toonMaterial({
    color: 0xfbbf24,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.4,
  });
  const flameBase = new THREE.Mesh(new THREE.SphereGeometry(42, 8, 6), flameMat);
  flameBase.position.y = 1075;
  const flameTip = new THREE.Mesh(new THREE.ConeGeometry(44, 125, 6), flameMat);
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
    toonMaterial({ color: 0x34a853 }),
  );
  gbkPitch.scale.set(1.12, 1, 0.94);
  gbkPitch.position.y = 8;

  const gbkCenterRing = new THREE.Mesh(
    new THREE.RingGeometry(55, 70, 24),
    toonMaterial({ color: 0xf8fafc, side: THREE.DoubleSide }),
  );
  gbkCenterRing.rotation.x = -Math.PI / 2;
  gbkCenterRing.position.y = 18;

  const gbkCoralRing = new THREE.Mesh(
    new THREE.TorusGeometry(475, 92, 10, 32),
    toonMaterial({ color: 0xf46a55 }),
  );
  gbkCoralRing.rotation.x = Math.PI / 2;
  gbkCoralRing.scale.set(1.12, 0.94, 0.72);
  gbkCoralRing.position.y = 66;

  const gbkRoofMat = toonMaterial({
    color: 0xf8fafc,
    emissive: 0xfff1c4,
    emissiveIntensity: 0.04,
  });
  const gbkRoofRing = new THREE.Mesh(
    new THREE.TorusGeometry(455, 44, 8, 32),
    gbkRoofMat,
  );
  gbkRoofRing.rotation.x = Math.PI / 2;
  gbkRoofRing.scale.set(1.12, 0.94, 0.45);
  gbkRoofRing.position.y = 122;

  const stadiumLightMat = toonMaterial({
    color: 0xfef9c3,
    emissive: 0xfde68a,
    emissiveIntensity: 0.08,
  });
  const lightGeo = new THREE.SphereGeometry(26, 8, 6);
  const lightAngles = [0.4, 1.15, 1.99, 2.74, 3.54, 4.29, 5.13, 5.88];
  for (const ang of lightAngles) {
    const pod = new THREE.Mesh(lightGeo, stadiumLightMat);
    pod.position.set(Math.cos(ang) * 455 * 1.12, 146, Math.sin(ang) * 455 * 0.94);
    gbkGroup.add(pod);
  }

  gbkGroup.add(gbkPitch, gbkCenterRing, gbkCoralRing, gbkRoofRing);
  gbkGroup.scale.setScalar(0.36);
  monumentsGroup.add(gbkGroup);

  // 3. Bundaran HI (-6.1950, 106.8230)
  const hiCoord = project(-6.195, 106.823);
  const hiGroup = new THREE.Group();
  hiGroup.position.set(hiCoord.x, 0, hiCoord.z);

  const hiPlaza = new THREE.Mesh(
    new THREE.CylinderGeometry(375, 390, 10, 28),
    toonMaterial({ color: 0xd6d3cd }),
  );
  hiPlaza.position.y = 5;

  const hiPoolMat = toonMaterial({
    color: 0x2ea8e0,
    emissive: 0x1d7eb8,
    emissiveIntensity: 0.05,
  });
  const hiPool = new THREE.Mesh(
    new THREE.CylinderGeometry(305, 305, 18, 28),
    hiPoolMat,
  );
  hiPool.position.y = 14;

  const hiSprayMat = toonMaterial({
    color: 0xe0f2fe,
    emissive: 0x93c5fd,
    emissiveIntensity: 0.1,
  });
  const hiSprayRing = new THREE.Mesh(
    new THREE.TorusGeometry(190, 13, 6, 24),
    hiSprayMat,
  );
  hiSprayRing.rotation.x = Math.PI / 2;
  hiSprayRing.position.y = 26;

  const hiMonumentMat = toonMaterial({
    color: 0xf8fafc,
    emissive: 0xe2e8f0,
    emissiveIntensity: 0,
  });
  const hiPlinth = new THREE.Mesh(
    new THREE.CylinderGeometry(72, 92, 46, 16),
    hiMonumentMat,
  );
  hiPlinth.position.y = 44;

  const hiPillar = new THREE.Mesh(
    new THREE.CylinderGeometry(34, 46, 225, 12),
    hiMonumentMat,
  );
  hiPillar.position.y = 178;

  const hiArch = new THREE.Mesh(
    new THREE.TorusGeometry(42, 12, 6, 14, Math.PI),
    toonMaterial({ color: 0xfde68a, emissive: 0xf59e0b, emissiveIntensity: 0.15 }),
  );
  hiArch.position.y = 295;

  hiGroup.add(hiPlaza, hiPool, hiSprayRing, hiPlinth, hiPillar, hiArch);
  hiGroup.scale.setScalar(0.30);
  monumentsGroup.add(hiGroup);

  // 4. Twinkling Night Starfield (~600 soft stars in a high dome)
  const starPositions = new Float32Array(STAR_COUNT * 3);
  const starColors = new Float32Array(STAR_COUNT * 3);
  const starBaseColors = new Float32Array(STAR_COUNT * 3);
  const starPhases = new Float32Array(STAR_COUNT);
  const starSpeeds = new Float32Array(STAR_COUNT);

  const palette = [
    new THREE.Color(0xffffff),
    new THREE.Color(0xfff1c9),
    new THREE.Color(0xcfe8ff),
    new THREE.Color(0xffe4b5),
  ];

  for (let i = 0; i < STAR_COUNT; i++) {
    const theta = seeded(i * 5 + 1) * Math.PI * 2;
    const phi = 0.14 + seeded(i * 5 + 2) * (Math.PI * 0.48 - 0.14);
    const radius = 155000 + seeded(i * 5 + 3) * 30000;

    const cosPhi = Math.cos(phi);
    starPositions[i * 3] = Math.cos(theta) * cosPhi * radius;
    starPositions[i * 3 + 1] = Math.sin(phi) * radius;
    starPositions[i * 3 + 2] = Math.sin(theta) * cosPhi * radius;

    const baseCol = palette[i % palette.length]!;
    const brightness = 0.72 + seeded(i * 5 + 4) * 0.28;
    const r = baseCol.r * brightness;
    const g = baseCol.g * brightness;
    const b = baseCol.b * brightness;

    starBaseColors[i * 3] = r;
    starBaseColors[i * 3 + 1] = g;
    starBaseColors[i * 3 + 2] = b;

    starColors[i * 3] = r;
    starColors[i * 3 + 1] = g;
    starColors[i * 3 + 2] = b;

    starPhases[i] = seeded(i * 5 + 5) * Math.PI * 2;
    starSpeeds[i] = 1.4 + seeded(i * 5 + 6) * 2.8;
  }

  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  const starColorAttr = new THREE.BufferAttribute(starColors, 3);
  starColorAttr.setUsage(THREE.DynamicDrawUsage);
  starGeo.setAttribute('color', starColorAttr);

  const starMat = new THREE.PointsMaterial({
    size: 820,
    map: createStarTexture(),
    vertexColors: true,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    fog: false,
    sizeAttenuation: true,
    blending: THREE.AdditiveBlending,
  });

  const starField = new THREE.Points(starGeo, starMat);
  starField.frustumCulled = false;
  starField.visible = false;
  root.add(starField);

  let elapsed = 0;

  function update(dt: number, nightFactor: number): void {
    const step = Math.min(Math.max(dt, 0), 0.1);
    const night = Math.min(Math.max(nightFactor, 0), 1);
    elapsed += step;

    // Monas flame flicker + subtle night obelisk illumination
    const flamePulse = 0.18 * Math.sin(elapsed * 4.2) + 0.1 * Math.sin(elapsed * 7.1);
    flameMat.emissiveIntensity = 0.4 + night * 1.65 + (0.1 + night * 0.4) * flamePulse;
    monasWhiteMat.emissiveIntensity = night * 0.22;
    monasDeckMat.emissiveIntensity = night * 0.22;

    // GBK stadium night lights
    gbkRoofMat.emissiveIntensity = 0.04 + night * 0.42;
    stadiumLightMat.emissiveIntensity = 0.08 + night * 1.75;

    // Bundaran HI fountain shimmer + night glow
    hiPoolMat.emissiveIntensity = 0.05 + night * 0.35;
    hiSprayRing.position.y = 26 + Math.sin(elapsed * 2.8) * 3.5;
    const sprayScale = 1 + Math.sin(elapsed * 2.8) * 0.035;
    hiSprayRing.scale.set(sprayScale, sprayScale, 1);
    hiMonumentMat.emissiveIntensity = night * 0.25;

    // Twinkling night starfield fading in when nightFactor > 0.15
    if (night > 0.15) {
      const fade = Math.min(1, (night - 0.15) / 0.55);
      starField.visible = true;
      starMat.opacity = fade * 0.92;

      for (let i = 0; i < STAR_COUNT; i++) {
        const twinkle =
          0.58 + 0.42 * Math.sin(elapsed * starSpeeds[i]! + starPhases[i]!);
        const o = i * 3;
        starColors[o] = starBaseColors[o]! * twinkle;
        starColors[o + 1] = starBaseColors[o + 1]! * twinkle;
        starColors[o + 2] = starBaseColors[o + 2]! * twinkle;
      }
      starColorAttr.needsUpdate = true;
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
