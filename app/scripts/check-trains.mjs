// Self-check for src/trains.ts interpolation & 6-layer articulated KRL model.
// A Bun runtime plugin resolves 'three' to a stub exporting only the classes createTrains touches.
import assert from 'node:assert/strict';
import { plugin } from 'bun';

class V3 {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
  set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
  distanceTo(v) { return Math.hypot(this.x - v.x, this.y - v.y, this.z - v.z); }
}
class Quaternion {
  setFromAxisAngle() { return this; }
  identity() { return this; }
}
class Matrix4 {
  constructor() { this._last = { x: 0, y: 0, z: 0, sx: 0, sy: 0, sz: 0 }; }
  compose(p, _q, s) {
    this._last = { x: p.x, y: p.y, z: p.z, sx: s.x, sy: s.y, sz: s.z };
    return this;
  }
}
class Color {
  constructor(c = 0) { this.c = c; }
  set(c) { this.c = c; return this; }
  setHex(c) { this.c = c; return this; }
  copy(c) { this.c = c?.c ?? c; return this; }
  lerp() { return this; }
}
class InstancedMesh {
  constructor(g, m, count) {
    this.geometry = g;
    this.material = m;
    this.count = count;
    this.matrices = [];
    this.colors = [];
    this.instanceMatrix = { needsUpdate: false };
    this.instanceColor = { needsUpdate: false };
  }
  setMatrixAt(i, mat) { this.matrices[i] = { ...mat._last }; }
  setColorAt(i, c) { this.colors[i] = c; }
}
class Mesh {
  constructor(g, m) {
    this.geometry = g;
    this.material = m;
    this.position = new V3();
    this.rotation = new V3();
    this.scale = new V3(1, 1, 1);
    this.visible = true;
    this.frustumCulled = true;
  }
}
class BufferAttribute {
  constructor(array, itemSize) {
    this.array = array;
    this.itemSize = itemSize;
    this.count = array.length / itemSize;
  }
  getX(i) { return this.array[i * this.itemSize] ?? 0; }
  getY(i) { return this.array[i * this.itemSize + 1] ?? 0; }
  getZ(i) { return this.array[i * this.itemSize + 2] ?? 0; }
}
class Geo {
  constructor() { this._attrs = new Map(); }
  rotateZ() { return this; }
  translate() { return this; }
  toNonIndexed() { return this; }
  getAttribute(name) { return this._attrs.get(name); }
  setAttribute(name, attr) { this._attrs.set(name, attr); return this; }
}
class BoxGeo extends Geo {
  constructor(w = 1, h = 1, d = 1) {
    super();
    const n = 36;
    const pos = new Float32Array(n * 3);
    const norm = new Float32Array(n * 3);
    // populate min/max corner vertices so bounds can be inspected
    pos[0] = -w / 2; pos[1] = -h / 2; pos[2] = -d / 2;
    pos[3] = w / 2; pos[4] = h / 2; pos[5] = d / 2;
    this.setAttribute('position', new BufferAttribute(pos, 3));
    this.setAttribute('normal', new BufferAttribute(norm, 3));
  }
}
const stub = {
  exports: {
    Scene: class {},
    BoxGeometry: BoxGeo,
    RingGeometry: Geo,
    MeshBasicMaterial: class {
      constructor(p = {}) { Object.assign(this, p); this.color = new Color(p.color ?? 0xffffff); }
    },
    BufferGeometry: Geo,
    BufferAttribute,
    MeshToonMaterial: class {
      constructor(p = {}) {
        Object.assign(this, p);
        this.color = new Color(p.color ?? 0xffffff);
        this.emissive = new Color(p.emissive ?? 0);
        this.emissiveIntensity = p.emissiveIntensity ?? 0;
      }
    },
    MeshStandardMaterial: class {
      constructor(p = {}) {
        Object.assign(this, p);
        this.color = new Color(p.color ?? 0xffffff);
        this.emissive = new Color(p.emissive ?? 0);
        this.emissiveIntensity = p.emissiveIntensity ?? 0;
        this.roughness = p.roughness ?? 0.88;
        this.metalness = p.metalness ?? 0.04;
      }
    },
    DataTexture: class { constructor() { this.needsUpdate = false; } },
    RedFormat: 0,
    NearestFilter: 0,
    DoubleSide: 2,
    InstancedMesh,
    Mesh,
    Matrix4,
    Quaternion,
    Vector3: V3,
    Sphere: class {
      constructor(center, radius) { this.center = center; this.radius = radius; }
      clone() { return new this.constructor(this.center, this.radius); }
    },
    CatmullRomCurve3: class {
      constructor(pts) { this.pts = pts; }
      getPoint(u, target = new V3()) {
        const n = this.pts.length - 1;
        const scaled = Math.max(0, Math.min(1, u)) * n;
        const i = Math.min(n - 1, Math.floor(scaled));
        const f = scaled - i;
        const a = this.pts[i], b = this.pts[i + 1];
        return target.set(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f, a.z + (b.z - a.z) * f);
      }
      getTangent(u, target = new V3()) {
        const n = this.pts.length - 1;
        const scaled = Math.max(0, Math.min(1, u)) * n;
        const i = Math.min(n - 1, Math.floor(scaled));
        const a = this.pts[i], b = this.pts[i + 1];
        const dx = b.x - a.x, dz = b.z - a.z;
        const len = Math.hypot(dx, dz) || 1;
        return target.set(dx / len, 0, dz / len);
      }
    },
    Color,
  },
  loader: 'object',
};
plugin({
  name: 'three-stub',
  setup(build) {
    build.module('three', () => stub);
  },
});
// plugin only affects later dynamic imports
const { createTrains } = await import('../src/trains.ts');

