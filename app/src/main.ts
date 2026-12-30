import './style.css';
import * as THREE from 'three';
import { project } from './geo';
import { createScene } from './scene';
import { createMap, type HoverHit, type LineInfo, type Station } from './map';
import { createSky, type Weather } from './sky';
import { loadBuildings, setBuildingsNightFactor } from './buildings';
import { createTrains, type TrainRun } from './trains';
import { createPanel, type PanelNews, type PanelStation } from './panel';
import { findRoute } from './routing';
import { createControlsUI, type SearchTrain } from './controls-ui';
import { createLandmarks3D } from './landmarks';
import { createRoads } from './roads';
import { createSound } from './sound';
import { iconSvg, type IconName } from './icons';
import { fetchCachedJson } from './cache';
import {
  CAMERA_PRESETS,
  findNearestStation,
  getCrowdStatus,
  getLang,
  loadCommutePrefs,
  loadLayerSettings,
  loadTrainSize,
  saveLayerSettings,
  saveTrainSize,
  setLang,
  tr,
  type Lang,
  type LayerSettings,
} from './commuter-extras';

interface TrainPos {
  id: string;
  x: number;
  z: number;
}

interface AppHandle {
  ready: boolean;
  lines: string[];
  stationCount: number;
  trainPositions: () => TrainPos[];
  selectStation: (id: string | null) => void;
  selectTrain: (id: string) => void;
  simTime: () => number;
}

declare global {
  interface Window {
    __APP__?: AppHandle;
  }
}

type AppStation = Station & PanelStation;

interface StationsFile {
  meta: unknown;
  stations: Record<string, AppStation>;
}

interface SchedulesFile {
  meta: unknown;
  trains: Record<string, TrainRun>;
}

interface OpenMeteoResponse {
  current?: Weather;
}

type ActiveView = 'none' | 'station' | 'train' | 'news' | 'route' | 'explore';

const OPEN_METEO_URL =
  'https://api.open-meteo.com/v1/forecast?latitude=-6.2&longitude=106.82&current=temperature_2m,cloud_cover,precipitation,weather_code&timezone=Asia%2FJakarta';

