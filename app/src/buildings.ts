import * as THREE from 'three';
import { fetchCachedBinary } from './cache';

const nightUniform = { value: 0 };

function hash01(seed: number): number {
  const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

// Deterministic architectural concrete / limestone / slate-glass massing color
function architecturalMassingColor(
  cx: number,
  cz: number,
  h: number,
  out: THREE.Color,
): THREE.Color {
  const t = hash01(cx * 0.013 + cz * 0.029 + h * 0.17);
  if (h < 18) {
    // Low-rise: warm mineral concrete / limestone (#6c6862 .. #7a756d)
    const r = (0x6c + t * 0x0e) / 255;
    const g = (0x68 + t * 0x0d) / 255;
    const b = (0x62 + t * 0x0b) / 255;
    return out.setRGB(r, g, b, THREE.SRGBColorSpace);
  }
  if (h < 65) {
    // Mid-rise: calm architectural concrete (#7c8086 .. #8c9095)
    const r = (0x7c + t * 0x10) / 255;
    const g = (0x80 + t * 0x10) / 255;
    const b = (0x86 + t * 0x0f) / 255;
    return out.setRGB(r, g, b, THREE.SRGBColorSpace);
  }
  // High-rise towers: cool architectural glass-stone (#8c96a2 .. #a2acb6)
  const r = (0x8c + t * 0x16) / 255;
  const g = (0x96 + t * 0x16) / 255;
  const b = (0xa2 + t * 0x14) / 255;
  return out.setRGB(r, g, b, THREE.SRGBColorSpace);
}

function createBuildingMaterial(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    roughness: 0.8,
    metalness: 0.08,
  });
  mat.customProgramCacheKey = () => 'krl-arch-buildings-v1';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = nightUniform;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying float vLocalY;
        varying float vBuildH;
        varying float vWallMask;
        varying vec2 vWallCoord;
        varying float vSeed;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vLocalY = position.y + 0.5;
        vWallMask = step(abs(normal.y), 0.5);
        #ifdef USE_INSTANCING
          vBuildH = length(instanceMatrix[1].xyz);
          float bWidth = length(instanceMatrix[0].xyz);
          float bDepth = length(instanceMatrix[2].xyz);
          vSeed = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
          vWallCoord = vec2((position.x * bWidth + position.z * bDepth), vLocalY * vBuildH);
        #else
          vBuildH = 20.0;
          vSeed = 0.5;
          vWallCoord = vec2(position.x + position.z, vLocalY * 20.0);
        #endif`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uNight;
        varying float vLocalY;
        varying float vBuildH;
        varying float vWallMask;
        varying vec2 vWallCoord;
        varying float vSeed;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // Base contact ambient occlusion grounding every mass on the board
        float baseAo = mix(0.66, 1.0, smoothstep(0.0, 0.28, vLocalY));
        diffuseColor.rgb *= baseAo;
        // Faint horizontal floor slab banding on taller facades
        if (vWallMask > 0.5 && vBuildH > 18.0) {
          float slab = sin(vWallCoord.y * 1.45) * 0.035;
          diffuseColor.rgb *= (1.0 + slab);
        }`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        if (uNight > 0.02 && vWallMask > 0.5 && vBuildH > 10.0) {
          float floorCell = floor(vWallCoord.y / 4.2);
          float colCell = floor(vWallCoord.x / 5.5);
          float cellHash = fract(sin(dot(vec2(colCell + vSeed * 17.0, floorCell + vSeed * 31.0), vec2(127.1, 311.7))) * 43758.5453);
          float bandMask = step(0.28, fract(vWallCoord.y / 4.2)) * step(0.22, fract(vWallCoord.x / 5.5));
          float towerWeight = smoothstep(10.0, 68.0, vBuildH);
          float litProb = mix(0.22, 0.45, towerWeight);
          float lit = step(1.0 - litProb, cellHash) * bandMask;
          float levelFade = smoothstep(0.04, 0.14, vLocalY) * (1.0 - smoothstep(0.92, 0.99, vLocalY));
          float strength = mix(0.22, 0.52, towerWeight);
          totalEmissiveRadiance += vec3(0.92, 0.74, 0.46) * lit * levelFade * uNight * strength;
        }`,
      );
  };
  return mat;
}

export function setBuildingsNightFactor(night: number): void {
  nightUniform.value = Math.min(Math.max(night, 0), 1);
}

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
  const mesh = new THREE.InstancedMesh(box, createBuildingMaterial(), n);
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
    mesh.setColorAt(i, architecturalMassingColor(cx, cz, h, col));
  }

  mesh.castShadow = true;
  mesh.receiveShadow = true;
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