const project = (lat, lon) => ({ x: lon * 100, z: -lat * 100 });
const data = {
  stations: { A: { lat: 0, lon: 0 }, B: { lat: 0, lon: 0.01 } },
  trains: { T1: { line: 'bogor', stops: [{ st: 'A', min: 600 }, { st: 'B', min: 610 }] } },
  lines: { bogor: { color: '#E30A16' } },
};
const trains = createTrains({ add() {} }, data, project);

// midpoint at t=605: A(0,0) -> B(1,0) => (0.5, 0) + right-lane offset (0, +20)
trains.update(605);
let p = trains.positions();
assert.equal(p.length, 1);
assert.equal(p[0].id, 'T1');
assert.ok(Math.abs(p[0].x - 0.5) < 1e-9, `x=${p[0].x}`);
assert.ok(Math.abs(p[0].z - 20) < 1e-9, `z=${p[0].z}`);

// inactive outside the run
trains.update(700);
assert.equal(trains.positions().length, 0);

// dwell within ±0.4 min snaps to the station (plus lane offset)
trains.update(600.3);
p = trains.positions();
assert.equal(p.length, 1);
assert.equal(p[0].x, 0);
assert.equal(p[0].z, 20);
trains.update(609.7);
p = trains.positions();
assert.equal(p.length, 1);
assert.ok(Math.abs(p[0].x - 1) < 1e-9);

// overnight: min > 1440 matches normalized sim time + 1440
const night = {
  ...data,
  trains: { N1: { line: 'bogor', stops: [{ st: 'A', min: 1430 }, { st: 'B', min: 1450 }] } },
};
const nt = createTrains({ add() {} }, night, project);
nt.update(5); // 5 + 1440 = 1445 => remapped across dwell [1430.4 .. 1449.6] => 14.6 / 19.2
p = nt.positions();
assert.equal(p.length, 1);
assert.ok(Math.abs(p[0].x - (14.6 / 19.2)) < 1e-9, `overnight x=${p[0].x}`);

// smooth dwell-to-motion transition on 1-min hop (no 40% jump)
const shortHop = {
  ...data,
  trains: { S1: { line: 'bogor', stops: [{ st: 'A', min: 600 }, { st: 'B', min: 601 }] } },
};
const sh = createTrains({ add() {} }, shortHop, project);
sh.update(600.36); // right after 0.35 min clamped dwell -> f should be ~0.033, NOT 0.36
p = sh.positions();
assert.equal(p.length, 1);
assert.ok(p[0].x < 0.05, `short hop jumped on departure: x=${p[0].x}`);

