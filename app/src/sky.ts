import * as THREE from 'three';
import { toonMaterial } from './toon';

export interface Weather {
  cloud_cover?: number; // 0..100
  precipitation?: number; // mm
  weather_code?: number; // WMO
  temperature_2m?: number;
}

// Sky + sun/moon + fog driven by sim clock (WIB minutes) and live weather.
// Jakarta: sunrise ~05:30, sunset ~17:45 year-round (equatorial).
const SUNRISE = 5.5 * 60;
const SUNSET = 17.75 * 60;

const NIGHT = new THREE.Color(0x101a33);
const DAWN = new THREE.Color(0xf5a35c);
const DAY = new THREE.Color(0x7ec8f2);
const OVERCAST = new THREE.Color(0x9fb2c4);
const STORM = new THREE.Color(0x6b7686);
const WHITE = new THREE.Color(0xffffff);
const STORM_CLOUD = new THREE.Color(0x8e9bab);

const CLOUD_CLUSTERS = 36;
const PUFFS_PER_CLUSTER = 3;
const CLOUD_SPAN_X = 75000;
const RAIN_COUNT = 1200;
const RAIN_HEIGHT = 14000;
const RAIN_HALF_X = 24000;
const RAIN_Z_MIN = -18000;
const RAIN_Z_MAX = 24000;

