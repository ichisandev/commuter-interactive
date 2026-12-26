import * as THREE from 'three';
import { project } from './geo';
import { toonMaterial } from './toon';
import { buildSharedEdgeMap, computeSegmentOffsetPoints } from './corridor';

export interface Station {
  id: string;
  name: string;
  lat: number;
  lon: number;
  lines: string[];
  closed?: string;
}

export interface LineInfo {
  label: string;
  color: string;
  stations: string[];
  segments?: string[][];
}

export type HoverHit =
  | { type: 'station'; id: string; x: number; y: number }
  | { type: 'train'; id: string; x: number; y: number }
  | null;

type LabelTier = 'major' | 'regular' | 'closed';

interface LabelEntry {
  station: Station;
  el: HTMLButtonElement;
  anchor: THREE.Vector3;
  tier: LabelTier;
  interchange: boolean;
  isTerminal: boolean;
  w: number;
  h: number;
  measured: boolean;
  visible: boolean;
  lastX: number;
  lastY: number;
}

interface CandidateLabel {
  entry: LabelEntry;
  sx: number;
  sy: number;
  priority: number;
}

interface PlacedRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

interface StationPart {
  mesh: THREE.Mesh;
  activeMat: THREE.Material;
  dimMat: THREE.Material;
}

interface StationVisual {
  station: Station;
  parts: StationPart[];
}

function formatClosedLabel(name: string, lang: 'id' | 'en'): string {
  return `${name} (${lang === 'en' ? 'closed' : 'tutup'})`;
}

function estimateLabelWidth(labelText: string, dotsCount: number): number {
  return Math.max(64, Math.ceil(labelText.length * 7.2 + 24 + dotsCount * 9));
}

function createLabelElement(
  station: Station,
  tier: LabelTier,
  lineColors: string[],
  closed: boolean,
  lang: 'id' | 'en',
  coarsePointer: boolean,
  onSelect: (id: string | null) => void,
  onHover?: (hit: HoverHit) => void,
): { el: HTMLButtonElement; labelText: string } {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = `st-label st-label--${tier}`;
  el.style.position = 'absolute';
  el.style.left = '0';
  el.style.top = '0';
  el.style.pointerEvents = coarsePointer ? 'none' : 'auto';
  el.style.display = 'none';

  const labelText = closed ? formatClosedLabel(station.name, lang) : station.name;
  const nameSpan = document.createElement('span');
  nameSpan.className = 'st-label-name';
  nameSpan.textContent = labelText;
  el.appendChild(nameSpan);

  if (!closed && lineColors.length > 0) {
    const dotsSpan = document.createElement('span');
    dotsSpan.className = 'st-label-dots';
    for (const color of lineColors) {
      const dot = document.createElement('i');
      dot.className = 'st-label-dot';
      dot.style.background = color;
      dotsSpan.appendChild(dot);
    }
    el.appendChild(dotsSpan);
  }

  el.addEventListener('click', (e) => {
    e.stopPropagation();
    onSelect(station.id);
  });
  el.addEventListener('pointerenter', (e) => {
    if (e.pointerType !== 'mouse') return;
    onHover?.({ type: 'station', id: station.id, x: e.clientX, y: e.clientY });
  });
  el.addEventListener('pointerleave', (e) => {
    if (e.pointerType !== 'mouse') return;
    onHover?.(null);
  });

  return { el, labelText };
}