// opposing trains on the same segment sit on opposite sides (LANE=20 -> gap >= 40)
const twoWay = {
  ...data,
  trains: {
    T1: { line: 'bogor', stops: [{ st: 'A', min: 600 }, { st: 'B', min: 610 }] },
    T2: { line: 'bogor', stops: [{ st: 'B', min: 600 }, { st: 'A', min: 610 }] },
  },
};
const tw = createTrains({ add() {} }, twoWay, project);
tw.update(605);
p = tw.positions();
assert.equal(p.length, 2);
assert.ok(Math.abs(p[0].z - p[1].z) >= 40, `lane gap=${Math.abs(p[0].z - p[1].z)}`);

// same-direction trains within 220m get overtake nudge of 32m
const sameWay = {
  ...data,
  trains: {
    T1: { line: 'bogor', stops: [{ st: 'A', min: 600 }, { st: 'B', min: 610 }] },
    T2: { line: 'bogor', stops: [{ st: 'A', min: 600 }, { st: 'B', min: 610 }] },
  },
};
const sw = createTrains({ add() {} }, sameWay, project);
sw.update(605);
p = sw.positions();
assert.equal(p.length, 2);
assert.ok(Math.abs(p[1].z - p[0].z - 32) < 1e-9, `overtake gap=${p[1].z - p[0].z}`);

// t wraps: 1445 normalizes to 5, still catches the overnight run
nt.update(1445);
assert.equal(nt.positions().length, 1);

// Multi-line + car formation + 6-layer KRL model + cameraDistance + beacon + picking tests
const multiScene = {
  added: [],
  add(obj) { this.added.push(obj); },
};
const multiData = {
  stations: {
    A: { lat: 0, lon: 0 },
    B: { lat: 0, lon: 10 },
    C: { lat: -10, lon: 0 },
    D: { lat: -10, lon: 10 },
  },
  lines: {
    bogor: { color: '#E30A16' },
    merak: { color: '#10B981' },
    cikarang: { color: '#3B82F6' },
  },
  trains: {
    B1: { line: 'bogor', cars: 12, stops: [{ st: 'A', min: 600 }, { st: 'B', min: 610 }] },
    M1: { line: 'merak', cars: 4, stops: [{ st: 'C', min: 600 }, { st: 'D', min: 610 }] },
    C1: { line: 'cikarang', cars: 8, stops: [{ st: 'C', min: 800 }, { st: 'D', min: 810 }] },
  },
};
const multi = createTrains(multiScene, multiData, project);
// added meshes: [beaconMesh, shellMesh, liveryMesh, darkMesh, roofMesh, winMesh, lightMesh]
const beaconMesh = multiScene.added.find((o) => o instanceof Mesh);
const instanced = multiScene.added.filter((o) => o instanceof InstancedMesh);
assert.ok(beaconMesh);
assert.equal(instanced.length, 6);
const [shellMesh, liveryMesh, darkMesh, roofMesh, winMesh, lightMesh] = instanced;
assert.ok(liveryMesh.colors[0] && liveryMesh.colors[1] && liveryMesh.colors[2]);
assert.ok(lightMesh.geometry.getAttribute('color'), 'lightMesh should carry vertex colors');
assert.ok(darkMesh.geometry.getAttribute('position').count > 0);
assert.ok(roofMesh.geometry.getAttribute('position').count > 0);

// activeCounts() counts active trains per line
multi.update(605);
assert.deepEqual(multi.activeCounts(), { bogor: 1, merak: 1, cikarang: 0 });

// car count scaling at city scale (cameraDistance omitted / <= 4500):
// SF12 -> 1.30, SF4 -> 0.68, Y/Z -> 1.0, Y -> railTopY (22) + 7.1 * effScaleYZ = 29.1
assert.ok(Math.abs(shellMesh.matrices[0].sx - 1.30) < 1e-9);
assert.ok(Math.abs(shellMesh.matrices[0].sy - 1.0) < 1e-9);
assert.ok(Math.abs(shellMesh.matrices[0].sz - 1.0) < 1e-9);
assert.ok(Math.abs(shellMesh.matrices[0].y - (22 + 7.1)) < 1e-9);
assert.ok(Math.abs(shellMesh.matrices[1].sx - 0.68) < 1e-9);
assert.equal(shellMesh.matrices[2].sx, 0); // C1 inactive at t=605
assert.ok(Math.abs(liveryMesh.matrices[0].sx - 1.30) < 1e-9);
assert.ok(Math.abs(lightMesh.matrices[0].sx - 1.30) < 1e-9);