function seeded(i: number): number {
  const s = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function createRainStreakTexture(): THREE.DataTexture {
  const w = 8;
  const h = 32;
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const v = y / (h - 1);
    // Taper alpha at top and bottom of the streak
    const vFade = Math.sin(v * Math.PI);
    for (let x = 0; x < w; x++) {
      const dx = Math.abs(x - (w - 1) / 2) / ((w - 1) / 2);
      const hFade = Math.max(0, 1 - dx * 1.4);
      const alpha = Math.round(vFade * hFade * hFade * 255);
      const idx = (y * w + x) * 4;
      data[idx] = 255;
      data[idx + 1] = 255;
      data[idx + 2] = 255;
      data[idx + 3] = alpha;
    }
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export function createSky(scene: THREE.Scene, weather: Weather) {
  const sun = new THREE.DirectionalLight(0xffffff, 1.5);
  scene.add(sun);
  const hemi = new THREE.HemisphereLight(0xbfd4ff, 0x1a2030, 1.2);
  scene.add(hemi);
  // moonlight so the night city stays readable
  const moon = new THREE.DirectionalLight(0x8fa8cc, 0);
  moon.position.set(-25000, 35000, -15000);
  scene.add(moon);

  let cloud = 0.3;
  let raining = false;
  let nightFactor = 0;
  let effectsVisible = true;

  const fog = scene.fog as THREE.Fog;
  const sky = new THREE.Color();
  const sunCol = new THREE.Color();

  // Stylized toon cloud clusters high above the skyline
  const cloudGeo = new THREE.IcosahedronGeometry(1, 1);
  const cloudMat = toonMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
  });
  const clouds = new THREE.InstancedMesh(
    cloudGeo,
    cloudMat,
    CLOUD_CLUSTERS * PUFFS_PER_CLUSTER,
  );
  clouds.frustumCulled = false;
  clouds.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  interface PuffOffset {
    ox: number;
    oy: number;
    oz: number;
    sx: number;
    sy: number;
    sz: number;
  }
  interface CloudCluster {
    x: number;
    y: number;
    z: number;
    scale: number;
    speed: number;
    puffs: PuffOffset[];
  }

  const clusters: CloudCluster[] = [];
  for (let i = 0; i < CLOUD_CLUSTERS; i++) {
    const puffs: PuffOffset[] = [];
    for (let p = 0; p < PUFFS_PER_CLUSTER; p++) {
      const seed = i * 17 + p * 7;
      puffs.push({
        ox: (p - 1) * (1200 + seeded(seed + 1) * 700),
        oy: (p === 1 ? 350 : 0) + (seeded(seed + 2) - 0.5) * 280,
        oz: (seeded(seed + 3) - 0.5) * 900,
        sx: (p === 1 ? 1.25 : 0.85) + seeded(seed + 4) * 0.35,
        sy: 0.52 + seeded(seed + 5) * 0.22,
        sz: 0.8 + seeded(seed + 6) * 0.35,
      });
    }
    clusters.push({
      x: (seeded(i * 5 + 1) * 2 - 1) * CLOUD_SPAN_X,
      y: 14000 + seeded(i * 5 + 2) * 4000,
      z: (seeded(i * 5 + 3) * 2 - 1) * 70000,
      scale: 1200 + seeded(i * 5 + 4) * 1400,
      speed: 90 + seeded(i * 5 + 5) * 110,
      puffs,
    });
  }
  scene.add(clouds);

  const cloudMatrix = new THREE.Matrix4();
  const cloudPos = new THREE.Vector3();
  const cloudQuat = new THREE.Quaternion();
  const cloudScl = new THREE.Vector3();

  // Lightweight rain streaks over central Jakarta
  const rainPositions = new Float32Array(RAIN_COUNT * 3);
  const rainSpeeds = new Float32Array(RAIN_COUNT);
  for (let i = 0; i < RAIN_COUNT; i++) {
    rainPositions[i * 3] = (seeded(i * 4 + 10) * 2 - 1) * RAIN_HALF_X;
    rainPositions[i * 3 + 1] = seeded(i * 4 + 11) * RAIN_HEIGHT;
    rainPositions[i * 3 + 2] =
      RAIN_Z_MIN + seeded(i * 4 + 12) * (RAIN_Z_MAX - RAIN_Z_MIN);
    rainSpeeds[i] = 3400 + seeded(i * 4 + 13) * 1800;
  }
  const rainGeo = new THREE.BufferGeometry();
  const rainPosAttr = new THREE.BufferAttribute(rainPositions, 3);
  rainPosAttr.setUsage(THREE.DynamicDrawUsage);
  rainGeo.setAttribute('position', rainPosAttr);

  const rainMat = new THREE.PointsMaterial({
    color: 0xc2dcf5,
    size: 220,
    map: createRainStreakTexture(),
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    sizeAttenuation: true,
  });
  const rain = new THREE.Points(rainGeo, rainMat);
  rain.frustumCulled = false;
  scene.add(rain);

  function setWeather(w: Weather) {
    cloud = Math.min(Math.max(w.cloud_cover ?? 30, 0), 100) / 100;
    const code = w.weather_code ?? 0;
    const precip = w.precipitation ?? 0;
    const isDrizzle = code >= 51 && code <= 57;
    raining = precip >= 0.2 || code >= 51;
    rainMat.opacity = isDrizzle && precip < 0.5 ? 0.32 : 0.55;
    clouds.visible = effectsVisible && cloud > 0.02;
    rain.visible = effectsVisible && raining;
  }
  setWeather(weather);

  function updateClouds(step: number) {
    clouds.visible = effectsVisible && cloud > 0.02;
    if (!clouds.visible) return;

    cloudMat.opacity = 0.25 + 0.65 * cloud;
    cloudMat.color.copy(WHITE).lerp(STORM_CLOUD, raining ? 0.65 : cloud * 0.25);

    const coverScale = 0.45 + 0.65 * cloud;
    let idx = 0;
    for (const c of clusters) {
      c.x += c.speed * step;
      if (c.x > CLOUD_SPAN_X) c.x -= CLOUD_SPAN_X * 2;
      const baseScale = c.scale * coverScale;
      for (const p of c.puffs) {
        cloudMatrix.compose(
          cloudPos.set(
            c.x + p.ox * coverScale,
            c.y + p.oy * coverScale,
            c.z + p.oz * coverScale,
          ),
          cloudQuat,
          cloudScl.set(p.sx * baseScale, p.sy * baseScale, p.sz * baseScale),
        );
        clouds.setMatrixAt(idx++, cloudMatrix);
      }
    }
    clouds.instanceMatrix.needsUpdate = true;
  }

  function updateRain(step: number) {
    rain.visible = effectsVisible && raining;
    if (!rain.visible) return;

    for (let i = 0; i < RAIN_COUNT; i++) {
      const xIdx = i * 3;
      const yIdx = xIdx + 1;
      let x = rainPositions[xIdx]! + 320 * step;
      if (x > RAIN_HALF_X) x -= RAIN_HALF_X * 2;
      let y = rainPositions[yIdx]! - rainSpeeds[i]! * step;
      if (y < 0) y += RAIN_HEIGHT;
      rainPositions[xIdx] = x;
      rainPositions[yIdx] = y;
    }
    rainPosAttr.needsUpdate = true;
  }

  function update(simMinutes: number, dt = 0.016, focusX = 0, focusZ = 0) {
    const step = Math.min(Math.max(dt, 0), 0.25);
    const t = ((simMinutes % 1440) + 1440) % 1440;
    // day factor 0..1 with ~45 min twilight ramps
    const day =
      t < SUNRISE - 45 || t > SUNSET + 45 ? 0
      : t < SUNRISE + 45 ? (t - (SUNRISE - 45)) / 90
      : t > SUNSET - 45 ? (SUNSET + 45 - t) / 90
      : 1;
    nightFactor = 1 - day;
    const twilight = day > 0 && day < 1;

    sky.copy(NIGHT).lerp(DAY, day);
    if (twilight) sky.lerp(DAWN, 0.55 * Math.sin(day * Math.PI));
    // weather desaturates/darkens the daytime sky
    sky.lerp(raining ? STORM : OVERCAST, cloud * day * (raining ? 0.85 : 0.6));
    (scene.background as THREE.Color).copy(sky);
    fog.color.copy(sky);

    // sun path: east -> overhead -> west; keep sun above horizon during twilight so it never shines upward from underground
    const f = Math.max(0, Math.min(1, (t - SUNRISE) / (SUNSET - SUNRISE)));
    const ang = f * Math.PI;
    const elev = Math.sin(ang);
    sun.position.set(Math.cos(ang) * 40000, Math.max(elev * 45000, 1500), 12000);
    sun.intensity = day * (4.8 - cloud * 2.2) + 0.04;
    sunCol.setHSL(0.1, twilight ? 0.7 : 0.25, 0.5 + 0.3 * day);
    sun.color.copy(sunCol);
    hemi.intensity = 0.34 + day * (2.6 - cloud * 1.0);
    hemi.color.copy(sky).lerp(WHITE, 0.35 * day);
    hemi.groundColor.set(0x2a3242).multiplyScalar(0.5 + day);
    moon.intensity = (1 - day) * 0.68;

    rain.position.set(focusX, 0, focusZ);
    updateClouds(step);
    updateRain(step);
  }

  function getNightFactor(): number {
    return nightFactor;
  }

  function setEffectsVisible(visible: boolean): void {
    effectsVisible = visible;
    clouds.visible = effectsVisible && cloud > 0.02;
    rain.visible = effectsVisible && raining;
  }

  return { update, setWeather, getNightFactor, setEffectsVisible };
}