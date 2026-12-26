import { hydrateIcons, iconSvg, type IconName } from './icons';
import { LANDMARKS } from './landmarks';
import {
  CAMERA_PRESETS,
  DEFAULT_LAYER_SETTINGS,
  DEFAULT_TRAIN_SIZE,
  clampTrainSize,
  saveTrainSize,
  type CameraPreset,
  type CommutePrefs,
  type CrowdStatus,
  type Lang,
  type LayerSettings,
  tr,
} from './commuter-extras';

export interface SearchStation {
  id: string;
  name: string;
  lines: string[];
  closed?: string;
}

export interface SearchTrain {
  id: string;
  line: string;
  origin?: string;
  dest?: string;
}

export interface ControlsLine {
  label: string;
  color: string;
}

export interface ControlsCallbacks {
  onSelectStation: (id: string) => void;
  onSelectTrain: (id: string) => void;
  onFilterLine: (lineKey: string | null) => void;
  onOpenNews: () => void;
  onOpenRoute: () => void;
  onResetView: () => void;
  onShare: () => void;
  onSetPaused: (paused: boolean) => void;
  onSetSpeed: (speed: number) => void;
  onSeekMinutes: (minutes: number) => void;
  onJumpLive: () => void;
  onSelectLandmark?: (landmarkId: string, stationId: string) => void;
  onOpenExplore?: () => void;
  onLocateMe?: () => void;
  onRandomTrain?: () => void;
  onSelectCameraPreset?: (presetId: CameraPreset['id']) => void;
  onToggleSound?: () => boolean;
  onToggleLang?: () => Lang;
  onToggleZen?: () => void;
  onQuickCommute?: (fromId: string, toId: string) => void;
  onRideHorn?: () => void;
  onExitRide?: () => void;
  onResetNorth?: () => void;
  onChangeLayers?: (settings: LayerSettings) => void;
  onTrainSizeChange?: (scale: number) => void;
}

interface SearchMatch {
  kind: 'landmark' | 'station' | 'train';
  id: string;
  stationId?: string;
  icon?: IconName;
  title: string;
  sub: string;
  code: string;
  score: number;
}

const SLIDER_MIN = 0;
const SLIDER_MAX = 1439;
const MAX_SEARCH_RESULTS = 12;
const CARDINALS_ID = ['U', 'TL', 'T', 'TG', 'S', 'BD', 'B', 'BL'] as const;
const CARDINALS_EN = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;

const LAYER_LABELS: Record<keyof LayerSettings, { icon: IconName; id: string; en: string }> = {
  buildings: { icon: 'city', id: 'Bangunan 3D', en: '3D Buildings' },
  roads: { icon: 'road', id: 'Jalan Utama', en: 'Major Roads' },
  labels: { icon: 'label', id: 'Label Stasiun', en: 'Station Labels' },
  landmarks: { icon: 'landmark', id: 'Landmark 3D', en: '3D Landmarks' },
  weatherFx: { icon: 'cloud', id: 'Awan & Hujan', en: 'Clouds & Rain' },
  alerts: { icon: 'alert', id: 'Ring Gangguan', en: 'Disruption Rings' },
};

