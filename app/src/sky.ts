import * as THREE from 'three';

export interface Weather {
  cloud_cover?: number; // 0..100
  precipitation?: number; // mm
  weather_code?: number; // WMO
  temperature_2m?: number;
}

// Sky + sun/moon + shadows + understated weather driven by sim clock (WIB minutes).
// Jakarta: sunrise ~05:30, sunset ~17:45 year-round (equatorial).
const SUNRISE = 5.5 * 60;
const SUNSET = 17.75 * 60;

const NIGHT_ZENITH = new THREE.Color(0x0b0f17);
const NIGHT_HORIZON = new THREE.Color(0x1d2738);
const NIGHT_FOG = new THREE.Color(0x161f2e);

const DAY_ZENITH = new THREE.Color(0x59799c);
const DAY_HORIZON = new THREE.Color(0xb7c6d4);
const DAY_FOG = new THREE.Color(0xb0bfcd);

const TWILIGHT_ZENITH = new THREE.Color(0x222c42);
const TWILIGHT_HORIZON = new THREE.Color(0xcf845a);
const TWILIGHT_GLOW = new THREE.Color(0xffb478);
const DAY_GLOW = new THREE.Color(0xfff1dc);

const OVERCAST_ZENITH = new THREE.Color(0x636f7b);
const OVERCAST_HORIZON = new THREE.Color(0x88939e);
const STORM_ZENITH = new THREE.Color(0x46505b);
const STORM_HORIZON = new THREE.Color(0x626c76);

const SUN_WARM = new THREE.Color(0xffaa6c);
const SUN_DAY = new THREE.Color(0xfff4e4);
const WHITE = new THREE.Color(0xffffff);
const GROUND_DAY = new THREE.Color(0x3e3c38);
const GROUND_NIGHT = new THREE.Color(0x141821);

const CLOUD_SHEETS = 22;
const CLOUD_SPAN_X = 72000;
const RAIN_STREAKS = 600;
const RAIN_HEIGHT = 9500;
const RAIN_HALF_X = 16000;
const RAIN_HALF_Z = 16000;