// SF8 -> 1.0 at t=805
multi.update(805, 1000);
assert.ok(Math.abs(shellMesh.matrices[2].sx - 1.0) < 1e-9);
assert.ok(Math.abs(shellMesh.matrices[2].sy - 1.0) < 1e-9);

// cameraDistance adaptive scaling: <= 4500 stays 1.0; > 4500 boosts smoothly up to 1.28x X / 1.55x YZ
multi.update(605, 1000);
const closeX = shellMesh.matrices[0].sx;
const closeY = shellMesh.matrices[0].sy;
assert.ok(Math.abs(closeX - 1.30) < 1e-9);
assert.ok(Math.abs(closeY - 1.0) < 1e-9);

multi.update(605, 30000);
const midX = shellMesh.matrices[0].sx;
const midY = shellMesh.matrices[0].sy;
assert.ok(midX > closeX && midX < 1.30 * 1.28, `midX=${midX}`);
assert.ok(midY > 1.0 && midY < 1.55, `midY=${midY}`);

multi.update(605, 42000);
assert.ok(Math.abs(shellMesh.matrices[0].sx - 1.30 * 1.28) < 1e-9);
assert.ok(Math.abs(shellMesh.matrices[0].sy - 1.55) < 1e-9);
assert.ok(Math.abs(shellMesh.matrices[0].sz - 1.55) < 1e-9);

// reset back to close camera distance for remaining tests
multi.update(605, 1000);

// getPosition() returns live {x, z} when active and null when inactive
const b1Pos = multi.getPosition('B1');
assert.ok(b1Pos && Math.abs(b1Pos.x - 500) < 1e-9 && Math.abs(b1Pos.z - 20) < 1e-9);
assert.equal(multi.getPosition('C1'), null);
assert.equal(multi.getPosition('UNKNOWN'), null);

// getPose() returns {x, z, rot, dwelling} when active and null when inactive
const b1PoseMoving = multi.getPose('B1');
assert.ok(b1PoseMoving);
assert.ok(Math.abs(b1PoseMoving.x - 500) < 1e-9);
assert.ok(Math.abs(b1PoseMoving.z - 20) < 1e-9);
assert.ok(Math.abs(b1PoseMoving.rot - 0) < 1e-9);
assert.equal(b1PoseMoving.dwelling, false);
assert.equal(multi.getPose('C1'), null);
multi.update(600.2);
const b1PoseDwell = multi.getPose('B1');
assert.ok(b1PoseDwell && b1PoseDwell.dwelling === true && Math.abs(b1PoseDwell.rot) < 1e-9);
multi.update(605, 1000);

// setSelected() shows/moves beacon (at railTopY + 1.5 = 23.5) for active visible train, hides when null or inactive
assert.equal(beaconMesh.visible, false);
multi.setSelected('B1');
assert.equal(beaconMesh.visible, true);
assert.ok(Math.abs(beaconMesh.position.y - 23.5) < 1e-9);
assert.ok(Math.abs(beaconMesh.position.x - b1Pos.x) < 1e-9);
assert.ok(Math.abs(beaconMesh.position.z - b1Pos.z) < 1e-9);
multi.setSelected('C1'); // inactive
assert.equal(beaconMesh.visible, false);
multi.setSelected('B1');
assert.equal(beaconMesh.visible, true);
multi.setSelected(null);
assert.equal(beaconMesh.visible, false);