export function createMap(
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  dom: HTMLElement,
  stations: Record<string, Station>,
  lines: Record<string, LineInfo>,
  onSelect: (id: string | null) => void,
  pickTrain?: (raycaster: THREE.Raycaster) => string | null,
  onSelectTrain?: (id: string) => void,
  onHover?: (hit: HoverHit) => void,
) {
  const group = new THREE.Group();
  scene.add(group);

  const lineMeshes = new Map<string, THREE.Mesh[]>();
  const terminalIds = new Set<string>();

  // Precompute shared undirected corridor edges so co-located lines offset
  // laterally side-by-side instead of higher-index tubes engulfing lower ones.
  const edgeLines = buildSharedEdgeMap(lines, (id) => Boolean(stations[id]));

  Object.entries(lines).forEach(([lineKey, line], i) => {
    const segments = line.segments ?? [line.stations];
    const meshes: THREE.Mesh[] = [];
    for (const seg of segments) {
      const validStations = seg
        .map((code) => stations[code])
        .filter((s): s is Station => !!s);
      if (validStations.length > 0) {
        const first = validStations[0];
        const last = validStations[validStations.length - 1];
        if (first) terminalIds.add(first.id);
        if (last) terminalIds.add(last.id);
      }
      if (validStations.length < 2) continue;

      const validIds = validStations.map((s) => s.id);
      const rawXZ = validStations.map((s) => project(s.lat, s.lon));
      const offsetXZ = computeSegmentOffsetPoints(lineKey, validIds, rawXZ, edgeLines);
      const bedPts = offsetXZ.map((p) => new THREE.Vector3(p.x, 9 + i * 0.6, p.z));

      const railPts = bedPts.map((p) => new THREE.Vector3(p.x, 14 + i * 0.6, p.z));
      const bedCurve = new THREE.CatmullRomCurve3(bedPts, false, 'catmullrom', 0.05);
      const railCurve = new THREE.CatmullRomCurve3(railPts, false, 'catmullrom', 0.05);

      const bedMesh = new THREE.Mesh(
        new THREE.TubeGeometry(bedCurve, bedPts.length * 12, 11, 8, false),
        new THREE.MeshBasicMaterial({ color: 0x1e293b }),
      );
      const railMesh = new THREE.Mesh(
        new THREE.TubeGeometry(railCurve, railPts.length * 12, 8, 8, false),
        new THREE.MeshBasicMaterial({ color: line.color }),
      );
      group.add(bedMesh, railMesh);
      meshes.push(bedMesh, railMesh);
    }
    lineMeshes.set(lineKey, meshes);
  });

  const markers: THREE.Mesh[] = [];
  const stationCenters: Array<{ id: string; center: THREE.Vector3 }> = [];
  const stationVisuals: StationVisual[] = [];
  const labels: LabelEntry[] = [];
  const labelById = new Map<string, LabelEntry>();
  let currentLang: 'id' | 'en' = 'id';
  const coarseQuery =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(pointer: coarse)')
      : null;
  let isCoarsePointer = Boolean(coarseQuery?.matches);
  coarseQuery?.addEventListener?.('change', (e) => {
    isCoarsePointer = e.matches;
    const pe = isCoarsePointer ? 'none' : 'auto';
    for (const entry of labels) {
      entry.el.style.pointerEvents = pe;
    }
  });

  document.getElementById('station-labels')?.remove();
  const labelLayer = document.createElement('div');
  labelLayer.id = 'station-labels';
  labelLayer.style.position = 'fixed';
  labelLayer.style.inset = '0';
  labelLayer.style.pointerEvents = 'none';
  labelLayer.style.overflow = 'hidden';
  labelLayer.style.zIndex = '4';
  labelLayer.style.display = 'block';
  const hudEl = document.getElementById('hud');
  if (hudEl?.parentNode) {
    hudEl.parentNode.insertBefore(labelLayer, hudEl);
  } else {
    document.body.appendChild(labelLayer);
  }

  // Shared station geometries (1 unit = 1 meter)
  const regBaseGeo = new THREE.CylinderGeometry(42, 46, 10, 8);
  const regRoofGeo = new THREE.CylinderGeometry(36, 50, 12, 8);
  const regCapGeo = new THREE.CylinderGeometry(24, 24, 3, 16);

  const intBaseGeo = new THREE.CylinderGeometry(66, 74, 14, 8);
  const intRoofGeo = new THREE.CylinderGeometry(52, 72, 16, 8);
  const intCupolaGeo = new THREE.CylinderGeometry(28, 36, 10, 8);
  const ringGeo = new THREE.RingGeometry(82, 102, 32);

  const closedGeo = new THREE.CylinderGeometry(28, 32, 10, 8);

  // Shared station materials (active + dimmed)
  const baseMat = toonMaterial({ color: 0x334155 });
  const baseDimMat = toonMaterial({ color: 0x334155, transparent: true, opacity: 0.22, depthWrite: false });
  const canopyMat = toonMaterial({ color: 0xffffff, emissive: 0x445566 });
  const canopyDimMat = toonMaterial({
    color: 0xffffff,
    emissive: 0x222a33,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
  });
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xd4d4d8,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
  });
  const ringDimMat = new THREE.MeshBasicMaterial({
    color: 0xd4d4d8,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.1,
    depthWrite: false,
  });
  const closedMat = toonMaterial({ color: 0x6b7280 });
  const closedDimMat = toonMaterial({ color: 0x6b7280, transparent: true, opacity: 0.22, depthWrite: false });

  const CANOPY_DAY_EMISSIVE = new THREE.Color(0x445566);
  const CANOPY_NIGHT_EMISSIVE = new THREE.Color(0xffe4a0);
  const capMaterials = new Map<string, { active: THREE.MeshToonMaterial; dim: THREE.MeshToonMaterial }>();
  function getCapMaterial(color: string) {
    let pair = capMaterials.get(color);
    if (!pair) {
      pair = {
        active: toonMaterial({ color, emissive: color, emissiveIntensity: 0 }),
        dim: toonMaterial({ color, transparent: true, opacity: 0.22, depthWrite: false }),
      };
      capMaterials.set(color, pair);
    }
    return pair;
  }

  for (const st of Object.values(stations)) {
    const { x, z } = project(st.lat, st.lon);
    stationCenters.push({ id: st.id, center: new THREE.Vector3(x, 22, z) });

    const stationGroup = new THREE.Group();
    stationGroup.position.set(x, 0, z);
    group.add(stationGroup);

    if (st.closed) {
      // closed station: small gray stub, still clickable for the closure note
      const stub = new THREE.Mesh(closedGeo, closedMat);
      stub.position.y = 5;
      stub.userData.stationId = st.id;
      stationGroup.add(stub);
      markers.push(stub);
      stationVisuals.push({
        station: st,
        parts: [{ mesh: stub, activeMat: closedMat, dimMat: closedDimMat }],
      });

      const { el, labelText } = createLabelElement(
        st,
        'closed',
        [],
        true,
        currentLang,
        isCoarsePointer,
        onSelect,
        onHover,
      );
      labelLayer.appendChild(el);
      const entry: LabelEntry = {
        station: st,
        el,
        anchor: new THREE.Vector3(x, 45, z),
        tier: 'closed',
        interchange: false,
        isTerminal: false,
        w: estimateLabelWidth(labelText, 0),
        h: 24,
        measured: false,
        visible: false,
        lastX: NaN,
        lastY: NaN,
      };
      labels.push(entry);
      labelById.set(st.id, entry);
      continue;
    }

    const interchange = st.lines.length > 1;
    const parts: StationPart[] = [];

    if (interchange) {
      const base = new THREE.Mesh(intBaseGeo, baseMat);
      base.position.y = 7;
      base.userData.stationId = st.id;

      const canopy = new THREE.Mesh(intRoofGeo, canopyMat);
      canopy.position.y = 24;
      canopy.userData.stationId = st.id;

      const cupola = new THREE.Mesh(intCupolaGeo, canopyMat);
      cupola.position.y = 37;
      cupola.userData.stationId = st.id;

      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 44;

      stationGroup.add(base, canopy, cupola, ring);
      markers.push(base, canopy, cupola);
      parts.push(
        { mesh: base, activeMat: baseMat, dimMat: baseDimMat },
        { mesh: canopy, activeMat: canopyMat, dimMat: canopyDimMat },
        { mesh: cupola, activeMat: canopyMat, dimMat: canopyDimMat },
        { mesh: ring, activeMat: ringMat, dimMat: ringDimMat },
      );
    } else {
      const base = new THREE.Mesh(regBaseGeo, baseMat);
      base.position.y = 5;
      base.userData.stationId = st.id;

      const canopy = new THREE.Mesh(regRoofGeo, canopyMat);
      canopy.position.y = 20;
      canopy.userData.stationId = st.id;

      const primaryColor =
        st.lines.map((k) => lines[k]?.color).find((c): c is string => !!c) ?? '#94a3b8';
      const capPair = getCapMaterial(primaryColor);
      const cap = new THREE.Mesh(regCapGeo, capPair.active);
      cap.position.y = 27;
      cap.userData.stationId = st.id;

      stationGroup.add(base, canopy, cap);
      markers.push(base, canopy, cap);
      parts.push(
        { mesh: base, activeMat: baseMat, dimMat: baseDimMat },
        { mesh: canopy, activeMat: canopyMat, dimMat: canopyDimMat },
        { mesh: cap, activeMat: capPair.active, dimMat: capPair.dim },
      );
    }

    stationVisuals.push({ station: st, parts });

    const lineColors = st.lines
      .map((k) => lines[k]?.color)
      .filter((c): c is string => !!c);
    const isTerminal = terminalIds.has(st.id);
    const tier: LabelTier = interchange || isTerminal ? 'major' : 'regular';
    const { el, labelText } = createLabelElement(
      st,
      tier,
      lineColors,
      false,
      currentLang,
      isCoarsePointer,
      onSelect,
      onHover,
    );
    labelLayer.appendChild(el);
    const entry: LabelEntry = {
      station: st,
      el,
      anchor: new THREE.Vector3(x, interchange ? 68 : 52, z),
      tier,
      interchange,
      isTerminal,
      w: estimateLabelWidth(labelText, lineColors.length),
      h: 24,
      measured: false,
      visible: false,
      lastX: NaN,
      lastY: NaN,
    };
    labels.push(entry);
    labelById.set(st.id, entry);
  }

  // Animated glowing selection ring
  const selectionGroup = new THREE.Group();
  selectionGroup.visible = false;
  const selectionInnerMat = new THREE.MeshBasicMaterial({
    color: 0xededed,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
  });
  const selectionOuterMat = new THREE.MeshBasicMaterial({
    color: 0xe5484d,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
  });
  const selectionInner = new THREE.Mesh(new THREE.RingGeometry(94, 104, 36), selectionInnerMat);
  selectionInner.rotation.x = -Math.PI / 2;
  const selectionOuter = new THREE.Mesh(new THREE.RingGeometry(108, 138, 36), selectionOuterMat);
  selectionOuter.rotation.x = -Math.PI / 2;
  selectionGroup.add(selectionInner, selectionOuter);
  group.add(selectionGroup);

  // Subtle pulsing amber alert rings
  const alertGroup = new THREE.Group();
  group.add(alertGroup);
  const alertRingGeo = new THREE.RingGeometry(118, 144, 36);
  const alertRingMat = new THREE.MeshBasicMaterial({
    color: 0xf59e0b,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.75,
    depthWrite: false,
  });
  const alertMeshes: THREE.Mesh[] = [];
  const alertMeshById = new Map<string, THREE.Mesh>();
  let selectedStationId: string | null = null;

  // Elevated glowing route highlight
  const routeGroup = new THREE.Group();
  group.add(routeGroup);

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let cachedViewRect: DOMRect | null = null;
  function getViewRect(): DOMRect {
    if (!cachedViewRect) cachedViewRect = dom.getBoundingClientRect();
    return cachedViewRect;
  }

  function castAt(e: MouseEvent | PointerEvent) {
    const rect = getViewRect();
    pointer.set(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1,
    );
    raycaster.setFromCamera(pointer, camera);
    return raycaster;
  }

  function pickStation(rc: THREE.Raycaster, isTouch = false): string | null {
    const hit = rc.intersectObjects(markers, false)[0];
    if (hit) {
      return (hit.object.userData.stationId as string) ?? null;
    }
    let bestId: string | null = null;
    let bestAngular = Infinity;
    for (const sc of stationCenters) {
      // Reject stations behind the camera ray origin
      const dot =
        (sc.center.x - rc.ray.origin.x) * rc.ray.direction.x +
        (sc.center.y - rc.ray.origin.y) * rc.ray.direction.y +
        (sc.center.z - rc.ray.origin.z) * rc.ray.direction.z;
      if (dot <= 0) continue;
      const distToCam = rc.ray.origin.distanceTo(sc.center);
      const maxRadius = isTouch
        ? Math.max(120, Math.min(900, distToCam * 0.03))
        : Math.max(85, Math.min(700, distToCam * 0.022));
      const rayDist = rc.ray.distanceToPoint(sc.center);
      if (rayDist <= maxRadius) {
        const angular = rayDist / Math.max(distToCam, 1);
        if (angular < bestAngular) {
          bestAngular = angular;
          bestId = sc.id;
        }
      }
    }
    return bestId;
  }

  // select on click, not pointerdown, and only if the pointer barely moved:
  // a rotate-drag must not close the panel / trigger the zoom-out flight
  let downX = 0;
  let downY = 0;
  let downPointerType = 'mouse';
  dom.addEventListener('pointerdown', (e) => {
    downX = e.clientX;
    downY = e.clientY;
    downPointerType = e.pointerType;
  });
  dom.addEventListener('click', (e) => {
    const isTouch = downPointerType === 'touch' || isCoarsePointer;
    const threshold = downPointerType === 'touch' ? 14 : 6;
    if (Math.hypot(e.clientX - downX, e.clientY - downY) >= threshold) return;
    const rc = castAt(e);
    const train = pickTrain?.(rc);
    if (train && onSelectTrain) {
      onSelectTrain(train);
      return;
    }
    onSelect(pickStation(rc, isTouch));
  });
  let hoverRaf = 0;
  let pendingHoverEvent: PointerEvent | null = null;
  dom.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    pendingHoverEvent = e;
    if (hoverRaf) return;
    hoverRaf = requestAnimationFrame(() => {
      hoverRaf = 0;
      const ev = pendingHoverEvent;
      pendingHoverEvent = null;
      if (!ev) return;
      const rc = castAt(ev);
      const train = pickTrain?.(rc) ?? null;
      if (train) {
        dom.style.cursor = 'pointer';
        onHover?.({ type: 'train', id: train, x: ev.clientX, y: ev.clientY });
        return;
      }
      const stationId = pickStation(rc);
      dom.style.cursor = stationId ? 'pointer' : '';
      onHover?.(stationId ? { type: 'station', id: stationId, x: ev.clientX, y: ev.clientY } : null);
    });
  });
  dom.addEventListener('pointerleave', () => {
    pendingHoverEvent = null;
    if (hoverRaf) {
      cancelAnimationFrame(hoverRaf);
      hoverRaf = 0;
    }
    dom.style.cursor = '';
    onHover?.(null);
  });

  function clearRouteGroup() {
    while (routeGroup.children.length > 0) {
      const child = routeGroup.children[0];
      if (!child) break;
      routeGroup.remove(child);
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        if (Array.isArray(child.material)) {
          child.material.forEach((m) => m.dispose());
        } else {
          child.material.dispose();
        }
      }
    }
  }

  let labelsVisible = true;
  let labelLayerDisplayed = true;
  let activeLine: string | null = null;
  const tmpVec = new THREE.Vector3();
  const candidates: CandidateLabel[] = [];
  const placedRects: PlacedRect[] = [];
  const unmeasured: LabelEntry[] = [];
  const cachedExclusions: PlacedRect[] = [];
  let lastExclusionAt = -Infinity;
  let lastExclusionW = -1;
  let lastExclusionH = -1;
  let lastExclusionPanelOpen = false;
  let cachedHudEl: HTMLElement | null = hudEl;
  let cachedPlaybackEl: HTMLElement | null = null;
  let cachedPanelEl: HTMLElement | null = null;

  if (typeof window !== 'undefined') {
    window.addEventListener('resize', () => {
      cachedViewRect = null;
      lastExclusionAt = -Infinity;
    });
  }

  function refreshExclusions(nowMs: number, viewRect: DOMRect) {
    if (!cachedHudEl || !cachedHudEl.isConnected) cachedHudEl = document.getElementById('hud');
    if (!cachedPlaybackEl || !cachedPlaybackEl.isConnected) {
      cachedPlaybackEl = document.getElementById('playback');
    }
    if (!cachedPanelEl || !cachedPanelEl.isConnected) cachedPanelEl = document.getElementById('panel');

    const panelOpen = Boolean(cachedPanelEl?.classList.contains('open'));
    if (
      nowMs - lastExclusionAt < 250 &&
      viewRect.width === lastExclusionW &&
      viewRect.height === lastExclusionH &&
      panelOpen === lastExclusionPanelOpen
    ) {
      return;
    }

    lastExclusionAt = nowMs;
    lastExclusionW = viewRect.width;
    lastExclusionH = viewRect.height;
    lastExclusionPanelOpen = panelOpen;
    cachedExclusions.length = 0;

    if (document.body.classList.contains('zen-mode')) return;

    const targets: Array<HTMLElement | null> = [
      cachedHudEl,
      cachedPlaybackEl,
      panelOpen ? cachedPanelEl : null,
    ];
    for (const el of targets) {
      if (!el) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      cachedExclusions.push({
        left: r.left - viewRect.left,
        right: r.right - viewRect.left,
        top: r.top - viewRect.top,
        bottom: r.bottom - viewRect.top,
      });
    }
  }

  function hideLabel(entry: LabelEntry) {
    if (entry.visible) {
      entry.el.style.display = 'none';
      entry.visible = false;
    }
  }

  return {
    updateLabels(cameraDistance: number, timeMs?: number) {
      const nowMs = timeMs ?? performance.now();
      const t = nowMs * 0.001;
      if (selectionGroup.visible) {
        const pulse = 0.5 + 0.5 * Math.sin(t * 2.6);
        selectionGroup.scale.setScalar(1 + pulse * 0.08);
        selectionInnerMat.opacity = 0.78 + pulse * 0.16;
        selectionOuterMat.opacity = 0.2 + pulse * 0.16;
      }
      if (alertMeshes.length > 0) {
        const opacityPulse = 0.5 + 0.5 * Math.sin(t * 3.2);
        alertRingMat.opacity = 0.42 + opacityPulse * 0.43;
        for (let idx = 0; idx < alertMeshes.length; idx++) {
          const s = 1 + (0.5 + 0.5 * Math.sin(t * 3.2 + idx * 0.7)) * 0.26;
          alertMeshes[idx]!.scale.setScalar(s);
        }
      }

      if (!labelsVisible) {
        if (labelLayerDisplayed) {
          labelLayer.style.display = 'none';
          labelLayerDisplayed = false;
        }
        return;
      }
      if (!labelLayerDisplayed) {
        labelLayer.style.display = 'block';
        labelLayerDisplayed = true;
      }

      const rect = getViewRect();
      const viewW = rect.width;
      const viewH = rect.height;
      if (viewW <= 0 || viewH <= 0) return;

      const isNarrow = viewW <= 640;
      refreshExclusions(nowMs, rect);

      candidates.length = 0;
      placedRects.length = 0;
      for (const ex of cachedExclusions) placedRects.push(ex);
      unmeasured.length = 0;

      for (const entry of labels) {
        tmpVec.copy(entry.anchor).project(camera);
        if (tmpVec.z < -1 || tmpVec.z > 1) {
          hideLabel(entry);
          continue;
        }

        const sx = (tmpVec.x * 0.5 + 0.5) * viewW;
        const sy = (-tmpVec.y * 0.5 + 0.5) * viewH;
        if (sx < -80 || sx > viewW + 80 || sy < -40 || sy > viewH + 40) {
          hideLabel(entry);
          continue;
        }

        const isSelected = entry.station.id === selectedStationId;
        const onActiveLine = activeLine !== null && entry.station.lines.includes(activeLine);
        let eligible = isSelected;
        if (!eligible) {
          if (entry.tier === 'major') {
            eligible = cameraDistance < 75000;
          } else if (entry.tier === 'regular') {
            const regularLimit = isNarrow
              ? onActiveLine
                ? 22000
                : 14500
              : onActiveLine
                ? 40000
                : 24000;
            eligible = cameraDistance < regularLimit;
          } else {
            eligible = cameraDistance < 7000;
          }
        }
        if (!eligible) {
          hideLabel(entry);
          continue;
        }

        const priority =
          (isSelected ? 1000 : 0) +
          (onActiveLine ? 200 : 0) +
          (entry.interchange ? 120 : 0) +
          (entry.isTerminal ? 80 : 0) -
          tmpVec.z * 10;
        candidates.push({ entry, sx, sy, priority });
      }

      candidates.sort((a, b) => b.priority - a.priority);

      const padX = isNarrow ? 12 : 8;
      const padY = isNarrow ? 8 : 6;
      const maxVisible = isNarrow ? 14 : Infinity;
      let visibleCount = 0;
      for (const { entry, sx, sy } of candidates) {
        if (visibleCount >= maxVisible) {
          hideLabel(entry);
          continue;
        }
        const w = entry.w;
        const h = entry.h;
        const boxLeft = sx - w * 0.5;
        const boxRight = sx + w * 0.5;
        const boxTop = sy - 8 - h;
        const boxBottom = sy - 8;
        if (boxLeft < 20 || boxRight > viewW - 20 || boxTop < 20 || boxBottom > viewH - 20) {
          hideLabel(entry);
          continue;
        }

        const left = boxLeft - padX;
        const right = boxRight + padX;
        const top = boxTop - padY;
        const bottom = boxBottom + padY;

        let overlaps = false;
        for (const placed of placedRects) {
          if (left < placed.right && right > placed.left && top < placed.bottom && bottom > placed.top) {
            overlaps = true;
            break;
          }
        }
        if (overlaps) {
          hideLabel(entry);
          continue;
        }

        placedRects.push({ left, right, top, bottom });
        visibleCount++;
        const rx = Math.round(sx);
        const ry = Math.round(sy - 8);
        if (!entry.visible) {
          entry.el.style.display = 'inline-flex';
          entry.visible = true;
        }
        if (entry.lastX !== rx || entry.lastY !== ry) {
          entry.el.style.transform = `translate3d(${rx}px, ${ry}px, 0) translate(-50%, -100%)`;
          entry.lastX = rx;
          entry.lastY = ry;
        }
        if (!entry.measured) {
          unmeasured.push(entry);
        }
      }

      for (const entry of unmeasured) {
        const ow = entry.el.offsetWidth;
        const oh = entry.el.offsetHeight;
        if (ow > 0) entry.w = ow;
        if (oh > 0) entry.h = oh;
        entry.measured = true;
      }
    },

    setLang(lang: 'id' | 'en') {
      if (currentLang === lang) return;
      currentLang = lang;
      for (const entry of labels) {
        if (!entry.station.closed) continue;
        const text = formatClosedLabel(entry.station.name, lang);
        const nameSpan = entry.el.querySelector('.st-label-name');
        if (nameSpan) nameSpan.textContent = text;
        entry.w = estimateLabelWidth(text, 0);
        entry.measured = false;
      }
    },

    setActiveLine(lineKey: string | null) {
      activeLine = lineKey;
      for (const [key, meshes] of lineMeshes.entries()) {
        const active = lineKey === null || key === lineKey;
        for (const mesh of meshes) {
          const mat = mesh.material as THREE.MeshBasicMaterial;
          mat.opacity = active ? 1 : 0.16;
          mat.transparent = !active;
          mat.depthWrite = active;
          mat.needsUpdate = true;
        }
      }
      for (const sv of stationVisuals) {
        const active = lineKey === null || sv.station.lines.includes(lineKey);
        for (const part of sv.parts) {
          part.mesh.material = active ? part.activeMat : part.dimMat;
        }
      }
      for (const entry of labels) {
        const active = lineKey === null || entry.station.lines.includes(lineKey);
        entry.el.classList.toggle('is-dimmed', !active);
      }
    },

    setSelectedStation(id: string | null) {
      const prevSelected = selectedStationId;
      const st = id ? stations[id] : undefined;
      selectedStationId = st ? id : null;
      if (prevSelected && prevSelected !== selectedStationId) {
        labelById.get(prevSelected)?.el.classList.remove('is-selected');
      }
      if (selectedStationId) {
        labelById.get(selectedStationId)?.el.classList.add('is-selected');
      }
      for (const [stationId, mesh] of alertMeshById) {
        mesh.visible = stationId !== selectedStationId;
      }
      if (!st) {
        selectionGroup.visible = false;
        return;
      }
      const { x, z } = project(st.lat, st.lon);
      selectionGroup.position.set(x, 52, z);
      selectionGroup.visible = true;
    },

    setLabelsVisible(visible: boolean) {
      labelsVisible = visible;
      if (!visible && labelLayerDisplayed) {
        labelLayer.style.display = 'none';
        labelLayerDisplayed = false;
      } else if (visible && !labelLayerDisplayed) {
        labelLayer.style.display = 'block';
        labelLayerDisplayed = true;
      }
    },

    setAlertsVisible(visible: boolean) {
      alertGroup.visible = visible;
    },

    setAlertStations(ids: Set<string>) {
      while (alertGroup.children.length > 0) {
        const child = alertGroup.children[0];
        if (child) alertGroup.remove(child);
      }
      alertMeshes.length = 0;
      alertMeshById.clear();

      for (const id of ids) {
        const st = stations[id];
        if (!st) continue;
        const { x, z } = project(st.lat, st.lon);
        const mesh = new THREE.Mesh(alertRingGeo, alertRingMat);
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(x, 46, z);
        mesh.visible = id !== selectedStationId;
        alertGroup.add(mesh);
        alertMeshes.push(mesh);
        alertMeshById.set(id, mesh);
      }
    },

    setNightFactor(night: number) {
      const n = Math.max(0, Math.min(1, night));
      canopyMat.emissive.copy(CANOPY_DAY_EMISSIVE).lerp(CANOPY_NIGHT_EMISSIVE, n);
      canopyMat.emissiveIntensity = 0.35 + n * 0.65;
      for (const pair of capMaterials.values()) {
        pair.active.emissiveIntensity = n * 0.45;
      }
    },

    setRouteHighlight(stationIds: string[] | null) {
      clearRouteGroup();
      if (!stationIds || stationIds.length < 2) return;
      const pts = stationIds
        .map((code) => stations[code])
        .filter((s): s is Station => !!s)
        .map((s) => {
          const { x, z } = project(s.lat, s.lon);
          return new THREE.Vector3(x, 6, z);
        });
      if (pts.length < 2) return;

      // Ground-bed halo below the rail tubes so the highlight frames the route
      // without clipping through trains or station canopies.
      const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.05);
      const coreMesh = new THREE.Mesh(
        new THREE.TubeGeometry(curve, pts.length * 14, 18, 10, false),
        new THREE.MeshBasicMaterial({
          color: 0xfff3b0,
          transparent: true,
          opacity: 0.85,
          depthWrite: false,
        }),
      );
      const glowMesh = new THREE.Mesh(
        new THREE.TubeGeometry(curve, pts.length * 14, 34, 10, false),
        new THREE.MeshBasicMaterial({
          color: 0xffd76e,
          transparent: true,
          opacity: 0.32,
          depthWrite: false,
        }),
      );
      coreMesh.renderOrder = 11;
      glowMesh.renderOrder = 10;
      routeGroup.add(glowMesh, coreMesh);
    },

    getLineBounds(lineKey: string): { center: THREE.Vector3; radius: number } | null {
      const line = lines[lineKey];
      if (!line) return null;

      const ids = new Set<string>();
      for (const seg of line.segments ?? [line.stations]) {
        for (const code of seg) ids.add(code);
      }
      if (ids.size === 0) {
        for (const st of Object.values(stations)) {
          if (st.lines.includes(lineKey)) ids.add(st.id);
        }
      }

      const pts: THREE.Vector3[] = [];
      for (const id of ids) {
        const st = stations[id];
        if (!st) continue;
        const { x, z } = project(st.lat, st.lon);
        pts.push(new THREE.Vector3(x, 14, z));
      }
      if (pts.length === 0) return null;

      const box = new THREE.Box3().setFromPoints(pts);
      const center = box.getCenter(new THREE.Vector3());
      let radius = 0;
      for (const pt of pts) {
        const d = pt.distanceTo(center);
        if (d > radius) radius = d;
      }
      return { center, radius: Math.max(radius, 1500) };
    },
  };
}