function seeded(i: number): number {
  const s = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

// Soft multi-lobe cloud wisp texture so high-altitude cloud sheets feather smoothly
function createCloudSheetTexture(): THREE.DataTexture {
  const size = 96;
  const data = new Uint8Array(size * size * 4);
  const lobes = [
    { x: 0.48, y: 0.50, rx: 0.36, ry: 0.28, w: 0.85 },
    { x: 0.30, y: 0.46, rx: 0.24, ry: 0.20, w: 0.65 },
    { x: 0.66, y: 0.54, rx: 0.25, ry: 0.21, w: 0.62 },
    { x: 0.52, y: 0.64, rx: 0.22, ry: 0.17, w: 0.50 },
  ];

  for (let y = 0; y < size; y++) {
    const ny = y / (size - 1);
    for (let x = 0; x < size; x++) {
      const nx = x / (size - 1);
      let acc = 0;
      for (const l of lobes) {
        const dx = (nx - l.x) / l.rx;
        const dy = (ny - l.y) / l.ry;
        const d2 = dx * dx + dy * dy;
        if (d2 < 1) {
          const falloff = 1 - d2;
          acc += falloff * falloff * l.w;
        }
      }
      const alpha = Math.round(Math.min(1, acc) * 255);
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

export function createSky(scene: THREE.Scene, weather: Weather) {
  // Atmospheric sky dome interpolating zenith, horizon, and subtle directional sun glow
  const skyUniforms = {
    uZenithColor: { value: DAY_ZENITH.clone() },
    uHorizonColor: { value: DAY_HORIZON.clone() },
    uSunDir: { value: new THREE.Vector3(0.4, 0.6, 0.2).normalize() },
    uSunGlowColor: { value: DAY_GLOW.clone() },
    uSunGlowStrength: { value: 0.18 },
  };
  const skyDomeMat = new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uZenithColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uSunDir;
      uniform vec3 uSunGlowColor;
      uniform float uSunGlowStrength;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, 0.0, 1.0);
        float grad = pow(h, 0.55);
        vec3 col = mix(uHorizonColor, uZenithColor, grad);
        float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
        float halo = pow(sunDot, 12.0) * 0.45 + pow(sunDot, 96.0) * 0.65;
        col += uSunGlowColor * halo * uSunGlowStrength;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(210000, 32, 20), skyDomeMat);
  skyDome.frustumCulled = false;
  skyDome.renderOrder = -10;
  scene.add(skyDome);

  // Calibrated directional sun with moving shadow frustum
  const sun = new THREE.DirectionalLight(0xfff4e4, 1.8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -7500;
  sun.shadow.camera.right = 7500;
  sun.shadow.camera.top = 7500;
  sun.shadow.camera.bottom = -7500;
  sun.shadow.camera.near = 2000;
  sun.shadow.camera.far = 90000;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 10;
  scene.add(sun);
  scene.add(sun.target);

  const hemi = new THREE.HemisphereLight(0xb7c6d4, 0x3e3c38, 0.85);
  scene.add(hemi);

  // Cool directional moonlight so night architecture stays readable
  const moon = new THREE.DirectionalLight(0x8da7cc, 0);
  moon.position.set(-25000, 35000, -15000);
  scene.add(moon);

  let cloud = 0.3;
  let raining = false;
  let nightFactor = 0;
  let effectsVisible = true;

  const fog = scene.fog as THREE.Fog;
  const zenithCol = new THREE.Color();
  const horizonCol = new THREE.Color();
  const fogCol = new THREE.Color();
  const glowCol = new THREE.Color();
  const sunCol = new THREE.Color();
  const cloudTint = new THREE.Color();
  const hemiGround = new THREE.Color();
  const sunOffset = new THREE.Vector3();

  // Flat high-altitude translucent cloud sheets (replaces low-poly icosahedron balls)
  const cloudGeo = new THREE.PlaneGeometry(1, 1);
  cloudGeo.rotateX(-Math.PI / 2);
  const cloudMat = new THREE.MeshBasicMaterial({
    color: 0xe6ecf2,
    map: createCloudSheetTexture(),
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const clouds = new THREE.InstancedMesh(cloudGeo, cloudMat, CLOUD_SHEETS);
  clouds.frustumCulled = false;
  clouds.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  interface CloudSheet {
    x: number;
    y: number;
    z: number;
    sx: number;
    sz: number;
    rot: number;
    speed: number;
  }

  const sheets: CloudSheet[] = [];
  for (let i = 0; i < CLOUD_SHEETS; i++) {
    sheets.push({
      x: (seeded(i * 6 + 1) * 2 - 1) * CLOUD_SPAN_X,
      y: 14500 + seeded(i * 6 + 2) * 3000,
      z: (seeded(i * 6 + 3) * 2 - 1) * 58000,
      sx: 11000 + seeded(i * 6 + 4) * 14000,
      sz: 6500 + seeded(i * 6 + 5) * 8500,
      rot: (seeded(i * 6 + 6) - 0.5) * 0.6,
      speed: 70 + seeded(i * 6 + 7) * 90,
    });
  }
  scene.add(clouds);

  const cloudMatrix = new THREE.Matrix4();
  const cloudPos = new THREE.Vector3();
  const cloudQuat = new THREE.Quaternion();
  const cloudScl = new THREE.Vector3();
  const upAxis = new THREE.Vector3(0, 1, 0);

  // Delicate diagonal rain line-segments localized around camera target
  const rainPositions = new Float32Array(RAIN_STREAKS * 2 * 3);
  const rainBaseXZ = new Float32Array(RAIN_STREAKS * 2);
  const rainY = new Float32Array(RAIN_STREAKS);
  const rainSpeeds = new Float32Array(RAIN_STREAKS);
  for (let i = 0; i < RAIN_STREAKS; i++) {
    rainBaseXZ[i * 2] = (seeded(i * 4 + 10) * 2 - 1) * RAIN_HALF_X;
    rainBaseXZ[i * 2 + 1] = (seeded(i * 4 + 11) * 2 - 1) * RAIN_HALF_Z;
    rainY[i] = seeded(i * 4 + 12) * RAIN_HEIGHT;
    rainSpeeds[i] = 3600 + seeded(i * 4 + 13) * 1600;
  }
  const rainGeo = new THREE.BufferGeometry();
  const rainPosAttr = new THREE.BufferAttribute(rainPositions, 3);
  rainPosAttr.setUsage(THREE.DynamicDrawUsage);
  rainGeo.setAttribute('position', rainPosAttr);

  const rainMat = new THREE.LineBasicMaterial({
    color: 0x9cb3c9,
    transparent: true,
    opacity: 0.2,
    depthWrite: false,
  });
  const rain = new THREE.LineSegments(rainGeo, rainMat);
  rain.frustumCulled = false;
  scene.add(rain);

  function setWeather(w: Weather) {
    cloud = Math.min(Math.max(w.cloud_cover ?? 30, 0), 100) / 100;
    const code = w.weather_code ?? 0;
    const precip = w.precipitation ?? 0;
    const isDrizzle = code >= 51 && code <= 57;
    raining = precip >= 0.2 || code >= 51;
    rainMat.opacity = isDrizzle && precip < 0.5 ? 0.16 : 0.24;
    clouds.visible = effectsVisible && cloud > 0.05;
    rain.visible = effectsVisible && raining;
  }
  setWeather(weather);

  function updateClouds(step: number, twilightStrength: number, day: number) {
    clouds.visible = effectsVisible && cloud > 0.05;
    if (!clouds.visible) return;

    cloudMat.opacity = (0.07 + 0.17 * cloud) * (0.45 + 0.55 * day);
    cloudTint.copy(horizonCol).lerp(WHITE, 0.35 * day);
    if (twilightStrength > 0) {
      cloudTint.lerp(TWILIGHT_HORIZON, twilightStrength * 0.45);
    }
    cloudMat.color.copy(cloudTint);

    const coverScale = 0.65 + 0.45 * cloud;
    for (let i = 0; i < sheets.length; i++) {
      const s = sheets[i]!;
      s.x += s.speed * step;
      if (s.x > CLOUD_SPAN_X) s.x -= CLOUD_SPAN_X * 2;
      cloudMatrix.compose(
        cloudPos.set(s.x, s.y, s.z),
        cloudQuat.setFromAxisAngle(upAxis, s.rot),
        cloudScl.set(s.sx * coverScale, 1, s.sz * coverScale),
      );
      clouds.setMatrixAt(i, cloudMatrix);
    }
    clouds.instanceMatrix.needsUpdate = true;
  }

  function updateRain(step: number) {
    rain.visible = effectsVisible && raining;
    if (!rain.visible) return;

    const streakLenY = 260;
    const streakSlantX = 32;
    for (let i = 0; i < RAIN_STREAKS; i++) {
      let y = rainY[i]! - rainSpeeds[i]! * step;
      if (y < 0) y += RAIN_HEIGHT;
      rainY[i] = y;

      const x = rainBaseXZ[i * 2]!;
      const z = rainBaseXZ[i * 2 + 1]!;
      const o = i * 6;
      rainPositions[o] = x;
      rainPositions[o + 1] = y;
      rainPositions[o + 2] = z;
      rainPositions[o + 3] = x + streakSlantX;
      rainPositions[o + 4] = y + streakLenY;
      rainPositions[o + 5] = z;
    }
    rainPosAttr.needsUpdate = true;
  }

  function update(simMinutes: number, dt = 0.016, focusX = 0, focusZ = 0) {
    const step = Math.min(Math.max(dt, 0), 0.25);
    const t = ((simMinutes % 1440) + 1440) % 1440;
    const day =
      t < SUNRISE - 45 || t > SUNSET + 45 ? 0
      : t < SUNRISE + 45 ? (t - (SUNRISE - 45)) / 90
      : t > SUNSET - 45 ? (SUNSET + 45 - t) / 90
      : 1;
    nightFactor = 1 - day;
    const twilightStrength = day > 0 && day < 1 ? Math.sin(day * Math.PI) : 0;

    zenithCol.copy(NIGHT_ZENITH).lerp(DAY_ZENITH, day);
    horizonCol.copy(NIGHT_HORIZON).lerp(DAY_HORIZON, day);
    fogCol.copy(NIGHT_FOG).lerp(DAY_FOG, day);

    if (twilightStrength > 0) {
      zenithCol.lerp(TWILIGHT_ZENITH, twilightStrength * 0.65);
      horizonCol.lerp(TWILIGHT_HORIZON, twilightStrength * 0.78);
      fogCol.lerp(TWILIGHT_HORIZON, twilightStrength * 0.48);
    }

    const weatherWeight = cloud * day * (raining ? 0.78 : 0.48);
    if (weatherWeight > 0) {
      zenithCol.lerp(raining ? STORM_ZENITH : OVERCAST_ZENITH, weatherWeight);
      horizonCol.lerp(raining ? STORM_HORIZON : OVERCAST_HORIZON, weatherWeight);
      fogCol.lerp(raining ? STORM_HORIZON : OVERCAST_HORIZON, weatherWeight);
    }

    skyUniforms.uZenithColor.value.copy(zenithCol);
    skyUniforms.uHorizonColor.value.copy(horizonCol);
    glowCol.copy(DAY_GLOW).lerp(TWILIGHT_GLOW, twilightStrength);
    skyUniforms.uSunGlowColor.value.copy(glowCol);
    skyUniforms.uSunGlowStrength.value =
      (0.14 + twilightStrength * 0.55) * (1 - cloud * 0.65) * Math.min(1, day * 2);

    (scene.background as THREE.Color).copy(horizonCol);
    fog.color.copy(fogCol);
    fog.near = 22000 - cloud * 6000;
    fog.far = 92000 - cloud * 26000;

    // Sun trajectory: east -> zenith -> west; snap shadow target to 150m grid to prevent shimmer
    const f = Math.max(0, Math.min(1, (t - SUNRISE) / (SUNSET - SUNRISE)));
    const ang = f * Math.PI;
    const elev = Math.sin(ang);
    sunOffset.set(Math.cos(ang) * 40000, Math.max(elev * 45000, 3200), 14000);
    skyUniforms.uSunDir.value.copy(sunOffset).normalize();

    const snapX = Math.round(focusX / 150) * 150;
    const snapZ = Math.round(focusZ / 150) * 150;
    sun.target.position.set(snapX, 0, snapZ);
    sun.position.set(snapX + sunOffset.x, sunOffset.y, snapZ + sunOffset.z);

    sun.intensity = day * (2.6 - cloud * 0.85) + twilightStrength * 1.35;
    sunCol.copy(SUN_DAY).lerp(SUN_WARM, twilightStrength * 0.85);
    sun.color.copy(sunCol);

    hemi.intensity = 0.48 + day * (0.95 - cloud * 0.22) + twilightStrength * 0.25;
    hemi.color.copy(horizonCol).lerp(WHITE, 0.25 * day);
    if (twilightStrength > 0) {
      hemi.color.lerp(TWILIGHT_HORIZON, 0.35 * twilightStrength);
    }
    hemiGround.copy(GROUND_NIGHT).lerp(GROUND_DAY, day);
    hemi.groundColor.copy(hemiGround);
    moon.intensity = (1 - day) * 0.85;

    rain.position.set(focusX, 0, focusZ);
    updateClouds(step, twilightStrength, day);
    updateRain(step);
  }

  function getNightFactor(): number {
    return nightFactor;
  }

  function setEffectsVisible(visible: boolean): void {
    effectsVisible = visible;
    clouds.visible = effectsVisible && cloud > 0.05;
    rain.visible = effectsVisible && raining;
  }

  return { update, setWeather, getNightFactor, setEffectsVisible };
}