// setVisibleLine() hides non-matching trains across all 6 meshes, preserves activeCounts(), blocks picking hidden trains
multi.setSelected('B1');
multi.setVisibleLine('merak');
assert.deepEqual(multi.activeCounts(), { bogor: 1, merak: 1, cikarang: 0 });
for (const mesh of instanced) {
  assert.equal(mesh.matrices[0].sx, 0); // B1 hidden
  assert.ok(mesh.matrices[1].sx > 0); // M1 visible
}
assert.equal(beaconMesh.visible, false); // selected B1 hidden by filter

// generous pick() fallback & direct hit on shellMesh/liveryMesh & visibleLine enforcement
const makeRaycaster = (targetX, targetZ, directHits = []) => ({
  intersectObject: () => directHits,
  ray: {
    origin: new V3(targetX, 1022, targetZ),
    distanceSqToPoint: (pt) => (pt.x - targetX) ** 2 + (pt.z - targetZ) ** 2,
  },
});
// near B1 (x=500, z=20) while filtered to merak -> cannot pick B1
assert.equal(multi.pick(makeRaycaster(500, 20)), null);
// near M1 (x=500, z=1020) within ~120 units -> picks M1 via ray fallback
assert.equal(multi.pick(makeRaycaster(560, 1080)), 'M1');
// direct hit on hidden B1 (instanceId=0) ignored while filtered to merak
assert.equal(multi.pick(makeRaycaster(500, 20, [{ instanceId: 0 }])), null);

// clearing filter restores B1 visibility, beacon, and picking
multi.setVisibleLine(null);
assert.ok(shellMesh.matrices[0].sx > 0);
assert.equal(beaconMesh.visible, true);
assert.equal(multi.pick(makeRaycaster(580, 70)), 'B1');

// direct hit on liveryMesh / shellMesh picks visible train
assert.equal(multi.pick({
  intersectObject: (obj) => (obj === liveryMesh ? [{ instanceId: 1, distance: 50 }] : []),
  ray: null,
}), 'M1');

// setNightFactor() adjusts window emissive to #ffe28a with intensity 1.6 at night=1
multi.setNightFactor(1);
assert.equal(winMesh.material.emissive.c, 0xffe28a);
assert.ok(Math.abs(winMesh.material.emissiveIntensity - 1.6) < 1e-9);
multi.setNightFactor(0);
assert.equal(winMesh.material.emissiveIntensity, 0);

// setSizeScale() / getSizeScale() clamps to [0.3, 5.0] and updates matrices immediately
assert.equal(multi.getSizeScale(), 1);
multi.setSizeScale(2.5);
assert.equal(multi.getSizeScale(), 2.5);
assert.ok(Math.abs(shellMesh.matrices[0].sx - 1.30 * 2.5) < 1e-9);
assert.ok(Math.abs(shellMesh.matrices[0].sy - 2.5) < 1e-9);
assert.ok(Math.abs(shellMesh.matrices[0].sz - 2.5) < 1e-9);
assert.ok(Math.abs(shellMesh.matrices[0].y - (22 + 7.1 * 2.5)) < 1e-9);
multi.setSizeScale(10);
assert.equal(multi.getSizeScale(), 5.0);
multi.setSizeScale(0.1);
assert.equal(multi.getSizeScale(), 0.3);
multi.setSizeScale(2.5);
assert.equal(multi.getSizeScale(), 2.5);

// Skipped-station curve following (e.g. A -> C via bent middle station B)
const bentData = {
  stations: {
    A: { lat: 0, lon: 0 },
    B: { lat: -10, lon: 5 }, // z = +1000, x = 500 (strong bend south)
    C: { lat: 0, lon: 10 },  // z = 0, x = 1000
  },
  lines: {
    bst: { color: '#8A8D91', segments: [['A', 'B', 'C']] },
  },
  trains: {
    EX1: { line: 'bst', stops: [{ st: 'A', min: 600 }, { st: 'C', min: 610 }] },
  },
};
const bent = createTrains({ add() {} }, bentData, project);
bent.update(605); // midpoint passes right through B (z ≈ 1000), NOT straight chord (z ≈ 0)
const exPos = bent.getPosition('EX1');
assert.ok(exPos && exPos.z > 900, `skipped-station train cut corner instead of following bend: z=${exPos?.z}`);

console.log('check-trains: all assertions passed');