function esc(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showError(msg: string): void {
  const banner = document.createElement('div');
  banner.id = 'error-banner';
  banner.textContent = msg;
  document.body.appendChild(banner);
}

const HEX_COLOR_RE = /^#[0-9a-f]{3,8}$/i;
function safeColor(color?: string, fallback = '#94a3b8'): string {
  return color && HEX_COLOR_RE.test(color.trim()) ? color.trim() : fallback;
}

function setBootProgress(percent: number, stage: string, sub?: string): void {
  const bar = document.getElementById('loading-bar-fill');
  const textEl = document.getElementById('loading-text') ?? document.getElementById('loading-stage');
  const subEl = document.getElementById('loading-sub');
  if (bar) bar.style.transform = `scaleX(${Math.min(100, Math.max(0, percent)) / 100})`;
  if (textEl) textEl.textContent = stage;
  if (subEl && sub) subEl.textContent = sub;
}

async function loadJson<T>(path: string, errors: string[]): Promise<T | null> {
  try {
    return await fetchCachedJson<T>(path);
  } catch {
    errors.push(path);
    return null;
  }
}

function formatWibClock(simMinutes: number): string {
  const m = ((Math.floor(simMinutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

function formatWeather(w: Weather, lang: Lang): { text: string; icon: IconName } {
  const code = w.weather_code ?? 0;
  const precip = w.precipitation ?? 0;
  const cloud = w.cloud_cover ?? 30;

  let icon: IconName = 'sunny';
  let descId = 'Cerah';
  let descEn = 'Clear';

  if (code >= 95) {
    icon = 'storm';
    descId = 'Badai Petir';
    descEn = 'Thunderstorm';
  } else if (precip > 0.2 || code >= 61) {
    icon = 'rain';
    descId = 'Hujan';
    descEn = 'Rain';
  } else if (code >= 51) {
    icon = 'drizzle';
    descId = 'Gerimis';
    descEn = 'Drizzle';
  } else if (cloud > 70) {
    icon = 'cloud';
    descId = 'Berawan';
    descEn = 'Cloudy';
  } else if (cloud > 30) {
    icon = 'partlyCloudy';
    descId = 'Cerah Berawan';
    descEn = 'Partly Cloudy';
  }

  const desc = tr(lang, descId, descEn);
  const temp = typeof w.temperature_2m === 'number' && Number.isFinite(w.temperature_2m)
    ? `, ${Math.round(w.temperature_2m)}°C`
    : '';
  return { text: `Jakarta: ${desc}${temp}`, icon };
}

function copyTextFallback(text: string): boolean {
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

const wibNow = (): number => (Date.now() / 60000 + 7 * 60) % 1440;

async function main(): Promise<void> {
  const bootLang = getLang();
  setBootProgress(
    20,
    tr(bootLang, 'Memuat data jaringan KRL…', 'Loading KRL network data…'),
    tr(bootLang, 'Stasiun, jadwal, dan jalur', 'Stations, schedules, and lines'),
  );
  const errors: string[] = [];
  const [stationsFile, schedulesFile, newsFile, linesFile, weatherFile] = await Promise.all([
    loadJson<StationsFile>('/data/stations.json', errors),
    loadJson<SchedulesFile>('/data/schedules.json', errors),
    loadJson<{ meta: unknown; news: PanelNews[] }>('/data/news.json', errors),
    loadJson<Record<string, LineInfo>>('/data/lines.json', errors),
    loadJson<Weather>('/data/weather.json', errors),
  ]);

  if (errors.length) {
    showError(`${tr(bootLang, 'Data tidak tersedia', 'Data unavailable')}: ${errors.join(', ')}`);
  }
  if (!stationsFile || !linesFile) {
    setBootProgress(
      100,
      tr(bootLang, 'Gagal memuat data', 'Failed to load data'),
      tr(bootLang, 'Silakan periksa koneksi', 'Please check your connection'),
    );
    const loadingEl = document.getElementById('loading');
    if (loadingEl) {
      loadingEl.classList.add('hidden');
      loadingEl.setAttribute('aria-hidden', 'true');
    }
    return;
  }

  setBootProgress(
    50,
    tr(bootLang, 'Mempersiapkan jalur & stasiun 3D…', 'Preparing 3D tracks & stations…'),
    tr(bootLang, 'Menyusun graf 7 koridor KRL Jabodetabek', 'Building 7-corridor Jabodetabek KRL graph'),
  );

  const stations = stationsFile.stations;
  const lines = linesFile;
  const news = newsFile?.news ?? [];
  const trainTable = schedulesFile?.trains ?? {};
  let currentWeather: Weather = weatherFile ?? {};

  // URL deep-link params: ?t=HH:MM, ?speed=N, ?station=CODE, ?train=ID
  const params = new URLSearchParams(location.search);
  const speedParam = Number(params.get('speed') ?? 1);
  let speed = Number.isFinite(speedParam) && speedParam > 0 ? Math.min(120, Math.max(0.25, speedParam)) : 1;
  const tMatch = params.get('t')?.match(/^(\d{1,2}):(\d{2})$/);
  const parsedHh = tMatch ? Number(tMatch[1]) : NaN;
  const parsedMm = tMatch ? Number(tMatch[2]) : NaN;
  const hasValidTimeParam =
    tMatch !== null && tMatch !== undefined && parsedHh >= 0 && parsedHh < 24 && parsedMm >= 0 && parsedMm < 60;
  let simMinutes = hasValidTimeParam ? parsedHh * 60 + parsedMm : wibNow();
  let isLiveClock = !hasValidTimeParam && speed === 1;
  const initialStationParam = params.get('station')?.trim() ?? null;
  const initialTrainParam = params.get('train')?.trim() ?? null;
  const initialFromParam = params.get('from')?.trim() ?? null;
  const initialToParam = params.get('to')?.trim() ?? null;
  const initialLineParam = params.get('line')?.trim() ?? null;

  // Application state
  let lang: Lang = bootLang;
  let paused = false;
  let activeLine: string | null = null;
  let selectedStation: string | null = null;
  let selectedTrain: string | null = null;
  let followTrain = false;
  let rideTrain = false;
  let zenMode = false;
  let activeView: ActiveView = 'none';
  let routeFrom: string | null = null;
  let routeTo: string | null = null;
  let prevFollowPos: { x: number; z: number } | null = null;
  let lastRidePos: { x: number; z: number } | null = null;
  let wasDwelling: boolean | null = null;
  let prevPrefs = loadCommutePrefs();
  let lastRenderedMinute = Math.floor(simMinutes);

  // 3D scene, sky, landmarks, roads, city buildings, trains, audio
  const { renderer, scene, camera, controls, update: updateScene, setNightFactor: setSceneNightFactor } = createScene();
  const sky = createSky(scene, currentWeather);
  const landmarks3d = createLandmarks3D(scene);
  const roads = createRoads(scene);
  const buildingsLayer = new THREE.Group();
  buildingsLayer.name = 'osm-buildings-layer';
  scene.add(buildingsLayer);
  loadBuildings(buildingsLayer).catch(() => {});
  const trains = createTrains(scene, { stations, trains: trainTable, lines }, project);
  const sound = createSound();
  let layerSettings: LayerSettings = loadLayerSettings();
  const initialTrainSize = loadTrainSize();
  setBootProgress(
    80,
    tr(bootLang, 'Membangun armada kereta & jalur…', 'Building train fleet & tracks…'),
    tr(bootLang, 'Mempersiapkan visualisasi waktu nyata', 'Preparing live visualization'),
  );

  const reducedMotionQuery =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;
  const prefersReducedMotion = (): boolean => Boolean(reducedMotionQuery?.matches);

  let fly: {
    t0: number;
    dur: number;
    fromPos: THREE.Vector3;
    toPos: THREE.Vector3;
    fromTgt: THREE.Vector3;
    toTgt: THREE.Vector3;
    trackTrainId?: string;
    trackOffset?: THREE.Vector3;
  } | null = null;
  let clearPanInputs: () => void = () => {};

  // Keep OrbitControls enabled during fly so user drag/wheel takes over immediately.
  controls.addEventListener('start', () => {
    fly = null;
  });

  function flyTo(toPos: THREE.Vector3, toTgt: THREE.Vector3, dur = 900): void {
    if (prefersReducedMotion()) {
      fly = null;
      camera.position.copy(toPos);
      controls.target.copy(toTgt);
      controls.update();
      return;
    }
    fly = {
      t0: performance.now(),
      dur,
      fromPos: camera.position.clone(),
      toPos: toPos.clone(),
      fromTgt: controls.target.clone(),
      toTgt: toTgt.clone(),
    };
  }

  function zoomToStation(id: string): void {
    const st = stations[id];
    if (!st) return;
    const { x, z } = project(st.lat, st.lon);
    const tgt = new THREE.Vector3(x, 22, z);
    flyTo(tgt.clone().add(new THREE.Vector3(340, 290, 460)), tgt);
  }

  function frameStationIds(stationIds: string[]): void {
    const pts: THREE.Vector3[] = [];
    for (const id of stationIds) {
      const st = stations[id];
      if (!st) continue;
      const { x, z } = project(st.lat, st.lon);
      pts.push(new THREE.Vector3(x, 22, z));
    }
    if (pts.length === 0) return;
    if (pts.length === 1) {
      const firstId = stationIds[0];
      if (firstId) zoomToStation(firstId);
      return;
    }
    const box = new THREE.Box3().setFromPoints(pts);
    const center = box.getCenter(new THREE.Vector3());
    let radius = 0;
    for (const pt of pts) {
      const d = pt.distanceTo(center);
      if (d > radius) radius = d;
    }
    const dist = Math.max(radius * 1.45, 1600);
    const offset = new THREE.Vector3(dist * 0.45, dist * 0.72, dist * 0.78);
    flyTo(center.clone().add(offset), center, 950);
  }

  function formatTrainRoute(info: TrainRun): string {
    const originName = info.origin ? (stations[info.origin]?.name ?? info.origin) : '';
    const destName = info.dest ? (stations[info.dest]?.name ?? info.dest) : '';
    return originName && destName ? `${originName} → ${destName}` : info.route;
  }

  function playHornUnmuted(): void {
    if (sound.isMuted()) {
      sound.setMuted(false);
      ui.setSoundMuted(false);
    }
    sound.playHorn();
  }

  function stopFollowAndRide(syncTrainPanel = false): void {
    const wasRiding = rideTrain;
    followTrain = false;
    rideTrain = false;
    prevFollowPos = null;
    lastRidePos = null;
    wasDwelling = null;
    if (wasRiding) {
      // Ensure polar angle is within OrbitControls.maxPolarAngle before re-enabling controls
      const horiz = Math.hypot(
        camera.position.x - controls.target.x,
        camera.position.z - controls.target.z,
      );
      const minDy = horiz / Math.tan(controls.maxPolarAngle - 0.05);
      if (camera.position.y - controls.target.y < minDy) {
        camera.position.y = controls.target.y + minDy;
      }
      controls.enabled = true;
      controls.update();
      ui.setRideBanner(null, lang);
    }
    if (syncTrainPanel && selectedTrain && panel.isOpen() && activeView === 'train') {
      panel.syncTrainMode(followTrain, rideTrain);
    }
  }

  function startRideMode(trainId: string): void {
    const info = trains.info(trainId);
    if (!info) return;
    const pose = trains.getPose(trainId);
    if (!pose) {
      panel.syncTrainMode(followTrain, rideTrain);
      ui.showToast(
        tr(lang, `KA ${trainId} tidak beroperasi pada jam ini`, `Train ${trainId} is not currently running`),
      );
      return;
    }
    fly = null;
    followTrain = false;
    prevFollowPos = null;
    clearPanInputs();
    rideTrain = true;
    lastRidePos = { x: pose.x, z: pose.z };
    wasDwelling = pose.dwelling;
    controls.enabled = false;
    ui.setActivePreset(null);
    ui.setRideBanner({ trainId, route: formatTrainRoute(info) }, lang);
    panel.syncTrainMode(followTrain, rideTrain);
  }

  function exitRideMode(): void {
    if (!rideTrain) return;
    stopFollowAndRide(true);
  }

  function clearActiveLine(): void {
    if (!activeLine) return;
    activeLine = null;
    map.setActiveLine(null);
    trains.setVisibleLine(null);
    ui.setActiveLine(null);
    ui.updateCrowd(getCrowdStatus(simMinutes, undefined), lang);
  }

  function selectStation(id: string | null): void {
    if (!id) {
      panel.close();
      return;
    }
    const st = stations[id];
    if (!st) return;
    if (activeLine && !(st.lines ?? []).includes(activeLine)) {
      clearActiveLine();
    }
    stopFollowAndRide();
    selectedStation = id;
    selectedTrain = null;
    activeView = 'station';
    trains.setSelected(null);
    map.setSelectedStation(id);
    ui.setActivePreset(null);
    ui.collapseHud();
    ui.closePopovers();
    sound.playClick();
    panel.showStation(id, simMinutes);
    zoomToStation(id);
  }

  function selectTrain(id: string, startRide = false): void {
    const info = trains.info(id);
    if (!info) return;
    if (activeLine && info.line !== activeLine) {
      clearActiveLine();
    }
    stopFollowAndRide();
    selectedTrain = id;
    selectedStation = null;
    activeView = 'train';
    map.setSelectedStation(null);
    trains.setSelected(id);
    ui.setActivePreset(null);
    ui.collapseHud();
    ui.closePopovers();
    sound.playClick();

    if (startRide) {
      startRideMode(id);
      panel.showTrain(info, simMinutes, false, rideTrain);
      return;
    }

    panel.showTrain(info, simMinutes, false, false);
    const p = trains.getPosition(id);
    if (p) {
      const offset = new THREE.Vector3(220, 180, 320);
      const tgt = new THREE.Vector3(p.x, 26, p.z);
      flyTo(tgt.clone().add(offset), tgt);
      if (fly) {
        fly.trackTrainId = id;
        fly.trackOffset = offset;
      }
    } else {
      const originId = info.origin ?? info.stops[0]?.st;
      if (originId && stations[originId]) zoomToStation(originId);
    }
  }

  function planAndHighlightRoute(fromId: string, toId: string): void {
    stopFollowAndRide();
    selectedStation = null;
    selectedTrain = null;
    map.setSelectedStation(null);
    trains.setSelected(null);
    routeFrom = fromId;
    routeTo = toId;
    activeView = 'route';
    ui.collapseHud();
    ui.closePopovers();
    const plan = panel.showRoutePlanner(fromId, toId, simMinutes);
    if (plan && activeLine && plan.legs.some((leg) => leg.line !== activeLine)) {
      clearActiveLine();
    }
    map.setRouteHighlight(plan ? plan.geometryIds : null);
    if (plan) {
      ui.setActivePreset(null);
      frameStationIds(plan.geometryIds);
    } else if (stations[fromId]) {
      zoomToStation(fromId);
    }
  }

  function openExplorePanel(): void {
    stopFollowAndRide();
    selectedStation = null;
    selectedTrain = null;
    activeView = 'explore';
    ui.collapseHud();
    ui.closePopovers();
    map.setSelectedStation(null);
    trains.setSelected(null);
    panel.showExplore(simMinutes);
  }

  function resetView(): void {
    activeLine = null;
    map.setActiveLine(null);
    trains.setVisibleLine(null);
    ui.setActiveLine(null);
    map.setRouteHighlight(null);
    routeFrom = null;
    routeTo = null;
    stopFollowAndRide();
    const diorama = CAMERA_PRESETS[0]!;
    flyTo(new THREE.Vector3(...diorama.pos), new THREE.Vector3(...diorama.target), 1000);
    ui.setActivePreset(diorama.id);
  }

  function resetNorth(): void {
    if (rideTrain) exitRideMode();
    const horiz = Math.hypot(
      camera.position.x - controls.target.x,
      camera.position.z - controls.target.z,
    );
    const dy = camera.position.y - controls.target.y;
    if (horiz >= 1) {
      flyTo(
        new THREE.Vector3(controls.target.x, controls.target.y + dy, controls.target.z + horiz),
        controls.target.clone(),
        650,
      );
    }
    sound.playClick();
    ui.setActivePreset(null);
  }

  function handleHover(hit: HoverHit): void {
    if (!hit) {
      ui.showTooltip(null);
      return;
    }
    if (hit.type === 'station') {
      const st = stations[hit.id];
      if (!st) {
        ui.showTooltip(null);
        return;
      }
      const lineDots = (st.lines ?? [])
        .map((lk) => {
          const line = lines[lk];
          if (!line) return '';
          return (
            `<span class="tooltip-dots">` +
            `<span class="tooltip-dot" style="background:${safeColor(line.color)}"></span>` +
            `${esc(line.label)}</span>`
          );
        })
        .join('');
      const closedTag = st.closed
        ? ` <span class="tooltip-closed">(${esc(tr(lang, 'Tutup', 'Closed'))})</span>`
        : '';
      const html =
        `<div class="tooltip-title"><strong>${esc(st.name)}</strong> <span class="tooltip-code">${esc(st.id)}</span>${closedTag}</div>` +
        (lineDots ? `<div class="tooltip-sub">${lineDots}</div>` : '');
      ui.showTooltip(html, hit.x, hit.y);
      return;
    }

    const info = trains.info(hit.id);
    if (!info) {
      ui.showTooltip(null);
      return;
    }
    const line = lines[info.line];
    const lineColor = line?.color ?? '#94a3b8';
    const lineLabel = line?.label ?? info.line;
    const routeLabel = formatTrainRoute(info);
    const trainPrefix = tr(lang, 'KA', 'Train');
    const html =
      `<div class="tooltip-title">${iconSvg('train')} <strong>${esc(trainPrefix)} ${esc(hit.id)}</strong></div>` +
      `<div class="tooltip-sub"><span class="tooltip-dots">` +
      `<span class="tooltip-dot" style="background:${safeColor(lineColor)}"></span>` +
      `<span>${esc(lineLabel)}</span></span></div>` +
      `<div class="tooltip-sub">${esc(routeLabel)}</div>`;
    ui.showTooltip(html, hit.x, hit.y);
  }

  // Build search train index with station names for origin/dest
  const searchTrains: Record<string, SearchTrain> = {};
  for (const [id, t] of Object.entries(trainTable)) {
    searchTrains[id] = {
      id,
      line: t.line,
      origin: t.origin ? (stations[t.origin]?.name ?? t.origin) : undefined,
      dest: t.dest ? (stations[t.dest]?.name ?? t.dest) : undefined,
    };
  }

  const panel = createPanel(stations, news, lines, trainTable, {
    getSimMinutes: () => simMinutes,
    onClose: () => {
      // Do NOT zoom out to home on panel close; clear selection, route highlight, and follow/ride.
      if (activeView === 'route') {
        map.setRouteHighlight(null);
        routeFrom = null;
        routeTo = null;
      }
      selectedStation = null;
      selectedTrain = null;
      activeView = 'none';
      map.setSelectedStation(null);
      trains.setSelected(null);
      stopFollowAndRide();
    },
    onSelectStation: (id) => selectStation(id),
    onSelectTrain: (id) => selectTrain(id, false),
    onToggleFollow: (follow) => {
      if (follow && rideTrain) {
        stopFollowAndRide(false);
      }
      if (follow && selectedTrain) {
        const pose = trains.getPose(selectedTrain);
        if (!pose) {
          followTrain = false;
          prevFollowPos = null;
          panel.syncTrainMode(false, rideTrain);
          ui.showToast(
            tr(lang, `KA ${selectedTrain} tidak beroperasi pada jam ini`, `Train ${selectedTrain} is not currently running`),
          );
          return;
        }
        fly = null;
        followTrain = true;
        // Recenter camera target onto live train position so Follow tracks the train itself
        const shiftX = pose.x - controls.target.x;
        const shiftZ = pose.z - controls.target.z;
        controls.target.set(pose.x, 26, pose.z);
        camera.position.x += shiftX;
        camera.position.z += shiftZ;
        prevFollowPos = { x: pose.x, z: pose.z };
      } else {
        followTrain = false;
        prevFollowPos = null;
      }
      panel.syncTrainMode(followTrain, rideTrain);
    },
    onToggleRide: () => {
      if (!selectedTrain) return;
      if (rideTrain) {
        exitRideMode();
      } else {
        startRideMode(selectedTrain);
      }
    },
    onPlayHorn: () => playHornUnmuted(),
    onEnterRouteView: () => {
      selectedStation = null;
      selectedTrain = null;
      activeView = 'route';
      map.setSelectedStation(null);
      trains.setSelected(null);
    },
    onPlanRoute: (fromId, toId, existingPlan) => {
      selectedStation = null;
      selectedTrain = null;
      map.setSelectedStation(null);
      trains.setSelected(null);
      routeFrom = fromId;
      routeTo = toId;
      activeView = 'route';
      const plan =
        existingPlan !== undefined
          ? existingPlan
          : findRoute(fromId, toId, stations, lines, trainTable, simMinutes);
      if (plan && activeLine && plan.legs.some((leg) => leg.line !== activeLine)) {
        clearActiveLine();
      }
      map.setRouteHighlight(plan ? plan.geometryIds : null);
      if (plan) {
        ui.setActivePreset(null);
        frameStationIds(plan.geometryIds);
      } else if (stations[fromId]) {
        zoomToStation(fromId);
      }
    },
    onClearRoute: () => {
      routeFrom = null;
      routeTo = null;
      map.setRouteHighlight(null);
    },
    onPrefsChanged: (prefs) => {
      if (prefs.homeId !== prevPrefs.homeId) {
        if (prefs.homeId) {
          const stName = stations[prefs.homeId]?.name ?? prefs.homeId;
          ui.showToast(tr(lang, `${stName} diset sebagai Rumah`, `${stName} set as Home`), 'home');
        } else {
          ui.showToast(tr(lang, 'Pin Rumah dihapus', 'Home pin removed'), 'home');
        }
      } else if (prefs.officeId !== prevPrefs.officeId) {
        if (prefs.officeId) {
          const stName = stations[prefs.officeId]?.name ?? prefs.officeId;
          ui.showToast(tr(lang, `${stName} diset sebagai Kantor`, `${stName} set as Office`), 'office');
        } else {
          ui.showToast(tr(lang, 'Pin Kantor dihapus', 'Office pin removed'), 'office');
        }
      }
      prevPrefs = prefs;
      ui.updateCommutePrefs(prefs, lang);
    },
    getLang: () => lang,
  });

  const ui = createControlsUI(stations, searchTrains, lines, news.length, speed, {
    onSelectStation: (id) => selectStation(id),
    onSelectTrain: (id) => selectTrain(id, false),
    onFilterLine: (lineKey) => {
      activeLine = lineKey;
      map.setActiveLine(lineKey);
      trains.setVisibleLine(lineKey);
      ui.setActiveLine(lineKey);
      ui.updateCrowd(getCrowdStatus(simMinutes, activeLine ?? undefined), lang);
      if (lineKey) {
        stopFollowAndRide();
        const bounds = map.getLineBounds(lineKey);
        if (bounds) {
          const tgt = new THREE.Vector3(bounds.center.x, 22, bounds.center.z);
          const dist = Math.max(bounds.radius * 1.45, 1600);
          const toPos = tgt
            .clone()
            .add(new THREE.Vector3(dist * 0.45, dist * 0.72, dist * 0.78));
          flyTo(toPos, tgt, 950);
          ui.setActivePreset(null);
        }
      }
    },
    onOpenNews: () => {
      stopFollowAndRide();
      selectedStation = null;
      selectedTrain = null;
      activeView = 'news';
      map.setSelectedStation(null);
      trains.setSelected(null);
      ui.collapseHud();
      ui.closePopovers();
      panel.showNews();
    },
    onOpenRoute: () => {
      stopFollowAndRide();
      selectedStation = null;
      selectedTrain = null;
      activeView = 'route';
      map.setSelectedStation(null);
      trains.setSelected(null);
      ui.collapseHud();
      ui.closePopovers();
      const plan = panel.showRoutePlanner(routeFrom, routeTo, simMinutes);
      map.setRouteHighlight(plan ? plan.geometryIds : null);
    },
    onResetView: () => resetView(),
    onShare: async () => {
      const url = new URL(location.href);
      url.search = '';
      url.searchParams.set('t', formatWibClock(simMinutes));
      url.searchParams.set('speed', String(speed));
      if (activeView === 'route' && routeFrom && routeTo) {
        url.searchParams.set('from', routeFrom);
        url.searchParams.set('to', routeTo);
      } else if (selectedStation) {
        url.searchParams.set('station', selectedStation);
      } else if (selectedTrain) {
        url.searchParams.set('train', selectedTrain);
      }
      if (activeLine) {
        url.searchParams.set('line', activeLine);
      }
      const shareUrl = url.toString();
      let copied = false;
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(shareUrl);
          copied = true;
        }
      } catch {
        copied = false;
      }
      if (!copied) copied = copyTextFallback(shareUrl);
      ui.showToast(
        copied
          ? tr(lang, 'Tautan disalin ke clipboard', 'Link copied to clipboard')
          : shareUrl,
        'share',
      );
    },
    onSetPaused: (nextPaused) => {
      paused = nextPaused;
      if (paused) {
        isLiveClock = false;
        ui.setTimePreset(null);
      }
      ui.updateClock(simMinutes, paused, speed);
    },
    onSetSpeed: (nextSpeed) => {
      speed = nextSpeed;
      if (speed !== 1) {
        isLiveClock = false;
        ui.setTimePreset(null);
      }
      ui.updateClock(simMinutes, paused, speed);
    },
    onSeekMinutes: (minutes) => {
      isLiveClock = false;
      simMinutes = ((minutes % 1440) + 1440) % 1440;
      lastRenderedMinute = -1;
      ui.updateClock(simMinutes, paused, speed);
    },
    onJumpLive: () => {
      isLiveClock = true;
      simMinutes = wibNow();
      paused = false;
      speed = 1;
      lastRenderedMinute = -1;
      ui.setTimePreset('live');
      ui.updateClock(simMinutes, paused, speed);
    },
    onSelectLandmark: (_landmarkId, stationId) => {
      selectStation(stationId);
    },
    onOpenExplore: () => {
      openExplorePanel();
    },
    onLocateMe: () => {
      if (!navigator.geolocation) {
        ui.showToast(
          tr(lang, 'Geolokasi tidak tersedia — menampilkan wisata KRL', 'Geolocation unavailable — showing KRL landmarks'),
        );
        openExplorePanel();
        return;
      }
      ui.showToast(tr(lang, 'Mencari stasiun terdekat…', 'Finding nearest station…'));
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const nearest = findNearestStation(pos.coords.latitude, pos.coords.longitude, stations);
          if (!nearest) {
            ui.showToast(tr(lang, 'Stasiun aktif tidak ditemukan — menampilkan wisata KRL', 'No open station found — showing KRL landmarks'));
            openExplorePanel();
            return;
          }
          selectStation(nearest.station.id);
          ui.showToast(
            tr(
              lang,
              `Stasiun terdekat: ${nearest.station.name} (${nearest.distanceKm.toFixed(1)} km)`,
              `Nearest station: ${nearest.station.name} (${nearest.distanceKm.toFixed(1)} km)`,
            ),
            'locate',
          );
        },
        () => {
          ui.showToast(
            tr(
              lang,
              'Akses lokasi ditolak — menampilkan wisata KRL',
              'Location access denied — showing KRL landmarks',
            ),
          );
          openExplorePanel();
        },
        { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 },
      );
    },
    onRandomTrain: () => {
      let running = trains.positions();
      let jumpedToRush = false;
      if (running.length === 0) {
        isLiveClock = false;
        simMinutes = 7 * 60 + 45;
        paused = false;
        lastRenderedMinute = -1;
        ui.setTimePreset(null);
        trains.update(simMinutes, camera.position.distanceTo(controls.target));
        ui.updateClock(simMinutes, paused, speed);
        ui.updateCrowd(getCrowdStatus(simMinutes, activeLine ?? undefined), lang);
        running = trains.positions();
        ui.updateActiveCounts(trains.activeCounts(), running.length);
        jumpedToRush = true;
      }
      if (running.length === 0) {
        ui.showToast(
          tr(lang, 'Tidak ada kereta beroperasi pada jam ini', 'No trains operating at this hour'),
        );
        return;
      }
      const lineMatches = activeLine
        ? running.filter((t) => trains.info(t.id)?.line === activeLine)
        : running;
      const pool = lineMatches.length > 0 ? lineMatches : running;
      const picked = pool[Math.floor(Math.random() * pool.length)]!;
      selectTrain(picked.id, true);
      if (jumpedToRush) {
        ui.showToast(
          tr(
            lang,
            'Waktu diatur ke 07:45 WIB (jam sibuk pagi)',
            'Set time to 07:45 WIB (morning peak)',
          ),
          'sunrise',
        );
      } else {
        const info = trains.info(picked.id);
        const route = info ? formatTrainRoute(info) : '';
        const trainPrefix = tr(lang, 'KA', 'Train');
        ui.showToast(
          route ? `${trainPrefix} ${picked.id} · ${route}` : `${trainPrefix} ${picked.id}`,
          'train',
        );
      }
    },
    onSelectCameraPreset: (presetId) => {
      stopFollowAndRide();
      const preset = CAMERA_PRESETS.find((p) => p.id === presetId);
      if (!preset) return;
      flyTo(new THREE.Vector3(...preset.pos), new THREE.Vector3(...preset.target), 950);
      ui.setActivePreset(presetId);
    },
    onToggleSound: () => {
      const muted = sound.toggleMute();
      ui.setSoundMuted(muted);
      if (!muted) sound.playClick();
      return muted;
    },
    onToggleLang: () => {
      lang = lang === 'id' ? 'en' : 'id';
      setLang(lang);
      document.documentElement.lang = lang;
      ui.setLang(lang);
      map.setLang(lang);
      const wx = formatWeather(currentWeather, lang);
      ui.updateWeather(wx.text, wx.icon);
      ui.updateCrowd(getCrowdStatus(simMinutes, activeLine ?? undefined), lang);
      ui.updateCommutePrefs(loadCommutePrefs(), lang);
      if (rideTrain && selectedTrain) {
        const info = trains.info(selectedTrain);
        if (info) ui.setRideBanner({ trainId: selectedTrain, route: formatTrainRoute(info) }, lang);
      }

      if (panel.isOpen()) {
        if (activeView === 'station' && selectedStation) {
          panel.showStation(selectedStation, simMinutes);
        } else if (activeView === 'train' && selectedTrain) {
          panel.showTrain(trains.info(selectedTrain), simMinutes, followTrain, rideTrain);
        } else if (activeView === 'news') {
          panel.showNews();
        } else if (activeView === 'route') {
          panel.showRoutePlanner(routeFrom, routeTo, simMinutes);
        } else if (activeView === 'explore') {
          panel.showExplore(simMinutes);
        }
      }
      return lang;
    },
    onToggleZen: () => {
      zenMode = !zenMode;
      ui.setZenMode(zenMode);
    },
    onQuickCommute: (fromId, toId) => {
      planAndHighlightRoute(fromId, toId);
    },
    onRideHorn: () => playHornUnmuted(),
    onExitRide: () => exitRideMode(),
    onResetNorth: () => resetNorth(),
    onChangeLayers: (next) => {
      sound.playClick();
      applyLayerSettings(next);
    },
    onTrainSizeChange: (scale) => {
      applyTrainSize(scale);
    },
  });

  const map = createMap(
    scene,
    camera,
    renderer.domElement,
    stations,
    lines,
    (id) => {
      if (id) {
        selectStation(id);
      } else {
        panel.close();
        ui.closePopovers();
      }
    },
    (rc) => trains.pick(rc),
    (id) => selectTrain(id, false),
    handleHover,
  );

  // Set delay alert rings strictly on stations with disruption/delay news
  const alertIds = new Set<string>();
  for (const [id, st] of Object.entries(stations)) {
    if (st.news && st.news.some((n) => n.kind === 'delay')) {
      alertIds.add(id);
    }
  }
  map.setAlertStations(alertIds);

  function applyLayerSettings(next: LayerSettings): void {
    layerSettings = next;
    saveLayerSettings(next);
    buildingsLayer.visible = next.buildings;
    roads.setVisible(next.roads);
    map.setLabelsVisible(next.labels);
    landmarks3d.setLandmarksVisible(next.landmarks);
    sky.setEffectsVisible(next.weatherFx);
    map.setAlertsVisible(next.alerts);
    ui.setLayerSettings(next);
  }

  function applyTrainSize(scale: number): void {
    saveTrainSize(scale);
    trains.setSizeScale(scale);
    ui.setTrainSize(scale);
  }

  // Sync initial UI & layer visibility state
  applyLayerSettings(layerSettings);
  applyTrainSize(initialTrainSize);
  document.documentElement.lang = lang;
  ui.setLang(lang);
  map.setLang(lang);
  ui.setSoundMuted(sound.isMuted());
  ui.setActivePreset('diorama');
  const initialWx = formatWeather(currentWeather, lang);
  ui.updateWeather(initialWx.text, initialWx.icon);
  ui.updateCrowd(getCrowdStatus(simMinutes, activeLine ?? undefined), lang);
  ui.updateCommutePrefs(loadCommutePrefs(), lang);
  ui.updateClock(simMinutes, paused, speed);

  let lastCompassAzimuth = Math.atan2(
    camera.position.x - controls.target.x,
    camera.position.z - controls.target.z,
  );
  let lastCompassLang: Lang = lang;
  ui.updateCompass(lastCompassAzimuth, lang);

  // Run initial train placement before applying URL deep links or hiding loading
  trains.update(simMinutes, camera.position.distanceTo(controls.target));
  ui.updateActiveCounts(trains.activeCounts(), trains.positions().length);
  ui.updateLoading(100, tr(lang, 'Siap', 'Ready'), tr(lang, 'Selamat menjelajah', 'Ready to explore'));
  ui.hideLoading();

  // Apply deep links after initial train positions are computed
  if (initialLineParam && lines[initialLineParam]) {
    activeLine = initialLineParam;
    map.setActiveLine(activeLine);
    trains.setVisibleLine(activeLine);
    ui.setActiveLine(activeLine);
    ui.updateCrowd(getCrowdStatus(simMinutes, activeLine), lang);
  }
  const resolveStationKey = (code: string | null): string | null => {
    if (!code) return null;
    if (stations[code]) return code;
    const upper = code.toUpperCase();
    return stations[upper] ? upper : null;
  };
  const resolvedFrom = resolveStationKey(initialFromParam);
  const resolvedTo = resolveStationKey(initialToParam);
  if (resolvedFrom && resolvedTo && resolvedFrom !== resolvedTo) {
    planAndHighlightRoute(resolvedFrom, resolvedTo);
  } else if (initialStationParam) {
    const matchedKey = resolveStationKey(initialStationParam);
    if (matchedKey) selectStation(matchedKey);
  } else if (initialTrainParam && trains.info(initialTrainParam)) {
    selectTrain(initialTrainParam, false);
  }

  // Non-blocking live weather fetch from Open-Meteo
  fetch(OPEN_METEO_URL)
    .then((res) => (res.ok ? res.json() : null))
    .then((data: OpenMeteoResponse | null) => {
      if (!data?.current || typeof data.current !== 'object') return;
      currentWeather = data.current;
      sky.setWeather(currentWeather);
      const wx = formatWeather(currentWeather, lang);
      ui.updateWeather(wx.text, wx.icon);
    })
    .catch(() => {
      // Keep static weather.json fallback silently
    });

  // Pan state (keyboard WASD/Arrows + on-screen D-pad / analog thumbstick)
  const PAN_MAP_BOUND = 120000;
  const PAN_STICK_MAX_RADIUS = 22;
  const PAN_KEY_NAMES = new Set([
    'w',
    'a',
    's',
    'd',
    'arrowup',
    'arrowdown',
    'arrowleft',
    'arrowright',
  ]);
  const heldPanKeys = new Set<string>();
  let shiftHeld = false;
  let panX = 0;
  let panY = 0;
  let wasPanning = false;

  const panPadEl = document.getElementById('pan-pad') as HTMLDivElement | null;
  const panCenterBtnEl = document.getElementById('pan-center-btn') as HTMLButtonElement | null;
  const panDirBtns = panPadEl
    ? Array.from(panPadEl.querySelectorAll<HTMLButtonElement>('button[data-pan]'))
    : [];

  let activeDirBtn: HTMLButtonElement | null = null;
  let activeDirPointerId: number | null = null;
  let stickPointerId: number | null = null;
  let stickOriginX = 0;
  let stickOriginY = 0;
  let stickDragged = false;
  let suppressCenterClick = false;
  let suppressClickTimer: number | null = null;

  function computeKeyboardPan(): { x: number; y: number } {
    let x = 0;
    let y = 0;
    if (heldPanKeys.has('a') || heldPanKeys.has('arrowleft')) x -= 1;
    if (heldPanKeys.has('d') || heldPanKeys.has('arrowright')) x += 1;
    if (heldPanKeys.has('w') || heldPanKeys.has('arrowup')) y += 1;
    if (heldPanKeys.has('s') || heldPanKeys.has('arrowdown')) y -= 1;
    return { x, y };
  }

  function syncPanPadVisuals(): void {
    const kb = computeKeyboardPan();
    for (const btn of panDirBtns) {
      const [dxStr, dyStr] = (btn.dataset.pan ?? '0,0').split(',');
      const dx = Number(dxStr);
      const dy = Number(dyStr);
      const kbMatch = (dx !== 0 && Math.sign(kb.x) === dx) || (dy !== 0 && Math.sign(kb.y) === dy);
      btn.classList.toggle('is-pressed', btn === activeDirBtn || kbMatch);
    }
  }

  function resetStickVisuals(): void {
    if (panCenterBtnEl) {
      panCenterBtnEl.classList.remove('is-pressed', 'is-dragging');
      panCenterBtnEl.style.transform = '';
    }
  }

  clearPanInputs = (): void => {
    heldPanKeys.clear();
    shiftHeld = false;
    panX = 0;
    panY = 0;
    activeDirBtn = null;
    activeDirPointerId = null;
    stickPointerId = null;
    stickDragged = false;
    resetStickVisuals();
    syncPanPadVisuals();
  };

  function updateStickFromPointer(clientX: number, clientY: number, immediate: boolean): void {
    const rawDx = clientX - stickOriginX;
    const rawDy = clientY - stickOriginY;
    const dist = Math.hypot(rawDx, rawDy);
    if (!immediate && !stickDragged && dist <= 4) return;

    stickDragged = true;
    const clampedDist = Math.min(dist, PAN_STICK_MAX_RADIUS);
    const scale = dist > 0 ? clampedDist / dist : 0;
    const visualDx = rawDx * scale;
    const visualDy = rawDy * scale;

    panX = visualDx / PAN_STICK_MAX_RADIUS;
    panY = -visualDy / PAN_STICK_MAX_RADIUS;

    if (panCenterBtnEl) {
      panCenterBtnEl.classList.add('is-pressed', 'is-dragging');
      panCenterBtnEl.style.transform = `translate3d(${visualDx.toFixed(1)}px, ${visualDy.toFixed(1)}px, 0)`;
    }
  }

  for (const btn of panDirBtns) {
    btn.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      const [dxStr, dyStr] = (btn.dataset.pan ?? '0,0').split(',');
      const dx = Number(dxStr);
      const dy = Number(dyStr);
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;

      stickPointerId = null;
      stickDragged = false;
      resetStickVisuals();

      activeDirBtn = btn;
      activeDirPointerId = e.pointerId;
      panX = dx;
      panY = dy;
      syncPanPadVisuals();
      try {
        btn.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unavailable in synthetic tests
      }
    });

    const releaseDir = (e: PointerEvent): void => {
      if (activeDirBtn !== btn || activeDirPointerId !== e.pointerId) return;
      activeDirBtn = null;
      activeDirPointerId = null;
      panX = 0;
      panY = 0;
      syncPanPadVisuals();
    };

    btn.addEventListener('pointerup', releaseDir);
    btn.addEventListener('pointercancel', releaseDir);
    btn.addEventListener('lostpointercapture', releaseDir);
  }

  if (panCenterBtnEl) {
    panCenterBtnEl.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      if (suppressClickTimer !== null) {
        window.clearTimeout(suppressClickTimer);
        suppressClickTimer = null;
      }
      suppressCenterClick = false;
      activeDirBtn = null;
      activeDirPointerId = null;
      syncPanPadVisuals();

      stickPointerId = e.pointerId;
      stickOriginX = e.clientX;
      stickOriginY = e.clientY;
      stickDragged = false;
      panCenterBtnEl.classList.add('is-pressed');
      try {
        panCenterBtnEl.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unavailable
      }
    });

    panCenterBtnEl.addEventListener('pointermove', (e) => {
      if (stickPointerId !== e.pointerId) return;
      updateStickFromPointer(e.clientX, e.clientY, false);
    });

    const releaseCenterStick = (e: PointerEvent): void => {
      if (stickPointerId !== e.pointerId) return;
      const didDrag = stickDragged;
      stickPointerId = null;
      stickDragged = false;
      panX = 0;
      panY = 0;
      resetStickVisuals();

      if (didDrag && e.type === 'pointerup') {
        suppressCenterClick = true;
        suppressClickTimer = window.setTimeout(() => {
          suppressCenterClick = false;
          suppressClickTimer = null;
        }, 60);
      }
    };

    panCenterBtnEl.addEventListener('pointerup', releaseCenterStick);
    panCenterBtnEl.addEventListener('pointercancel', releaseCenterStick);
    panCenterBtnEl.addEventListener('lostpointercapture', releaseCenterStick);

    panCenterBtnEl.addEventListener('click', () => {
      if (suppressCenterClick) {
        suppressCenterClick = false;
        if (suppressClickTimer !== null) {
          window.clearTimeout(suppressClickTimer);
          suppressClickTimer = null;
        }
        return;
      }
      resetView();
      sound.playClick();
    });
  }

  if (panPadEl) {
    panPadEl.addEventListener('pointerdown', (e) => {
      if (e.target !== panPadEl) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      const rect = panPadEl.getBoundingClientRect();
      stickPointerId = e.pointerId;
      stickOriginX = rect.left + rect.width / 2;
      stickOriginY = rect.top + rect.height / 2;
      stickDragged = true;
      updateStickFromPointer(e.clientX, e.clientY, true);
      try {
        panPadEl.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unavailable
      }
    });

    panPadEl.addEventListener('pointermove', (e) => {
      if (stickPointerId !== e.pointerId) return;
      updateStickFromPointer(e.clientX, e.clientY, true);
    });

    const releasePadStick = (e: PointerEvent): void => {
      if (stickPointerId !== e.pointerId) return;
      stickPointerId = null;
      stickDragged = false;
      panX = 0;
      panY = 0;
      resetStickVisuals();
    };

    panPadEl.addEventListener('pointerup', releasePadStick);
    panPadEl.addEventListener('pointercancel', releasePadStick);
    panPadEl.addEventListener('lostpointercapture', releasePadStick);
  }

  // Global keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    const target = e.target as HTMLElement | null;
    const inEditable =
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement ||
      Boolean(target?.isContentEditable);

    if (e.key === 'Escape') {
      if (rideTrain) {
        exitRideMode();
      } else if (zenMode) {
        zenMode = false;
        ui.setZenMode(false);
      } else {
        panel.close();
        map.setRouteHighlight(null);
        routeFrom = null;
        routeTo = null;
      }
      return;
    }

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      ui.focusSearch();
      return;
    }

    if (inEditable) return;

    shiftHeld = e.shiftKey;
    const panKey = e.key.toLowerCase();
    if (!e.ctrlKey && !e.metaKey && !e.altKey && PAN_KEY_NAMES.has(panKey)) {
      if (panKey.startsWith('arrow')) e.preventDefault();
      heldPanKeys.add(panKey);
      syncPanPadVisuals();
      return;
    }

    if (e.key === '/') {
      e.preventDefault();
      ui.focusSearch();
    } else if (e.key === ' ' || e.code === 'Space') {
      e.preventDefault();
      paused = !paused;
      if (paused) {
        isLiveClock = false;
        ui.setTimePreset(null);
      }
      ui.updateClock(simMinutes, paused, speed);
    } else if (e.key === 'r' || e.key === 'R') {
      resetView();
    } else if (e.key === 'n' || e.key === 'N') {
      resetNorth();
    } else if (e.key === 'h' || e.key === 'H') {
      zenMode = !zenMode;
      ui.setZenMode(zenMode);
    }
  });

  window.addEventListener('keyup', (e) => {
    shiftHeld = e.shiftKey;
    const panKey = e.key.toLowerCase();
    if (heldPanKeys.delete(panKey)) {
      syncPanPadVisuals();
    }
  });

  window.addEventListener('blur', clearPanInputs);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearPanInputs();
  });

  window.__APP__ = {
    ready: false,
    lines: Object.keys(lines),
    stationCount: Object.keys(stations).length,
    trainPositions: () => trains.positions(),
    selectStation,
    selectTrain: (id: string) => selectTrain(id, false),
    simTime: () => simMinutes,
  };

  let last = performance.now();
  let lastCountsMs = last;
  let lastNight = -1;
  const rideDesiredPos = new THREE.Vector3();
  const rideDesiredTgt = new THREE.Vector3();
  const panForward = new THREE.Vector3();
  const panRight = new THREE.Vector3();
  const worldUp = new THREE.Vector3(0, 1, 0);

  ui.setTimePreset(isLiveClock ? 'live' : null);
  ui.setSoundMuted(sound.isMuted());

  renderer.setAnimationLoop((now) => {
    const dt = Math.max(0, Math.min((now - last) / 1000, 0.1));
    last = now;

    if (!paused) {
      if (isLiveClock && speed === 1) {
        simMinutes = wibNow();
      } else {
        simMinutes = (simMinutes + (dt * speed) / 60) % 1440;
      }
    }

    const camDist = camera.position.distanceTo(controls.target);
    trains.update(simMinutes, camDist);
    sky.update(simMinutes, dt, controls.target.x, controls.target.z);
    const night = sky.getNightFactor();
    if (Math.abs(night - lastNight) > 1e-4) {
      lastNight = night;
      trains.setNightFactor(night);
      map.setNightFactor(night);
      roads.setNightFactor(night);
      setSceneNightFactor(night);
      setBuildingsNightFactor(night);
    }
    landmarks3d.update(dt, night);

    const kbPan = computeKeyboardPan();
    let vx = kbPan.x + panX;
    let vy = kbPan.y + panY;
    const panLen = Math.hypot(vx, vy);
    if (panLen > 1) {
      vx /= panLen;
      vy /= panLen;
    }

    if (panLen > 1e-4 && !rideTrain) {
      fly = null;
      if (followTrain) stopFollowAndRide(true);
      if (!wasPanning) {
        ui.setActivePreset(null);
        wasPanning = true;
      }

      camera.getWorldDirection(panForward);
      panForward.y = 0;
      if (panForward.lengthSq() < 1e-6) {
        panForward.set(0, 0, -1);
      } else {
        panForward.normalize();
      }
      panRight.crossVectors(panForward, worldUp).normalize();

      const panSpeed = Math.max(450, camDist * 0.95) * (shiftHeld ? 1.8 : 1.0);
      const dx = (panRight.x * vx + panForward.x * vy) * panSpeed * dt;
      const dz = (panRight.z * vx + panForward.z * vy) * panSpeed * dt;

      const nextTargetX = THREE.MathUtils.clamp(controls.target.x + dx, -PAN_MAP_BOUND, PAN_MAP_BOUND);
      const nextTargetZ = THREE.MathUtils.clamp(controls.target.z + dz, -PAN_MAP_BOUND, PAN_MAP_BOUND);
      const clampedDx = nextTargetX - controls.target.x;
      const clampedDz = nextTargetZ - controls.target.z;

      controls.target.x = nextTargetX;
      controls.target.z = nextTargetZ;
      camera.position.x += clampedDx;
      camera.position.z += clampedDz;
    } else {
      wasPanning = false;
    }

    if (fly) {
      if (fly.trackTrainId && fly.trackOffset) {
        const livePos = trains.getPosition(fly.trackTrainId);
        if (livePos) {
          fly.toTgt.set(livePos.x, 26, livePos.z);
          fly.toPos.copy(fly.toTgt).add(fly.trackOffset);
        }
      }
      const f = Math.min((now - fly.t0) / fly.dur, 1);
      const e = f < 0.5 ? 4 * f * f * f : 1 - Math.pow(-2 * f + 2, 3) / 2;
      camera.position.lerpVectors(fly.fromPos, fly.toPos, e);
      controls.target.lerpVectors(fly.fromTgt, fly.toTgt, e);
      if (f >= 1) fly = null;
    } else if (rideTrain && selectedTrain) {
      const pose = trains.getPose(selectedTrain);
      if (pose) {
        lastRidePos = { x: pose.x, z: pose.z };
        if (wasDwelling === false && pose.dwelling === true) {
          sound.playStationChime();
        }
        wasDwelling = pose.dwelling;

        const dx = Math.cos(pose.rot);
        const dz = -Math.sin(pose.rot);
        rideDesiredPos.set(pose.x - dx * 155, 62, pose.z - dz * 155);
        rideDesiredTgt.set(pose.x + dx * 480, 24, pose.z + dz * 480);

        if (prefersReducedMotion()) {
          camera.position.copy(rideDesiredPos);
          controls.target.copy(rideDesiredTgt);
        } else {
          const alpha = 1 - Math.exp(-dt * 6);
          camera.position.lerp(rideDesiredPos, alpha);
          controls.target.lerp(rideDesiredTgt, alpha);
        }
        camera.lookAt(controls.target);
      } else {
        const finishedId = selectedTrain;
        const endPos = lastRidePos;
        exitRideMode();
        if (endPos) {
          flyTo(
            new THREE.Vector3(endPos.x + 420, 460, endPos.z + 560),
            new THREE.Vector3(endPos.x, 24, endPos.z),
            950,
          );
        }
        ui.showToast(
          tr(
            lang,
            `KA ${finishedId} tiba di tujuan`,
            `Train ${finishedId} arrived at destination`,
          ),
        );
      }
    } else if (followTrain && selectedTrain) {
      const pose = trains.getPose(selectedTrain);
      if (pose) {
        if (prevFollowPos) {
          const ddx = pose.x - prevFollowPos.x;
          const ddz = pose.z - prevFollowPos.z;
          camera.position.x += ddx;
          camera.position.z += ddz;
          controls.target.x += ddx;
          controls.target.z += ddz;
        }
        prevFollowPos = { x: pose.x, z: pose.z };
      } else {
        const finishedId = selectedTrain;
        followTrain = false;
        prevFollowPos = null;
        if (panel.isOpen() && activeView === 'train') {
          panel.syncTrainMode(false, false);
          const info = trains.info(finishedId);
          if (info) panel.updateTrainClock(info, simMinutes);
        }
        ui.showToast(
          tr(
            lang,
            `KA ${finishedId} tiba di tujuan`,
            `Train ${finishedId} arrived at destination`,
          ),
        );
      }
    }

    updateScene(dt);
    map.updateLabels(camera.position.distanceTo(controls.target), now);

    const azimuth = Math.atan2(
      camera.position.x - controls.target.x,
      camera.position.z - controls.target.z,
    );
    if (Math.abs(azimuth - lastCompassAzimuth) > 0.002 || lang !== lastCompassLang) {
      lastCompassAzimuth = azimuth;
      lastCompassLang = lang;
      ui.updateCompass(azimuth, lang);
    }

    const curMinute = Math.floor(simMinutes);
    if (curMinute !== lastRenderedMinute) {
      lastRenderedMinute = curMinute;
      ui.updateClock(simMinutes, paused, speed);
      ui.updateCrowd(getCrowdStatus(simMinutes, activeLine ?? undefined), lang);

      if (panel.isOpen()) {
        if (activeView === 'train' && selectedTrain) {
          const info = trains.info(selectedTrain);
          if (info) panel.updateTrainClock(info, simMinutes);
        } else if (activeView === 'station' && selectedStation) {
          panel.updateStationClock(selectedStation, simMinutes);
        } else if (activeView === 'route') {
          panel.updateRouteClock(simMinutes);
        }
      }
    }

    if (now - lastCountsMs >= 500) {
      lastCountsMs = now;
      ui.updateActiveCounts(trains.activeCounts(), trains.activeTotal());
    }

    renderer.render(scene, camera);
    window.__APP__!.ready = true;
  });
}

main();