function esc(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const LINE_SEARCH_ALIASES: Record<string, string[]> = {
  bogor: ['Red Line', 'Jalur Merah', 'Merah'],
  cikarang: ['Blue Line', 'Jalur Biru', 'Biru', 'Loop Line'],
  rangkasbitung: ['Green Line', 'Jalur Hijau', 'Hijau'],
  tangerang: ['Brown Line', 'Jalur Cokelat', 'Jalur Coklat', 'Cokelat', 'Coklat'],
  tanjungpriok: ['Pink Line', 'Jalur Pink', 'Pink'],
  bst: ['Airport Line', 'KA Bandara', 'Bandara', 'Soekarno-Hatta', 'Railink'],
  merak: ['Merak Local', 'KA Lokal Merak'],
};

const STATION_SEARCH_ALIASES: Record<string, string[]> = {
  SUDB: ['BNI City', 'Sudirman Baru BNI City', 'KA Bandara', 'Bandara', 'Airport', 'MRT', 'LRT'],
  SUD: ['Dukuh Atas', 'MRT', 'MRT Dukuh Atas', 'LRT', 'LRT Jabodebek', 'TransJakarta', 'TJ'],
  MRI: ['Manggarai Hub', 'KA Bandara', 'Bandara', 'Airport', 'TransJakarta', 'TJ'],
  BST: ['Bandara', 'Bandara Soekarno-Hatta', 'Airport', 'SHIA', 'Soetta', 'Skytrain'],
  DU: ['KA Bandara', 'Bandara', 'Airport'],
  CW: ['LRT', 'LRT Jabodebek', 'Cikoko', 'TransJakarta', 'TJ'],
  JNG: ['KAI', 'Kereta Jarak Jauh', 'TransJakarta', 'TJ'],
  PSE: ['Pasar Senen', 'KAI', 'Kereta Jarak Jauh', 'TransJakarta', 'TJ'],
  JAKK: ['Kota Tua', 'TransJakarta', 'TJ'],
  THB: ['TransJakarta', 'TJ'],
  KBY: ['Velbak', 'TransJakarta', 'TJ'],
  CKI: ['Taman Ismail Marzuki', 'TransJakarta', 'TJ'],
  GDD: ['Monas', 'Gambir'],
  JUA: ['Istiqlal', 'Katedral', 'TransJakarta', 'TJ'],
};

function bestTermScore(terms: string[], query: string): number {
  let best = 0;
  for (const term of terms) {
    const score = scoreMatch(term, query);
    if (score > best) best = score;
  }
  return best;
}

function formatWib(simMinutes: number): string {
  const total = ((Math.floor(simMinutes) % 1440) + 1440) % 1440;
  const hh = String(Math.floor(total / 60)).padStart(2, '0');
  const mm = String(total % 60).padStart(2, '0');
  return `${hh}:${mm} WIB`;
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

/**
 * Scores a candidate string against a lowercased query using exact, prefix,
 * substring, and ordered-subsequence matching. Returns 0 when unmatched.
 */
function scoreMatch(target: string, query: string): number {
  if (!query || !target) return 0;
  const text = target.toLowerCase();
  if (text === query) return 100;
  if (text.startsWith(query)) return 85;
  const idx = text.indexOf(query);
  if (idx !== -1) return 65 - Math.min(20, idx);

  if (query.length < 2) return 0;
  let qi = 0;
  let firstHit = -1;
  let lastHit = -1;
  for (let ti = 0; ti < text.length && qi < query.length; ti++) {
    if (text[ti] === query[qi]) {
      if (firstHit === -1) firstHit = ti;
      lastHit = ti;
      qi++;
    }
  }
  if (qi < query.length) return 0;
  const span = lastHit - firstHit + 1;
  const compactness = query.length / Math.max(1, span);
  return Math.round(20 + compactness * 20);
}

function setButtonLabel(btn: HTMLButtonElement | null, text: string): void {
  if (!btn) return;
  const labelEl = btn.querySelector('.hud-btn-label');
  if (labelEl) {
    labelEl.textContent = text;
  } else {
    btn.textContent = text;
  }
}

/**
 * Wires up the HUD search (stations, trains, landmarks), line legend filter,
 * persona action buttons, commute shortcuts, camera presets, playback bar,
 * ride-along banner, Zen mode, tooltip, toast, and loading overlay.
 */
export function createControlsUI(
  stations: Record<string, SearchStation>,
  trains: Record<string, SearchTrain>,
  lines: Record<string, ControlsLine>,
  newsCount: number,
  initialSpeed: number,
  callbacks: ControlsCallbacks,
): {
  updateClock(simMinutes: number, paused: boolean, speed: number): void;
  updateActiveCounts(counts: Record<string, number>, total: number): void;
  updateWeather(text: string, icon?: IconName): void;
  setActiveLine(lineKey: string | null): void;
  showTooltip(html: string | null, x?: number, y?: number): void;
  showToast(msg: string, icon?: IconName): void;
  updateLoading(percent: number, stage: string, sub?: string): void;
  hideLoading(): void;
  focusSearch(): void;
  updateCrowd(status: CrowdStatus, lang: Lang): void;
  updateCommutePrefs(prefs: CommutePrefs, lang: Lang): void;
  setSoundMuted(muted: boolean): void;
  setLang(lang: Lang): void;
  setZenMode(zen: boolean): void;
  setRideBanner(info: { trainId: string; route: string } | null, lang: Lang): void;
  setActivePreset(presetId: string | null): void;
  setTimePreset(preset: string | null): void;
  updateCompass(azimuthRad: number, lang?: Lang): void;
  setLayerSettings(settings: LayerSettings): void;
  setTrainSize(scale: number): void;
  collapseHud(): void;
  closePopovers(): void;
} {
  const loadingEl = document.getElementById('loading');
  hydrateIcons(document);
  const loadingTextEl = document.getElementById('loading-text');
  const hudEl = document.getElementById('hud');
  const hudToggleEl = document.getElementById('hud-toggle') as HTMLButtonElement | null;
  const activeCountEl = document.getElementById('active-trains-count');
  const langBtnEl = document.getElementById('lang-btn') as HTMLButtonElement | null;
  const soundBtnEl = document.getElementById('sound-btn') as HTMLButtonElement | null;
  const zenBtnEl = document.getElementById('zen-btn') as HTMLButtonElement | null;
  const layersBtnEl = document.getElementById('layers-btn') as HTMLButtonElement | null;
  const layersPopoverEl = document.getElementById('layers-popover');
  const layersTitleEl = document.getElementById('layers-title');
  const layersLangLabelEl = document.getElementById('layers-lang-label');
  const layersSoundLabelEl = document.getElementById('layers-sound-label');
  const layersResetBtnEl = document.getElementById('layers-reset-btn') as HTMLButtonElement | null;
  const layerInputs = Array.from(
    document.querySelectorAll<HTMLInputElement>('#layers-popover input[data-layer]'),
  );
  const layerLabelEls = Array.from(
    document.querySelectorAll<HTMLElement>('#layers-popover [data-layer-label]'),
  );
  const trainSizeSliderEl = document.getElementById('train-size-slider') as HTMLInputElement | null;
  const trainSizeLabelEl = document.getElementById('train-size-label');
  const trainSizeValEl = document.getElementById('train-size-val');
  const zenExitBtnEl = document.getElementById('zen-exit-btn') as HTMLButtonElement | null;
  const clockEl = document.getElementById('clock');
  const crowdPillEl = document.getElementById('crowd-pill');
  const weatherEl = document.getElementById('weather');
  const commuteBarEl = document.getElementById('commute-bar');
  const searchWrapEl = document.getElementById('search-wrap');
  const searchInputEl = document.getElementById('search-input') as HTMLInputElement | null;
  const searchResultsEl = document.getElementById('search-results');
  const legendEl = document.getElementById('legend');
  const exploreBtnEl = document.getElementById('explore-btn') as HTMLButtonElement | null;
  const locateBtnEl = document.getElementById('locate-btn') as HTMLButtonElement | null;
  const randomTrainBtnEl = document.getElementById('random-train-btn') as HTMLButtonElement | null;
  const newsBtnEl = document.getElementById('news-btn') as HTMLButtonElement | null;
  const routeBtnEl = document.getElementById('route-btn') as HTMLButtonElement | null;
  const resetViewBtnEl = document.getElementById('reset-view-btn') as HTMLButtonElement | null;
  const shareBtnEl = document.getElementById('share-btn') as HTMLButtonElement | null;
  const playPauseBtnEl = document.getElementById('play-pause-btn') as HTMLButtonElement | null;
  const timeSliderEl = document.getElementById('time-slider') as HTMLInputElement | null;
  const speedBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('.speed-btn'));
  const presetBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('.preset-btn'));
  const cameraPresetBtns = Array.from(
    document.querySelectorAll<HTMLButtonElement>('.camera-preset-btn'),
  );
  const rideBannerEl = document.getElementById('ride-banner');
  const rideBannerTextEl = document.getElementById('ride-banner-text');
  const rideHornBtnEl = document.getElementById('ride-horn-btn') as HTMLButtonElement | null;
  const rideExitBtnEl = document.getElementById('ride-exit-btn') as HTMLButtonElement | null;
  const tooltipEl = document.getElementById('tooltip');
  const toastEl = document.getElementById('toast');
  const compassEl = document.getElementById('compass') as HTMLButtonElement | null;
  const compassDialEl = document.getElementById('compass-dial') as SVGSVGElement | null;
  const compassDegEl = document.getElementById('compass-deg');
  const compassNorthMarkEl = document.getElementById('compass-north-mark');

  let currentLang: Lang = 'id';
  let currentMuted = true;
  let currentLayers: LayerSettings = { ...DEFAULT_LAYER_SETTINGS };
  let lastCommutePrefs: CommutePrefs | null = null;
  let lastRideInfo: { trainId: string; route: string } | null = null;
  let lastAzimuthRad = 0;
  let lastActiveCounts: Record<string, number> = {};
  let lastActiveTotal = 0;
  let hasActiveCounts = false;

  function collapseHud(): void {
    if (hudEl) {
      hudEl.classList.remove('expanded');
    }
    if (hudToggleEl) {
      hudToggleEl.setAttribute('aria-expanded', 'false');
      hudToggleEl.setAttribute('aria-label', tr(currentLang, 'Tampilkan info', 'Show info'));
    }
  }

  function setLayersOpen(open: boolean): void {
    if (!layersPopoverEl) return;
    if (open) {
      closeSearchResults();
      if (window.innerWidth <= 640) {
        collapseHud();
      }
    }
    layersPopoverEl.classList.toggle('open', open);
    layersPopoverEl.setAttribute('aria-hidden', String(!open));
    layersPopoverEl.inert = !open;
    layersBtnEl?.setAttribute('aria-expanded', String(open));
  }
  if (layersPopoverEl) layersPopoverEl.inert = true;

  function closePopovers(): void {
    setLayersOpen(false);
    closeSearchResults();
  }

  function setLayerSettings(settings: LayerSettings): void {
    currentLayers = { ...settings };
    for (const input of layerInputs) {
      const key = input.dataset.layer as keyof LayerSettings | undefined;
      if (key && key in currentLayers) {
        input.checked = currentLayers[key];
      }
    }
  }

  function setTrainSize(scale: number): void {
    const clamped = clampTrainSize(scale);
    const formatted = clamped.toFixed(1);
    if (trainSizeSliderEl) {
      trainSizeSliderEl.value = formatted;
      trainSizeSliderEl.setAttribute('aria-valuetext', `${formatted}×`);
    }
    if (trainSizeValEl) {
      trainSizeValEl.textContent = `${formatted}×`;
    }
  }

  // --- HUD mobile collapse toggle ---
  if (hudEl && hudToggleEl) {
    hudToggleEl.addEventListener('click', () => {
      const expanded = hudEl.classList.toggle('expanded');
      hudToggleEl.setAttribute('aria-expanded', String(expanded));
      hudToggleEl.setAttribute(
        'aria-label',
        expanded
          ? tr(currentLang, 'Sembunyikan info', 'Hide info')
          : tr(currentLang, 'Tampilkan info', 'Show info'),
      );
    });
  }

  // --- Legend filtering ---
  let activeLine: string | null = null;
  const legendRows = new Map<string, { row: HTMLButtonElement; countEl: HTMLSpanElement }>();

  function renderActiveCounts(counts: Record<string, number>, total: number): void {
    const unit = tr(currentLang, 'KA', 'trains');
    if (activeCountEl) {
      activeCountEl.textContent = `${total} ${unit}`;
      const label = tr(
        currentLang,
        `${total} kereta aktif saat ini`,
        `${total} active trains right now`,
      );
      activeCountEl.title = label;
      activeCountEl.setAttribute('aria-label', label);
    }
    for (const [lineKey, { row, countEl }] of legendRows) {
      const count = counts[lineKey] ?? 0;
      const lineLabel = lines[lineKey]?.label ?? lineKey;
      const tip = tr(
        currentLang,
        `${lineLabel}: ${count} kereta aktif`,
        `${lineLabel}: ${count} active trains`,
      );
      countEl.textContent = `${count} ${unit}`;
      countEl.title = tip;
      row.title = tip;
    }
  }

  function setActiveLine(lineKey: string | null): void {
    activeLine = lineKey;
    for (const [key, { row }] of legendRows) {
      const isMatch = lineKey !== null && key === lineKey;
      const isDimmed = lineKey !== null && key !== lineKey;
      row.classList.toggle('active', isMatch);
      row.classList.toggle('dimmed', isDimmed);
      row.setAttribute('aria-pressed', String(isMatch));
    }
  }

  if (legendEl) {
    legendEl.replaceChildren();
    for (const [lineKey, info] of Object.entries(lines)) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'legend-row';
      row.dataset.line = lineKey;
      row.setAttribute('aria-pressed', 'false');

      const dot = document.createElement('span');
      dot.className = 'legend-dot';
      dot.style.backgroundColor = info.color;

      const name = document.createElement('span');
      name.className = 'legend-name';
      name.textContent = info.label;

      const countEl = document.createElement('span');
      countEl.className = 'legend-count';
      countEl.textContent = '0 KA';

      row.append(dot, name, countEl);
      row.addEventListener('click', () => {
        const next = activeLine === lineKey ? null : lineKey;
        setActiveLine(next);
        callbacks.onFilterLine(next);
      });

      legendEl.appendChild(row);
      legendRows.set(lineKey, { row, countEl });
    }
  }

  // --- Bilingual & header icon actions ---
  function updateCommutePrefs(prefs: CommutePrefs, lang: Lang): void {
    lastCommutePrefs = prefs;
    if (!commuteBarEl) return;
    commuteBarEl.replaceChildren();
    if (!prefs.homeId || !prefs.officeId || prefs.homeId === prefs.officeId) return;

    const homeId = prefs.homeId;
    const officeId = prefs.officeId;

    const toOfficeBtn = document.createElement('button');
    toOfficeBtn.type = 'button';
    toOfficeBtn.className = 'commute-btn';
    toOfficeBtn.innerHTML = `${iconSvg('office')} <span>${esc(tr(lang, 'Ke Kantor', 'To Office'))}</span>`;
    toOfficeBtn.title = `${stations[homeId]?.name ?? homeId} → ${stations[officeId]?.name ?? officeId}`;
    toOfficeBtn.addEventListener('click', () => callbacks.onQuickCommute?.(homeId, officeId));

    const toHomeBtn = document.createElement('button');
    toHomeBtn.type = 'button';
    toHomeBtn.className = 'commute-btn';
    toHomeBtn.innerHTML = `${iconSvg('home')} <span>${esc(tr(lang, 'Pulang', 'Go Home'))}</span>`;
    toHomeBtn.title = `${stations[officeId]?.name ?? officeId} → ${stations[homeId]?.name ?? homeId}`;
    toHomeBtn.addEventListener('click', () => callbacks.onQuickCommute?.(officeId, homeId));

    commuteBarEl.append(toOfficeBtn, toHomeBtn);
  }

  function setSoundMuted(muted: boolean): void {
    currentMuted = muted;
    if (!soundBtnEl) return;
    soundBtnEl.innerHTML = iconSvg(muted ? 'volumeOff' : 'volumeHigh');
    soundBtnEl.setAttribute('aria-pressed', String(!muted));
    const label = muted
      ? tr(currentLang, 'Aktifkan suara kereta', 'Unmute train audio')
      : tr(currentLang, 'Bisukan suara kereta', 'Mute train audio');
    soundBtnEl.setAttribute('aria-label', label);
    soundBtnEl.title = label;
  }

  const playbackEl = document.getElementById('playback');
  const cameraBarEl = document.getElementById('camera-bar');
  const panPadEl = document.getElementById('pan-pad');
  const zenHiddenEls = [hudEl, playbackEl, cameraBarEl, compassEl, panPadEl];
  if (rideBannerEl) rideBannerEl.inert = true;
  if (zenExitBtnEl) zenExitBtnEl.inert = true;

  function setZenMode(zen: boolean): void {
    document.body.classList.toggle('zen-mode', zen);
    if (zen) {
      closePopovers();
    }
    for (const el of zenHiddenEls) {
      if (el) el.inert = zen;
    }
    if (zenExitBtnEl) {
      zenExitBtnEl.inert = !zen;
      if (zen) zenExitBtnEl.focus({ preventScroll: true });
    }
    if (zenBtnEl) {
      zenBtnEl.setAttribute('aria-pressed', String(zen));
    }
  }

  function setRideBanner(info: { trainId: string; route: string } | null, lang: Lang): void {
    lastRideInfo = info;
    document.body.classList.toggle('riding', Boolean(info));
    if (!rideBannerEl) return;
    if (!info) {
      if (document.activeElement instanceof HTMLElement && rideBannerEl.contains(document.activeElement)) {
        document.activeElement.blur();
      }
      rideBannerEl.classList.remove('visible');
      rideBannerEl.setAttribute('aria-hidden', 'true');
      rideBannerEl.inert = true;
      return;
    }
    if (rideBannerTextEl) {
      const prefix = tr(lang, 'Naik KA', 'Riding Train');
      const label = info.route
        ? `${prefix} ${info.trainId} · ${info.route}`
        : `${prefix} ${info.trainId}`;
      rideBannerTextEl.innerHTML = `${iconSvg('train')} <span class="ride-label">${esc(label)}</span>`;
    }
    if (rideHornBtnEl) {
      rideHornBtnEl.innerHTML = `${iconSvg('horn')} <span class="btn-label">${esc(tr(lang, 'Klakson', 'Horn'))}</span>`;
      rideHornBtnEl.setAttribute(
        'aria-label',
        tr(lang, 'Bunyikan klakson kereta', 'Sound train horn'),
      );
    }
    if (rideExitBtnEl) {
      rideExitBtnEl.innerHTML = `${tr(lang, 'Keluar', 'Exit')} <kbd class="kbd-hint">Esc</kbd>`;
      rideExitBtnEl.setAttribute(
        'aria-label',
        tr(lang, 'Keluar dari mode kereta', 'Exit train ride mode'),
      );
    }
    rideBannerEl.inert = false;
    rideBannerEl.classList.add('visible');
    rideBannerEl.setAttribute('aria-hidden', 'false');
  }

  function setActivePreset(presetId: string | null): void {
    for (const btn of cameraPresetBtns) {
      const isActive = presetId !== null && btn.dataset.camPreset === presetId;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
    }
  }

  function updateCompass(azimuthRad: number, lang?: Lang): void {
    const safeAzimuth = Number.isFinite(azimuthRad) ? azimuthRad : 0;
    lastAzimuthRad = safeAzimuth;
    const effectiveLang = lang ?? currentLang;
    const dialDeg = (safeAzimuth * 180) / Math.PI;
    if (compassDialEl) {
      compassDialEl.style.transform = `rotate(${dialDeg.toFixed(2)}deg)`;
    }
    const headingDeg = ((Math.round(-dialDeg) % 360) + 360) % 360;
    const cardinalIdx = Math.round(headingDeg / 45) % 8;
    const cardinals = effectiveLang === 'en' ? CARDINALS_EN : CARDINALS_ID;
    const cardinal = cardinals[cardinalIdx] ?? cardinals[0];
    if (compassDegEl) {
      compassDegEl.textContent = `${cardinal} ${headingDeg}°`;
    }
    if (compassEl) {
      compassEl.title = tr(
        effectiveLang,
        `${cardinal} (${headingDeg}°) — Klik untuk menghadap Utara`,
        `${cardinal} (${headingDeg}°) — Click to face North`,
      );
    }
  }

  function setLang(lang: Lang): void {
    currentLang = lang;
    document.title = tr(lang, 'KRL Jabodetabek 3D — Peta Interaktif', 'Jabodetabek KRL 3D — Interactive Map');
    document.getElementById('map-viewport')?.setAttribute(
      'aria-label',
      tr(lang, 'Peta 3D KRL Jabodetabek', 'Jabodetabek KRL 3D Map'),
    );
    hudEl?.setAttribute('aria-label', tr(lang, 'Kontrol dan informasi KRL', 'KRL controls and info'));
    playbackEl?.setAttribute('aria-label', tr(lang, 'Kontrol waktu simulasi', 'Simulation time controls'));
    cameraBarEl?.setAttribute('aria-label', tr(lang, 'Preset sudut kamera', 'Camera presets'));
    panPadEl?.setAttribute('aria-label', tr(lang, 'Kontrol geser peta', 'Map pan controls'));
    if (langBtnEl) {
      langBtnEl.textContent = lang === 'en' ? 'EN' : 'ID';
      langBtnEl.setAttribute(
        'aria-label',
        tr(lang, 'Ganti bahasa ke Inggris', 'Switch language to Indonesian'),
      );
    }
    if (loadingTextEl) {
      loadingTextEl.textContent = tr(
        lang,
        'Memuat peta KRL Jabodetabek…',
        'Loading Jabodetabek KRL map…',
      );
    }
    if (searchInputEl) {
      searchInputEl.placeholder = tr(
        lang,
        'Cari stasiun, KA, wisata',
        'Search stations, trains, landmarks',
      );
      searchInputEl.setAttribute(
        'aria-label',
        tr(lang, 'Cari stasiun, kereta, atau tempat wisata', 'Search station, train, or landmark'),
      );
    }
    if (hudToggleEl) {
      const expanded = hudEl?.classList.contains('expanded') ?? false;
      hudToggleEl.setAttribute(
        'aria-label',
        expanded ? tr(lang, 'Sembunyikan info', 'Hide info') : tr(lang, 'Tampilkan info', 'Show info'),
      );
    }

    setButtonLabel(exploreBtnEl, tr(lang, 'Wisata', 'Explore'));
    setButtonLabel(locateBtnEl, tr(lang, 'Terdekat', 'Nearest'));
    setButtonLabel(randomTrainBtnEl, tr(lang, 'Acak', 'Surprise'));
    setButtonLabel(
      newsBtnEl,
      newsCount > 0 ? `${tr(lang, 'Berita', 'News')} (${newsCount})` : tr(lang, 'Berita', 'News'),
    );
    setButtonLabel(routeBtnEl, tr(lang, 'Rute', 'Route'));
    if (resetViewBtnEl) {
      const resetCamLabel = tr(lang, 'Reset posisi kamera (R)', 'Reset camera view (R)');
      resetViewBtnEl.setAttribute('aria-label', resetCamLabel);
      resetViewBtnEl.title = resetCamLabel;
    }
    setButtonLabel(shareBtnEl, tr(lang, 'Bagikan', 'Share'));

    for (const btn of cameraPresetBtns) {
      const preset = CAMERA_PRESETS.find((p) => p.id === btn.dataset.camPreset);
      if (preset) {
        btn.textContent =
          preset.id === 'topdown'
            ? tr(lang, 'Atas', 'Top-Down')
            : tr(lang, preset.labelId, preset.labelEn);
      }
    }

    if (zenExitBtnEl) {
      zenExitBtnEl.innerHTML = `${tr(lang, 'Tampilkan UI', 'Show UI')} <kbd class="kbd-hint">H</kbd>`;
      zenExitBtnEl.setAttribute(
        'aria-label',
        tr(lang, 'Tampilkan antarmuka kembali', 'Show interface again'),
      );
    }

    if (rideHornBtnEl) {
      rideHornBtnEl.innerHTML = `${iconSvg('horn')} <span class="btn-label">${esc(tr(lang, 'Klakson', 'Horn'))}</span>`;
      rideHornBtnEl.setAttribute(
        'aria-label',
        tr(lang, 'Bunyikan klakson kereta', 'Sound train horn'),
      );
    }

    if (rideExitBtnEl) {
      rideExitBtnEl.innerHTML = `${tr(lang, 'Keluar', 'Exit')} <kbd class="kbd-hint">Esc</kbd>`;
      rideExitBtnEl.setAttribute(
        'aria-label',
        tr(lang, 'Keluar dari mode kereta', 'Exit train ride mode'),
      );
    }

    if (timeSliderEl) {
      timeSliderEl.setAttribute('aria-label', tr(lang, 'Waktu simulasi WIB', 'Simulation time (WIB)'));
    }

    if (zenBtnEl) {
      const zenTitle = tr(lang, 'Mode Zen / Foto (H)', 'Zen / Photo Mode (H)');
      zenBtnEl.setAttribute('aria-label', zenTitle);
      zenBtnEl.title = zenTitle;
    }

    if (layersBtnEl) {
      const layersTitle = tr(lang, 'Tampilan & Lapisan Peta', 'Map Display & Layers');
      layersBtnEl.setAttribute('aria-label', layersTitle);
      layersBtnEl.title = layersTitle;
    }
    if (layersPopoverEl) {
      layersPopoverEl.setAttribute(
        'aria-label',
        tr(lang, 'Pengaturan tampilan peta', 'Map display settings'),
      );
    }
    if (layersTitleEl) {
      layersTitleEl.textContent = tr(lang, 'Tampilan Peta', 'Map Layers');
    }
    if (layersLangLabelEl) {
      layersLangLabelEl.innerHTML = `${iconSvg('globe')} <span>${esc(tr(lang, 'Bahasa', 'Language'))}</span>`;
    }
    if (layersSoundLabelEl) {
      layersSoundLabelEl.innerHTML = `${iconSvg('volumeHigh')} <span>${esc(tr(lang, 'Suara Kereta', 'Train Audio'))}</span>`;
    }
    if (layersResetBtnEl) {
      layersResetBtnEl.textContent = 'Reset';
      const resetLabel = tr(lang, 'Kembalikan pengaturan default', 'Reset to defaults');
      layersResetBtnEl.setAttribute('aria-label', resetLabel);
      layersResetBtnEl.title = resetLabel;
    }
    for (const labelEl of layerLabelEls) {
      const key = labelEl.dataset.layerLabel as keyof LayerSettings | undefined;
      if (key && key in LAYER_LABELS) {
        const entry = LAYER_LABELS[key];
        const label = tr(lang, entry.id, entry.en);
        labelEl.innerHTML = `${iconSvg(entry.icon)} <span>${esc(label)}</span>`;
      }
    }
    const trainSizeText = tr(lang, 'Ukuran Kereta', 'Train Size');
    if (trainSizeLabelEl) {
      trainSizeLabelEl.textContent = trainSizeText;
    }
    if (trainSizeSliderEl) {
      trainSizeSliderEl.setAttribute('aria-label', trainSizeText);
    }

    if (hasActiveCounts) {
      renderActiveCounts(lastActiveCounts, lastActiveTotal);
    } else if (activeCountEl) {
      activeCountEl.title = tr(lang, 'Kereta aktif saat ini', 'Active trains right now');
    }

    if (compassEl) {
      compassEl.setAttribute(
        'aria-label',
        tr(lang, 'Hadap Utara (Reset kompas)', 'Face North (Reset compass)'),
      );
    }
    if (compassNorthMarkEl) {
      compassNorthMarkEl.textContent = lang === 'en' ? 'N' : 'U';
    }
    updateCompass(lastAzimuthRad, lang);

    setSoundMuted(currentMuted);
    if (lastCommutePrefs) updateCommutePrefs(lastCommutePrefs, lang);
    if (lastRideInfo) setRideBanner(lastRideInfo, lang);
  }

  setLang('id');

  langBtnEl?.addEventListener('click', () => {
    const next = callbacks.onToggleLang?.() ?? (currentLang === 'id' ? 'en' : 'id');
    setLang(next);
  });

  soundBtnEl?.addEventListener('click', () => {
    const muted = callbacks.onToggleSound?.();
    if (typeof muted === 'boolean') setSoundMuted(muted);
  });

  zenBtnEl?.addEventListener('click', () => {
    if (callbacks.onToggleZen) {
      callbacks.onToggleZen();
    } else {
      setZenMode(!document.body.classList.contains('zen-mode'));
    }
  });

  zenExitBtnEl?.addEventListener('click', () => {
    if (callbacks.onToggleZen) {
      callbacks.onToggleZen();
    } else {
      setZenMode(false);
    }
  });

  layersBtnEl?.addEventListener('click', (e) => {
    e.stopPropagation();
    const isOpen = layersPopoverEl?.classList.contains('open') ?? false;
    setLayersOpen(!isOpen);
  });

  for (const input of layerInputs) {
    input.addEventListener('change', () => {
      const key = input.dataset.layer as keyof LayerSettings | undefined;
      if (!key || !(key in currentLayers)) return;
      currentLayers = { ...currentLayers, [key]: input.checked };
      callbacks.onChangeLayers?.({ ...currentLayers });
    });
  }

  trainSizeSliderEl?.addEventListener('input', () => {
    const clamped = clampTrainSize(Number(trainSizeSliderEl.value));
    if (trainSizeValEl) {
      trainSizeValEl.textContent = `${clamped.toFixed(1)}×`;
    }
    saveTrainSize(clamped);
    callbacks.onTrainSizeChange?.(clamped);
  });

  layersResetBtnEl?.addEventListener('click', () => {
    const next: LayerSettings = { ...DEFAULT_LAYER_SETTINGS };
    setLayerSettings(next);
    callbacks.onChangeLayers?.({ ...next });
    setTrainSize(DEFAULT_TRAIN_SIZE);
    saveTrainSize(DEFAULT_TRAIN_SIZE);
    callbacks.onTrainSizeChange?.(DEFAULT_TRAIN_SIZE);
  });

  exploreBtnEl?.addEventListener('click', () => callbacks.onOpenExplore?.());
  locateBtnEl?.addEventListener('click', () => callbacks.onLocateMe?.());
  randomTrainBtnEl?.addEventListener('click', () => callbacks.onRandomTrain?.());
  newsBtnEl?.addEventListener('click', () => callbacks.onOpenNews());
  routeBtnEl?.addEventListener('click', () => callbacks.onOpenRoute());
  resetViewBtnEl?.addEventListener('click', () => callbacks.onResetView());
  shareBtnEl?.addEventListener('click', () => callbacks.onShare());
  rideHornBtnEl?.addEventListener('click', () => callbacks.onRideHorn?.());
  rideExitBtnEl?.addEventListener('click', () => callbacks.onExitRide?.());
  compassEl?.addEventListener('click', () => callbacks.onResetNorth?.());

  for (const btn of cameraPresetBtns) {
    btn.addEventListener('click', () => {
      const presetId = btn.dataset.camPreset as CameraPreset['id'] | undefined;
      if (!presetId) return;
      setActivePreset(presetId);
      callbacks.onSelectCameraPreset?.(presetId);
    });
  }

  // --- Search (landmarks + stations + trains) ---
  const stationEntries = Object.values(stations);
  const trainEntries = Object.values(trains);
  let currentMatches: SearchMatch[] = [];
  let activeSearchIdx = -1;

  function runSearch(rawQuery: string): SearchMatch[] {
    const q = rawQuery.trim().toLowerCase();
    if (!q) return [];
    const qTrain = q.replace(/^(?:ka|train)\s+/, '').trim();
    const matches: SearchMatch[] = [];

    for (const lm of LANDMARKS) {
      const nameScore = scoreMatch(lm.name, q);
      let kwScore = 0;
      for (const kw of lm.keywords) {
        const s = scoreMatch(kw, q);
        if (s > kwScore) kwScore = s;
      }
      const descMatch =
        lm.descId.toLowerCase().includes(q) || lm.descEn.toLowerCase().includes(q) ? 40 : 0;
      const best = Math.max(nameScore, kwScore, descMatch);
      if (best > 0) {
        const stName = stations[lm.stationId]?.name ?? lm.stationId;
        matches.push({
          kind: 'landmark',
          id: lm.id,
          stationId: lm.stationId,
          icon: lm.icon,
          title: lm.name,
          sub: `→ ${tr(currentLang, 'Stasiun', 'Station')} ${stName}`,
          code: lm.stationId,
          score: best + (nameScore > 0 || kwScore >= 65 ? 12 : 0),
        });
      }
    }

    for (const st of stationEntries) {
      const codeScore = scoreMatch(st.id, q);
      const nameScore = scoreMatch(st.name, q);
      const aliasScore = bestTermScore(STATION_SEARCH_ALIASES[st.id] ?? [], q);
      const lineTerms = st.lines.flatMap((l) => [
        lines[l]?.label ?? l,
        ...(LINE_SEARCH_ALIASES[l] ?? []),
      ]);
      const lineScore = bestTermScore(lineTerms, q);
      const best = Math.max(
        codeScore > 0 ? codeScore + 8 : 0,
        nameScore,
        aliasScore > 0 ? Math.max(1, aliasScore - 2) : 0,
        lineScore > 0 ? Math.max(1, lineScore - 15) : 0,
      );
      if (best > 0) {
        const lineLabels = st.lines.map((l) => lines[l]?.label ?? l).join(' · ');
        const closedMsg =
          currentLang === 'en'
            ? 'Closed — redirected to nearby interchange'
            : st.closed;
        const sub = st.closed
          ? `${tr(currentLang, 'Tutup', 'Closed')}: ${closedMsg}`
          : lineLabels;
        matches.push({
          kind: 'station',
          id: st.id,
          title: st.name,
          sub,
          code: st.id,
          score: best,
        });
      }
    }

    for (const trn of trainEntries) {
      const idScore = Math.max(scoreMatch(trn.id, qTrain), scoreMatch(`ka ${trn.id}`, q));
      const routeText = [trn.origin, trn.dest].filter(Boolean).join(' → ');
      const routeScore = routeText ? scoreMatch(routeText, q) : 0;
      const lineTerms = [
        lines[trn.line]?.label ?? trn.line,
        ...(LINE_SEARCH_ALIASES[trn.line] ?? []),
      ];
      const lineScore = bestTermScore(lineTerms, q);
      const best = Math.max(
        idScore,
        routeScore > 0 ? routeScore - 5 : 0,
        lineScore > 0 ? Math.max(1, lineScore - 18) : 0,
      );
      if (best > 0) {
        const lineLabel = lines[trn.line]?.label ?? trn.line;
        const trainCode = tr(currentLang, 'KA', 'TR');
        const trainPrefix = tr(currentLang, 'KA', 'Train');
        matches.push({
          kind: 'train',
          id: trn.id,
          title: `${trainPrefix} ${trn.id}`,
          sub: routeText ? `${lineLabel} · ${routeText}` : lineLabel,
          code: trainCode,
          score: best,
        });
      }
    }

    matches.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
    return matches.slice(0, MAX_SEARCH_RESULTS);
  }

  function closeSearchResults(): void {
    currentMatches = [];
    activeSearchIdx = -1;
    if (searchResultsEl) {
      searchResultsEl.classList.remove('open');
      searchResultsEl.replaceChildren();
    }
    searchInputEl?.setAttribute('aria-expanded', 'false');
    searchInputEl?.removeAttribute('aria-activedescendant');
  }

  function updateSearchHighlight(): void {
    if (!searchResultsEl || !searchInputEl) return;
    const items = searchResultsEl.querySelectorAll<HTMLButtonElement>('.search-item');
    items.forEach((el, idx) => {
      const isActive = idx === activeSearchIdx;
      el.classList.toggle('active', isActive);
      el.setAttribute('aria-selected', String(isActive));
      if (isActive) {
        el.scrollIntoView({ block: 'nearest' });
        searchInputEl.setAttribute('aria-activedescendant', el.id);
      }
    });
    if (activeSearchIdx < 0) {
      searchInputEl.removeAttribute('aria-activedescendant');
    }
  }

  function pickSearchMatch(match: SearchMatch): void {
    closeSearchResults();
    if (window.innerWidth <= 640) {
      collapseHud();
    }
    if (searchInputEl) {
      searchInputEl.value = match.title;
    }
    if (match.kind === 'landmark') {
      const stId = match.stationId ?? match.code;
      if (callbacks.onSelectLandmark) {
        callbacks.onSelectLandmark(match.id, stId);
      } else {
        callbacks.onSelectStation(stId);
      }
    } else if (match.kind === 'station') {
      callbacks.onSelectStation(match.id);
    } else {
      callbacks.onSelectTrain(match.id);
    }
    if (searchInputEl && document.activeElement === searchInputEl) {
      searchInputEl.blur();
    }
  }

  function renderSearchResults(matches: SearchMatch[]): void {
    currentMatches = matches;
    activeSearchIdx = matches.length > 0 ? 0 : -1;
    if (!searchResultsEl || !searchInputEl) return;

    searchResultsEl.replaceChildren();
    if (matches.length === 0) {
      if (searchInputEl.value.trim().length > 0) {
        const empty = document.createElement('div');
        empty.className = 'search-empty';
        empty.setAttribute('role', 'status');
        empty.textContent = tr(currentLang, 'Tidak ada hasil ditemukan', 'No matching results');
        searchResultsEl.appendChild(empty);
        searchResultsEl.classList.add('open');
        searchInputEl.setAttribute('aria-expanded', 'true');
        searchInputEl.removeAttribute('aria-activedescendant');
      } else {
        searchResultsEl.classList.remove('open');
        searchInputEl.setAttribute('aria-expanded', 'false');
        searchInputEl.removeAttribute('aria-activedescendant');
      }
      return;
    }

    matches.forEach((match, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.tabIndex = -1;
      btn.className = idx === activeSearchIdx ? 'search-item active' : 'search-item';
      btn.id = `search-opt-${idx}`;
      btn.setAttribute('role', 'option');
      btn.setAttribute('aria-selected', String(idx === activeSearchIdx));

      const main = document.createElement('span');
      main.className = 'search-main';

      const title = document.createElement('span');
      title.className = 'search-title';
      if (match.icon) {
        title.innerHTML = `${iconSvg(match.icon)} <span>${esc(match.title)}</span>`;
      } else {
        title.textContent = match.title;
      }
      main.appendChild(title);

      if (match.sub) {
        const sub = document.createElement('span');
        sub.className = 'search-sub';
        sub.textContent = match.sub;
        main.appendChild(sub);
      }

      const code = document.createElement('span');
      code.className = 'search-code';
      code.textContent = match.code;

      btn.append(main, code);
      btn.addEventListener('click', () => pickSearchMatch(match));
      searchResultsEl.appendChild(btn);
    });

    searchResultsEl.classList.add('open');
    searchInputEl.setAttribute('aria-expanded', 'true');
    if (activeSearchIdx >= 0) {
      searchInputEl.setAttribute('aria-activedescendant', `search-opt-${activeSearchIdx}`);
    }
  }

  if (searchInputEl) {
    searchInputEl.addEventListener('input', () => {
      renderSearchResults(runSearch(searchInputEl.value));
    });

    searchInputEl.addEventListener('focus', () => {
      if (searchInputEl.value.trim()) {
        renderSearchResults(runSearch(searchInputEl.value));
      }
    });

    searchInputEl.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') {
        if (currentMatches.length === 0 && searchInputEl.value.trim()) {
          renderSearchResults(runSearch(searchInputEl.value));
        }
        if (currentMatches.length > 0) {
          e.preventDefault();
          activeSearchIdx = (activeSearchIdx + 1) % currentMatches.length;
          updateSearchHighlight();
        }
      } else if (e.key === 'ArrowUp') {
        if (currentMatches.length > 0) {
          e.preventDefault();
          activeSearchIdx = activeSearchIdx <= 0 ? currentMatches.length - 1 : activeSearchIdx - 1;
          updateSearchHighlight();
        }
      } else if (e.key === 'Enter') {
        const chosen = currentMatches[activeSearchIdx >= 0 ? activeSearchIdx : 0];
        if (chosen) {
          e.preventDefault();
          pickSearchMatch(chosen);
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (currentMatches.length > 0 || searchResultsEl?.classList.contains('open')) {
          closeSearchResults();
        }
        searchInputEl.blur();
      }
    });
  }

  searchWrapEl?.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeSearchResults();
      searchInputEl?.blur();
    }
  });
  searchWrapEl?.addEventListener('focusout', (e) => {
    const next = e.relatedTarget as Node | null;
    if (!next || !searchWrapEl.contains(next)) {
      closeSearchResults();
    }
  });

  document.addEventListener('click', (e) => {
    const target = e.target as Node | null;
    if (searchWrapEl && !searchWrapEl.contains(target)) {
      closeSearchResults();
    }
    if (
      layersPopoverEl?.classList.contains('open') &&
      !layersPopoverEl.contains(target) &&
      !layersBtnEl?.contains(target)
    ) {
      setLayersOpen(false);
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && layersPopoverEl?.classList.contains('open')) {
      e.preventDefault();
      e.stopPropagation();
      setLayersOpen(false);
      layersBtnEl?.focus();
    }
  });

  // --- Playback controls ---
  let isPaused = false;
  let isScrubbing = false;

  function syncSpeedButtons(speed: number): void {
    for (const btn of speedBtns) {
      const btnSpeed = Number(btn.dataset.speed);
      const isActive = btnSpeed === speed;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
    }
  }

  function setActiveTimePreset(preset: string | null): void {
    for (const btn of presetBtns) {
      const isActive = preset !== null && btn.dataset.preset === preset;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
    }
  }

  function syncPauseButton(paused: boolean): void {
    isPaused = paused;
    if (!playPauseBtnEl) return;
    playPauseBtnEl.innerHTML = iconSvg(paused ? 'play' : 'pause');
    playPauseBtnEl.setAttribute('aria-pressed', String(paused));
    playPauseBtnEl.setAttribute(
      'aria-label',
      paused
        ? tr(currentLang, 'Lanjutkan simulasi', 'Resume simulation')
        : tr(currentLang, 'Jeda simulasi', 'Pause simulation'),
    );
  }

  syncSpeedButtons(initialSpeed);
  syncPauseButton(false);

  playPauseBtnEl?.addEventListener('click', () => {
    const next = !isPaused;
    syncPauseButton(next);
    if (next) setActiveTimePreset(null);
    callbacks.onSetPaused(next);
  });

  for (const btn of speedBtns) {
    btn.addEventListener('click', () => {
      const speed = Number(btn.dataset.speed);
      if (!Number.isFinite(speed) || speed <= 0) return;
      syncSpeedButtons(speed);
      if (speed !== 1) setActiveTimePreset(null);
      callbacks.onSetSpeed(speed);
    });
  }

  for (const btn of presetBtns) {
    btn.addEventListener('click', () => {
      const preset = btn.dataset.preset;
      if (!preset) return;
      setActiveTimePreset(preset);
      if (preset === 'live') {
        callbacks.onJumpLive();
        return;
      }
      const mins = Number(preset);
      if (Number.isFinite(mins)) {
        if (timeSliderEl) {
          timeSliderEl.value = String(clamp(Math.round(mins), SLIDER_MIN, SLIDER_MAX));
        }
        callbacks.onSeekMinutes(mins);
      }
    });
  }

  if (timeSliderEl) {
    timeSliderEl.addEventListener('pointerdown', () => {
      isScrubbing = true;
    });
    const endScrub = () => {
      isScrubbing = false;
    };
    window.addEventListener('pointerup', endScrub);
    window.addEventListener('pointercancel', endScrub);

    timeSliderEl.addEventListener('input', () => {
      isScrubbing = true;
      setActiveTimePreset(null);
      const mins = Number(timeSliderEl.value);
      if (Number.isFinite(mins)) {
        const wib = formatWib(mins);
        timeSliderEl.setAttribute('aria-valuetext', wib);
        if (clockEl) clockEl.textContent = wib;
        callbacks.onSeekMinutes(mins);
      }
    });

    timeSliderEl.addEventListener('change', () => {
      isScrubbing = false;
      const mins = Number(timeSliderEl.value);
      if (Number.isFinite(mins)) {
        callbacks.onSeekMinutes(mins);
      }
    });

    timeSliderEl.addEventListener('blur', () => {
      isScrubbing = false;
    });
  }

  // --- Toast timer ---
  let toastTimer: ReturnType<typeof setTimeout> | null = null;

  return {
    updateClock(simMinutes: number, paused: boolean, speed: number): void {
      if (clockEl) {
        clockEl.textContent = formatWib(simMinutes);
      }
      syncPauseButton(paused);
      syncSpeedButtons(speed);
      if (timeSliderEl && !isScrubbing) {
        const wrapped = ((Math.floor(simMinutes) % 1440) + 1440) % 1440;
        timeSliderEl.value = String(clamp(wrapped, SLIDER_MIN, SLIDER_MAX));
        timeSliderEl.setAttribute('aria-valuetext', formatWib(wrapped));
      }
    },

    updateActiveCounts(counts: Record<string, number>, total: number): void {
      lastActiveCounts = { ...counts };
      lastActiveTotal = total;
      hasActiveCounts = true;
      renderActiveCounts(counts, total);
    },

    updateWeather(text: string, icon?: IconName): void {
      if (!weatherEl) return;
      if (icon) {
        weatherEl.innerHTML = `${iconSvg(icon, 'mi-weather')} <span>${esc(text)}</span>`;
      } else {
        weatherEl.textContent = text;
      }
    },

    updateCrowd(status: CrowdStatus, lang: Lang): void {
      if (!crowdPillEl) return;
      crowdPillEl.hidden = false;
      const label = lang === 'en' ? status.labelEn : status.labelId;
      crowdPillEl.innerHTML = `<span class="status-dot" style="background:${esc(status.color)}" aria-hidden="true"></span><span class="crowd-label">${esc(label)}</span>`;
      crowdPillEl.title = lang === 'en' ? status.tipEn : status.tipId;
    },

    updateCommutePrefs,
    setSoundMuted,
    setLang,
    setZenMode,
    setRideBanner,
    setActivePreset,
    setTimePreset: setActiveTimePreset,
    setActiveLine,
    updateCompass,
    setLayerSettings,
    setTrainSize,
    collapseHud,
    closePopovers,

    showTooltip(html: string | null, x = 0, y = 0): void {
      if (!tooltipEl) return;
      if (!html) {
        tooltipEl.classList.remove('visible');
        tooltipEl.setAttribute('aria-hidden', 'true');
        return;
      }
      tooltipEl.innerHTML = html;
      tooltipEl.classList.add('visible');
      tooltipEl.setAttribute('aria-hidden', 'false');

      const margin = 8;
      const offset = 14;
      const rect = tooltipEl.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;

      let left = x + offset;
      let top = y + offset;
      if (left + rect.width + margin > vw) {
        left = x - rect.width - offset;
      }
      if (top + rect.height + margin > vh) {
        top = y - rect.height - offset;
      }
      left = clamp(left, margin, Math.max(margin, vw - rect.width - margin));
      top = clamp(top, margin, Math.max(margin, vh - rect.height - margin));

      tooltipEl.style.left = `${Math.round(left)}px`;
      tooltipEl.style.top = `${Math.round(top)}px`;
    },

    showToast(msg: string, icon?: IconName): void {
      if (!toastEl) return;
      if (icon) {
        toastEl.innerHTML = `${iconSvg(icon, 'mi-toast')} <span>${esc(msg)}</span>`;
      } else {
        toastEl.textContent = msg;
      }
      toastEl.classList.add('visible');
      toastEl.setAttribute('aria-hidden', 'false');
      if (toastTimer !== null) clearTimeout(toastTimer);
      toastTimer = setTimeout(() => {
        toastEl.classList.remove('visible');
        toastEl.setAttribute('aria-hidden', 'true');
        toastTimer = null;
      }, 2600);
    },

    updateLoading(percent: number, stage: string, sub?: string): void {
      const barFill = document.getElementById('loading-bar-fill');
      const textEl = document.getElementById('loading-text') ?? document.getElementById('loading-stage');
      const subEl = document.getElementById('loading-sub');
      if (barFill) barFill.style.transform = `scaleX(${Math.min(100, Math.max(0, percent)) / 100})`;
      if (textEl) textEl.textContent = stage;
      if (subEl && sub) subEl.textContent = sub;
    },

    hideLoading(): void {
      document.body.classList.add('app-ready');
      if (!loadingEl) return;
      loadingEl.classList.add('hidden');
      loadingEl.setAttribute('aria-hidden', 'true');
      setTimeout(() => {
        loadingEl.style.display = 'none';
      }, 450);
    },

    focusSearch(): void {
      if (!searchInputEl) return;
      searchInputEl.focus();
      searchInputEl.select();
    },
  };
}
