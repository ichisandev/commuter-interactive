import {
  estimateKrlFare,
  getCrowdStatus,
  LINE_ALIASES,
  loadCommutePrefs,
  setHomeStation,
  setOfficeStation,
  STATION_INTERMODAL,
  tr,
  type CommutePrefs,
  type Lang,
} from './commuter-extras';
import { iconSvg, type IconName } from './icons';
import { LANDMARKS } from './landmarks';
import {
  findNextDepartureForLeg,
  findRoute,
  getUpcomingDepartures,
  type RouteLine,
  type RoutePlan,
  type RouteStation,
  type RouteTrain,
} from './routing';

export interface Poi {
  name: string;
  kind: string;
  dist_m: number;
}

export interface PanelNews {
  title: string;
  url: string;
  date?: string | null;
  summary?: string;
  kind?: string;
}

export interface PanelStation {
  id?: string;
  name: string;
  lat?: number;
  lon?: number;
  lines?: string[];
  tenants?: Poi[];
  facilities?: Poi[];
  news?: PanelNews[];
  closed?: string;
}

export interface PanelLine {
  label: string;
  color: string;
  stations?: string[];
  segments?: string[][];
}

export interface TrainInfo {
  id: string;
  line: string;
  route: string;
  origin?: string;
  dest?: string;
  cars?: number;
  stops: { st: string; min: number }[];
}

export interface PanelCallbacks {
  onClose?: () => void;
  onSelectStation?: (id: string) => void;
  onSelectTrain?: (id: string) => void;
  onToggleFollow?: (follow: boolean) => void;
  onToggleRide?: () => void;
  onPlayHorn?: () => void;
  onPlanRoute?: (fromId: string, toId: string, plan?: RoutePlan | null) => void;
  onEnterRouteView?: () => void;
  onClearRoute?: () => void;
  onPrefsChanged?: (prefs: CommutePrefs) => void;
  getLang?: () => Lang;
  getSimMinutes?: () => number;
}

const HEX_COLOR_RE = /^#[0-9a-f]{3,8}$/i;
function safeColor(color?: string, fallback = '#8A8D91'): string {
  return color && HEX_COLOR_RE.test(color.trim()) ? color.trim() : fallback;
}

const INITIAL_POI_CAP = 6;

const HUB_TRANSFER_TIPS: Record<string, [string, string]> = {
  MRI: [
    'Transit 2 tingkat: Bogor Line di peron atas (Lt. 2), Cikarang Line di peron bawah (Lt. Dasar).',
    '2-level hub: Bogor Line on upper platform (L2), Cikarang Line on ground platform.',
  ],
  THB: [
    'Perhatikan papan arah peron: Rangkasbitung Line vs Cikarang Loop.',
    'Check platform signs carefully: Rangkasbitung Line vs Cikarang Loop.',
  ],
  DU: [
    'Ikuti penunjuk arah untuk pindah peron antara Tangerang Line, Bandara, dan Cikarang Loop.',
    'Follow signs to switch platforms between Tangerang Line, Airport Rail, and Cikarang Loop.',
  ],
  KPB: [
    'Perhatikan jalur atas dan bawah antara Cikarang Loop dan Tanjung Priok Line.',
    'Watch upper/lower tracks between Cikarang Loop and Tanjung Priok Line.',
  ],
};

const POI_KIND_LABELS: Record<string, { icon: IconName; id: string; en: string }> = {
  convenience: { icon: 'store', id: 'Minimarket', en: 'Convenience' },
  supermarket: { icon: 'cart', id: 'Supermarket', en: 'Supermarket' },
  kiosk: { icon: 'store', id: 'Kios', en: 'Kiosk' },
  cafe: { icon: 'coffee', id: 'Kafe', en: 'Cafe' },
  restaurant: { icon: 'restaurant', id: 'Restoran', en: 'Restaurant' },
  fast_food: { icon: 'fastFood', id: 'Cepat Saji', en: 'Fast Food' },
  bakery: { icon: 'bakery', id: 'Roti', en: 'Bakery' },
  atm: { icon: 'atm', id: 'ATM', en: 'ATM' },
  bank: { icon: 'bank', id: 'Bank', en: 'Bank' },
  toilets: { icon: 'toilets', id: 'Toilet', en: 'Toilets' },
  pharmacy: { icon: 'pharmacy', id: 'Apotek', en: 'Pharmacy' },
  place_of_worship: { icon: 'mosque', id: 'Ibadah', en: 'Worship' },
  parking: { icon: 'parking', id: 'Parkir', en: 'Parking' },
};

function formatClosedNote(stationId: string, closed: string, lang: Lang): string {
  if (lang === 'en' && (stationId === 'KAT' || /ditutup\s*1\s*sep\s*2026/i.test(closed))) {
    return 'Closed Sep 1, 2026 — diverted to Sudirman Baru (BNI City)';
  }
  return closed;
}

function renderIntermodalHtml(stationId: string, lang: Lang): string {
  const info = STATION_INTERMODAL[stationId];
  if (!info || info.badges.length === 0) return '';
  const badgesHtml = info.badges
    .map((b) => {
      const label = tr(lang, b.labelId, b.labelEn);
      return `<span class="intermodal-badge"><span class="intermodal-dot intermodal-dot--${esc(b.type)}" aria-hidden="true"></span>${esc(label)}</span>`;
    })
    .join('');
  const note =
    info.noteId || info.noteEn
      ? tr(lang, info.noteId ?? '', info.noteEn ?? info.noteId ?? '')
      : '';
  const noteHtml = note ? `<p class="intermodal-note">${esc(note)}</p>` : '';
  return (
    `<section class="panel-section intermodal-section">` +
    `<h3>${esc(tr(lang, 'Integrasi Antarmoda', 'Intermodal Connections'))}</h3>` +
    `<div class="intermodal-badges">${badgesHtml}</div>` +
    noteHtml +
    `</section>`
  );
}

function esc(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeHref(url: string): string | null {
  return /^https?:\/\//i.test(url) ? url : null;
}

function fmtTime(min: number): string {
  const m = ((min % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(Math.floor(m % 60)).padStart(2, '0')}`;
}

function formatPoiKindHtml(kind: string, lang: Lang): string {
  const mapped = POI_KIND_LABELS[kind];
  if (mapped) {
    const label = lang === 'en' ? mapped.en : mapped.id;
    return `${iconSvg(mapped.icon)} ${esc(label)}`;
  }
  const fallbackLabel = kind
    .replace(/_/g, ' ')
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
  return `${iconSvg('pin')} ${esc(fallbackLabel)}`;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

type PanelView =
  | { type: 'none' }
  | { type: 'station'; stationId: string }
  | { type: 'train'; trainId: string; following: boolean; riding: boolean }
  | { type: 'news' }
  | { type: 'route'; fromId: string | null; toId: string | null }
  | { type: 'explore' };

export function computeTrainProgressForStops(
  rawStops: { st: string; min: number }[],
  simMinutes: number,
  l: Lang,
): { nextIdx: number; text: string; pct: number } {
  if (rawStops.length === 0) {
    return { nextIdx: -1, text: '', pct: 0 };
  }
  // Normalize stops sequentially for midnight wraparound (matching trains.ts)
  const stops: { st: string; min: number }[] = [{ ...rawStops[0]! }];
  let offset = 0;
  for (let i = 1; i < rawStops.length; i++) {
    const prev = stops[i - 1]!;
    const cur = rawStops[i]!;
    let mVal = cur.min + offset;
    if (mVal < prev.min - 720) {
      offset += 1440;
      mVal += 1440;
    }
    stops.push({ st: cur.st, min: mVal });
  }

  const totalStops = stops.length;
  const firstMin = stops[0]!.min;
  const lastMin = stops[totalStops - 1]!.min;
  const base = ((simMinutes % 1440) + 1440) % 1440;

  // Pass 1: check if train is actively running across [base - 1440, base, base + 1440]
  for (const t of [base - 1440, base, base + 1440]) {
    if (t >= firstMin - 0.4 && t <= lastMin + 0.4) {
      const nextIdx = stops.findIndex((s) => s.min >= t - 0.4);
      const currentIdx = nextIdx < 0 ? totalStops : Math.max(1, nextIdx);
      const etaMin = Math.max(0, Math.round(lastMin - t));
      const span = Math.max(1, lastMin - firstMin);
      const pct = Math.min(100, Math.max(0, ((t - firstMin) / span) * 100));
      return {
        nextIdx,
        text: tr(
          l,
          `Stasiun ${currentIdx} / ${totalStops} · ETA tujuan ${etaMin} mnt`,
          `Station ${currentIdx} / ${totalStops} · ETA ${etaMin} min`,
        ),
        pct,
      };
    }
  }

  // Pass 2: inactive — recently arrived vs waiting for departure
  const sinceLast = (((base - lastMin) % 1440) + 1440) % 1440;
  if (sinceLast <= 120) {
    return {
      nextIdx: -1,
      text: tr(
        l,
        `Stasiun ${totalStops} / ${totalStops} · Tiba di tujuan`,
        `Station ${totalStops} / ${totalStops} · Arrived`,
      ),
      pct: 100,
    };
  }

  const waitMin = Math.round((((firstMin - base) % 1440) + 1440) % 1440);
  return {
    nextIdx: 0,
    text: tr(
      l,
      `Belum berangkat · Berangkat dlm ${waitMin} mnt`,
      `Not yet departed · Departs in ${waitMin} min`,
    ),
    pct: 0,
  };
}

export function createPanel(
  stations: Record<string, PanelStation>,
  news: PanelNews[],
  lines: Record<string, PanelLine>,
  trains: Record<string, RouteTrain>,
  callbacks: PanelCallbacks = {},
): {
  showStation(stationId: string | null, simMinutes: number): void;
  showTrain(info: TrainInfo | null, simMinutes: number, following?: boolean, riding?: boolean): void;
  syncTrainMode(following: boolean, riding: boolean): void;
  updateTrainClock(info: TrainInfo, simMinutes: number): void;
  updateStationClock(stationId: string, simMinutes: number): void;
  updateRouteClock(simMinutes: number): void;
  showNews(): void;
  showRoutePlanner(fromId: string | null, toId: string | null, simMinutes: number): RoutePlan | null;
  showExplore(simMinutes: number): void;
  close(): void;
  isOpen(): boolean;
  isPanelOpen(): boolean;
} {
  const aside = document.createElement('aside');
  aside.id = 'panel';
  aside.setAttribute('role', 'region');
  aside.setAttribute('aria-label', 'Detail KRL');
  aside.setAttribute('aria-hidden', 'true');
  aside.inert = true;
  document.body.appendChild(aside);

  const routeStations: Record<string, RouteStation> = {};
  for (const [id, st] of Object.entries(stations)) {
    routeStations[id] = {
      id: st.id ?? id,
      name: st.name,
      lat: st.lat ?? 0,
      lon: st.lon ?? 0,
      lines: st.lines ?? [],
      ...(st.closed ? { closed: st.closed } : {}),
    };
  }

  const routeLines: Record<string, RouteLine> = {};
  for (const [id, line] of Object.entries(lines)) {
    routeLines[id] = {
      label: line.label,
      color: line.color,
      stations: line.stations ?? [],
      ...(line.segments ? { segments: line.segments } : {}),
    };
  }

  const stationNameSuffixes = new Map<string, string[]>();
  const allStationNames = Object.values(stations).map((s) => s.name.trim());
  for (const [id, st] of Object.entries(stations)) {
    const base = st.name.trim();
    const baseLower = base.toLowerCase();
    const suffixes: string[] = [];
    for (const other of allStationNames) {
      if (other.length > base.length && other.toLowerCase().startsWith(`${baseLower} `)) {
        const suffix = other.slice(base.length + 1).trim();
        if (suffix) suffixes.push(suffix);
      }
    }
    if (suffixes.length > 0) {
      stationNameSuffixes.set(id, suffixes);
    }
  }

  function buildStationRegex(id: string, name: string): RegExp {
    const trimmed = name.trim();
    const patterns = [escapeRegExp(trimmed)];
    if (id === 'BJD') {
      patterns.push('bojong\\s+gede');
    }
    const suffixes = stationNameSuffixes.get(id);
    const lookahead =
      suffixes && suffixes.length > 0
        ? `(?!\\s+(?:${suffixes.map(escapeRegExp).join('|')})\\b)`
        : '';
    return new RegExp(`\\b(?:${patterns.join('|')})\\b${lookahead}`, 'i');
  }

  const stationMatchers = Object.entries(stations)
    .filter(([, st]) => st.name.trim().length >= 3)
    .map(([id, st]) => ({
      id,
      name: st.name,
      regex: buildStationRegex(id, st.name),
    }));
  const stationMatcherById = new Map<string, RegExp>(stationMatchers.map((m) => [m.id, m.regex]));

  const sortedOpenStations = Object.entries(stations)
    .filter(([, st]) => !st.closed)
    .sort(([, a], [, b]) => a.name.localeCompare(b.name, 'id'));

  let currentView: PanelView = { type: 'none' };
  let lastSimMinutes = 0;
  let lastRouteFrom: string | null = null;
  let lastRouteTo: string | null = null;
  let lastPlan: RoutePlan | null = null;
  let lastRouteDepKey = '';
  let lastStationDepKey = '';

  const lang = (): Lang => callbacks.getLang?.() ?? 'id';
  const nowSim = (): number => callbacks.getSimMinutes?.() ?? lastSimMinutes;
  const stName = (code?: string): string => (code && stations[code]?.name) || code || '?';

  const lineBadgeHtml = (lineId: string): string => {
    const line = lines[lineId];
    const dotColor = safeColor(line?.color);
    return `<span class="line-badge"><span class="line-dot" style="background:${dotColor}" aria-hidden="true"></span>${esc(line?.label ?? lineId)}</span>`;
  };

  function renderPanelHeaderHtml(titleHtml: string, l: Lang, stationCode?: string): string {
    const titleBlock = stationCode
      ? `<div class="panel-title-wrap"><h2 class="panel-title">${titleHtml}</h2><span class="station-code">${esc(stationCode)}</span></div>`
      : `<h2 class="panel-title">${titleHtml}</h2>`;
    return (
      `<div class="panel-handle"></div>` +
      `<div class="panel-header panel-header--sticky">` +
      titleBlock +
      `<button type="button" id="panel-close" aria-label="${esc(tr(l, 'Tutup panel', 'Close panel'))}">${iconSvg('close')}</button>` +
      `</div>`
    );
  }

  let swipeState: {
    pointerId: number;
    startX: number;
    startY: number;
    startTime: number;
    lastDy: number;
    dragging: boolean;
  } | null = null;
  let springBackTimer: number | null = null;

  function clearSwipeStyles(): void {
    if (springBackTimer !== null) {
      window.clearTimeout(springBackTimer);
      springBackTimer = null;
    }
    aside.style.transform = '';
    aside.style.transition = '';
  }

  aside.addEventListener('pointerdown', (e) => {
    if (!isOpen()) return;
    // Only allow vertical swipe-to-dismiss in portrait mobile bottom-sheet layout
    // (landscape phones with max-height <= 500px render #panel as a side drawer).
    const isBottomSheet =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(max-width: 640px) and (min-height: 501px)').matches
        : window.innerWidth <= 640 && window.innerHeight > 500;
    if (!isBottomSheet) return;
    const target = e.target as HTMLElement | null;
    if (!target) return;
    if (target.closest('#panel-close, button, a, select, input')) return;
    const onHandle = Boolean(target.closest('.panel-handle'));
    const onHeaderTop = Boolean(target.closest('.panel-header')) && aside.scrollTop <= 0;
    if (!onHandle && !onHeaderTop) return;

    clearSwipeStyles();
    swipeState = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startTime: performance.now(),
      lastDy: 0,
      dragging: false,
    };
  });

  aside.addEventListener(
    'touchmove',
    (e) => {
      if (!swipeState) return;
      const touch = e.touches[0];
      if (!touch) return;
      const dy = touch.clientY - swipeState.startY;
      if (swipeState.dragging || dy > 4) {
        e.preventDefault();
      }
    },
    { passive: false },
  );

  aside.addEventListener('pointermove', (e) => {
    if (!swipeState || e.pointerId !== swipeState.pointerId) return;
    const dy = e.clientY - swipeState.startY;
    const dx = e.clientX - swipeState.startX;
    if (!swipeState.dragging) {
      if (dy < -6) {
        swipeState = null;
        return;
      }
      if (dy > 4 && Math.abs(dy) >= Math.abs(dx)) {
        swipeState.dragging = true;
        try {
          aside.setPointerCapture(e.pointerId);
        } catch {
          // Ignore if pointer capture is unsupported.
        }
      } else {
        return;
      }
    }
    const clampedDy = Math.max(0, dy);
    swipeState.lastDy = clampedDy;
    aside.style.transition = 'none';
    aside.style.transform = `translateY(${clampedDy}px)`;
  });

  function finishSwipe(e: PointerEvent, cancelled = false): void {
    if (!swipeState || e.pointerId !== swipeState.pointerId) return;
    const { dragging, lastDy, startTime, pointerId } = swipeState;
    swipeState = null;
    try {
      if (aside.hasPointerCapture?.(pointerId)) {
        aside.releasePointerCapture(pointerId);
      }
    } catch {
      // Ignore release errors.
    }
    if (!dragging) return;

    const elapsed = Math.max(1, performance.now() - startTime);
    const velocity = lastDy / elapsed;
    if (!cancelled && (lastDy > 72 || (lastDy > 24 && velocity > 0.45))) {
      clearSwipeStyles();
      close();
      return;
    }

    aside.style.transition = 'transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)';
    aside.style.transform = 'translateY(0)';
    springBackTimer = window.setTimeout(() => {
      springBackTimer = null;
      if (!swipeState) {
        aside.style.transform = '';
        aside.style.transition = '';
      }
    }, 240);
  }

  aside.addEventListener('pointerup', (e) => finishSwipe(e, false));
  aside.addEventListener('pointercancel', (e) => finishSwipe(e, true));

  aside.addEventListener('transitionend', (e) => {
    if (e.target === aside && !isOpen()) {
      aside.innerHTML = '';
    }
  });

  let lastTriggerEl: HTMLElement | null = null;

  function setVisible(visible: boolean): void {
    const wasOpen = aside.classList.contains('open');
    swipeState = null;
    clearSwipeStyles();
    if (visible && !wasOpen && document.activeElement instanceof HTMLElement && !aside.contains(document.activeElement)) {
      lastTriggerEl = document.activeElement;
    }
    aside.classList.toggle('open', visible);
    aside.setAttribute('aria-label', tr(lang(), 'Detail KRL', 'KRL Details'));
    aside.setAttribute('aria-hidden', String(!visible));
    aside.inert = !visible;
    document.body.classList.toggle('panel-open', visible);
    if (visible && !wasOpen) {
      aside.querySelector<HTMLElement>('#panel-close')?.focus({ preventScroll: true });
    }
    if (!visible) {
      currentView = { type: 'none' };
      if (wasOpen) {
        callbacks.onClose?.();
        if (lastTriggerEl && lastTriggerEl.isConnected) {
          lastTriggerEl.focus({ preventScroll: true });
        }
        lastTriggerEl = null;
      }
    }
  }

  function close(): void {
    setVisible(false);
  }

  function isOpen(): boolean {
    return aside.classList.contains('open');
  }

  function bindCloseButton(): void {
    aside.querySelector('#panel-close')?.addEventListener('click', () => close());
  }

  function stationLinesFor(stationId: string, st: PanelStation): string[] {
    if (st.closed) return [];
    if (st.lines && st.lines.length > 0) return st.lines;
    return Object.entries(lines)
      .filter(([, line]) => (line.stations ?? []).includes(stationId))
      .map(([id]) => id);
  }

  function renderCrowdBadgeHtml(simMinutes: number, lineKey?: string, idAttr?: string): string {
    const l = lang();
    const crowd = getCrowdStatus(simMinutes, lineKey);
    const label = tr(l, crowd.labelId, crowd.labelEn);
    const tip = tr(l, crowd.tipId, crowd.tipEn);
    const idPart = idAttr ? ` id="${esc(idAttr)}"` : '';
    return (
      `<div class="crowd-badge"${idPart}>` +
      `<span class="crowd-pill"><span class="status-dot" style="background:${esc(crowd.color)}" aria-hidden="true"></span><span class="crowd-label">${esc(label)}</span></span>` +
      `<span class="crowd-tip">${esc(tip)}</span>` +
      `</div>`
    );
  }

  function renderDeparturesHtml(stationId: string, st: PanelStation, simMinutes: number): string {
    const l = lang();
    if (st.closed) {
      return `<p class="empty-state">${esc(tr(l, 'Stasiun ditutup — tidak ada keberangkatan', 'Station closed — no departures'))}</p>`;
    }
    const deps = getUpcomingDepartures(stationId, trains, simMinutes, 8);
    if (deps.length === 0) {
      return `<p class="empty-state">${esc(tr(l, 'Tidak ada jadwal keberangkatan berikutnya', 'No upcoming departures scheduled'))}</p>`;
    }
    return (
      '<div class="departures-list">' +
      deps
        .map((d) => {
          const lineColor = lines[d.line]?.color ?? '#8A8D91';
          const isSoon = d.inMin < 1;
          const etaLabel = isSoon
            ? tr(l, 'Berangkat', 'Departing')
            : `${Math.round(d.inMin)} ${tr(l, 'mnt', 'min')}`;
          const etaClass = isSoon ? 'dep-eta soon' : 'dep-eta';
          const carsText = d.cars ? `SF${esc(d.cars)}` : 'SF?';
          return (
            `<button type="button" class="departure-row" data-train-id="${esc(d.trainId)}">` +
            `<span class="line-dot" style="background:${safeColor(lineColor)}"></span>` +
            `<span class="dep-main">` +
            `<span class="dep-dest">→ ${esc(stName(d.dest))}</span>` +
            `<span class="dep-meta">${esc(tr(l, 'KA', 'Train'))} ${esc(d.trainId)} · ${carsText}</span>` +
            `</span>` +
            `<span class="dep-right">` +
            `<span class="dep-time">${esc(fmtTime(d.min))}</span>` +
            `<span class="${etaClass}">${esc(etaLabel)}</span>` +
            `</span>` +
            `</button>`
          );
        })
        .join('') +
      '</div>'
    );
  }

  function renderPoiListHtml(items: Poi[], listId: string): string {
    const l = lang();
    if (items.length === 0) {
      return `<p class="empty-state">${esc(tr(l, 'Belum ada data terdekat', 'No nearby data available'))}</p>`;
    }
    const renderRows = (slice: Poi[], extra: boolean) =>
      slice
        .map(
          (it) =>
            `<li class="poi-item${extra ? ' poi-extra' : ''}"${extra ? ' hidden' : ''}>` +
            `<span class="poi-main"><span class="poi-name">${esc(it.name)}</span> ` +
            `<span class="poi-kind">${formatPoiKindHtml(it.kind, l)}</span></span>` +
            `<span class="poi-dist">${esc(Math.round(it.dist_m))} m</span>` +
            `</li>`,
        )
        .join('');

    const hasMore = items.length > INITIAL_POI_CAP;
    const initial = items.slice(0, INITIAL_POI_CAP);
    const rest = items.slice(INITIAL_POI_CAP);
    const moreLabel = tr(l, `Lihat semua (${items.length})`, `Show all (${items.length})`);
    return (
      `<ul class="poi-list" id="${esc(listId)}">` +
      renderRows(initial, false) +
      (hasMore ? renderRows(rest, true) : '') +
      `</ul>` +
      (hasMore
        ? `<button type="button" class="chip-btn poi-toggle" data-target="${esc(listId)}" data-total="${items.length}">${esc(moreLabel)}</button>`
        : '')
    );
  }

  function renderNewsItemHtml(n: PanelNews, includeTag: boolean, includeStationChips: boolean): string {
    const l = lang();
    const href = safeHref(n.url);
    const titleHtml = href
      ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(n.title)}</a>`
      : `<span>${esc(n.title)}</span>`;

    const isDelay = n.kind === 'delay';
    const tagHtml = includeTag
      ? `<span class="news-tag ${isDelay ? 'news-tag-delay' : 'news-tag-station'}">${esc(
          isDelay ? tr(l, 'Gangguan', 'Disruption') : tr(l, 'Stasiun', 'Station'),
        )}</span>`
      : '';

    let chipsHtml = '';
    if (includeStationChips) {
      const haystack = `${n.title ?? ''} ${n.summary ?? ''}`;
      const mentioned = stationMatchers.filter((m) => m.regex.test(haystack));
      if (mentioned.length > 0) {
        chipsHtml =
          '<div class="news-chips">' +
          mentioned
            .map(
              (m) =>
                `<button type="button" class="chip-btn station-chip" data-station-id="${esc(m.id)}">${esc(m.name)}</button>`,
            )
            .join('') +
          '</div>';
      }
    }

    return (
      `<li class="news-item">` +
      `<div class="news-head">${tagHtml}${n.date ? `<span class="news-date">${esc(n.date)}</span>` : ''}</div>` +
      `<div class="news-title">${titleHtml}</div>` +
      (n.summary ? `<p class="news-summary">${esc(n.summary)}</p>` : '') +
      chipsHtml +
      `</li>`
    );
  }

  function showStation(stationId: string | null, simMinutes: number): void {
    lastSimMinutes = simMinutes;
    if (stationId === null) {
      close();
      return;
    }
    const st = stations[stationId];
    if (!st) {
      close();
      return;
    }

    const l = lang();
    currentView = { type: 'station', stationId };
    const name = st.name ?? stationId;
    const lineIds = stationLinesFor(stationId, st);
    const badges = lineIds.map((id) => lineBadgeHtml(id)).join('');
    const closedNote = st.closed
      ? `<p class="closed-note">${iconSvg('blocked')} ${esc(formatClosedNote(stationId, st.closed, l))}</p>`
      : '';
    const intermodalHtml = renderIntermodalHtml(stationId, l);
    const crowdHtml = renderCrowdBadgeHtml(simMinutes, lineIds[0], 'station-crowd');

    const prefs = loadCommutePrefs();
    const isHome = prefs.homeId === stationId;
    const isOffice = prefs.officeId === stationId;

    const nearbyLandmarks = LANDMARKS.filter((lm) => lm.stationId === stationId);
    const landmarkHighlightHtml = nearbyLandmarks
      .map(
        (lm) =>
          `<div class="landmark-highlight">` +
          `<div class="landmark-highlight-head"><span class="landmark-highlight-emoji" aria-hidden="true">${iconSvg(lm.icon)}</span> <strong>${esc(lm.name)}</strong></div>` +
          `<p class="landmark-highlight-desc">${esc(tr(l, lm.descId, lm.descEn))}</p>` +
          `</div>`,
      )
      .join('');

    const canRouteHome = Boolean(prefs.homeId && prefs.homeId !== stationId && stations[prefs.homeId] && !stations[prefs.homeId]?.closed);
    const canRouteOffice = Boolean(prefs.officeId && prefs.officeId !== stationId && stations[prefs.officeId] && !stations[prefs.officeId]?.closed);

    const quickHomeBtn = canRouteHome
      ? `<button type="button" class="btn-pill btn-primary" id="btn-quick-home">${iconSvg('home')} ${esc(tr(l, 'Pulang ke Rumah', 'Route to Home'))}</button>`
      : '';
    const quickOfficeBtn = canRouteOffice
      ? `<button type="button" class="btn-pill btn-primary" id="btn-quick-office">${iconSvg('office')} ${esc(tr(l, 'Ke Kantor', 'Route to Office'))}</button>`
      : '';

    const homePinHtml = `${iconSvg('home')} ${esc(tr(l, 'Rumah', 'Home'))}${isHome ? ` ${iconSvg('check')}` : ''}`;
    const officePinHtml = `${iconSvg('office')} ${esc(tr(l, 'Kantor', 'Office'))}${isOffice ? ` ${iconSvg('check')}` : ''}`;

    const actionsHtml = st.closed
      ? ''
      : `<div class="panel-actions">` +
        `<button type="button" class="btn-pill btn-ghost" id="btn-route-from">${esc(tr(l, 'Rute dari sini', 'Route from here'))}</button>` +
        `<button type="button" class="btn-pill btn-ghost" id="btn-route-to">${esc(tr(l, 'Rute ke sini', 'Route to here'))}</button>` +
        `<button type="button" class="btn-pill ${isHome ? 'btn-primary' : 'btn-ghost'}" id="btn-pin-home">${homePinHtml}</button>` +
        `<button type="button" class="btn-pill ${isOffice ? 'btn-primary' : 'btn-ghost'}" id="btn-pin-office">${officePinHtml}</button>` +
        quickHomeBtn +
        quickOfficeBtn +
        `</div>`;

    const stationRegex = stationMatcherById.get(stationId) ?? buildStationRegex(stationId, name);
    const related = news.filter((n) => stationRegex.test(String(n.title ?? '')));
    const stationNews = [...new Map([...(st.news ?? []), ...related].map((n) => [n.url, n])).values()];
    const newsSection = stationNews.length
      ? `<ul class="news-list">${stationNews.map((n) => renderNewsItemHtml(n, false, false)).join('')}</ul>`
      : `<p class="empty-state">${esc(tr(l, 'Belum ada info gangguan untuk stasiun ini', 'No recent disruption news for this station'))}</p>`;

    aside.innerHTML =
      renderPanelHeaderHtml(esc(name), l, stationId) +
      `<div class="line-badges">${badges}</div>` +
      closedNote +
      intermodalHtml +
      landmarkHighlightHtml +
      crowdHtml +
      actionsHtml +
      `<section class="panel-section">` +
      `<h3>${esc(tr(l, 'Jadwal Berikutnya', 'Next Departures'))}</h3>` +
      `<div id="station-departures">${renderDeparturesHtml(stationId, st, simMinutes)}</div>` +
      `</section>` +
      `<section class="panel-section"><h3>${esc(tr(l, 'Tenant', 'Tenants'))}</h3>${renderPoiListHtml(st.tenants ?? [], 'poi-tenants')}</section>` +
      `<section class="panel-section"><h3>${esc(tr(l, 'Fasilitas', 'Facilities'))}</h3>${renderPoiListHtml(st.facilities ?? [], 'poi-facilities')}</section>` +
      `<section class="panel-section"><h3>${esc(tr(l, 'Berita & Info Delay', 'News & Delays'))}</h3>${newsSection}</section>`;

    bindCloseButton();

    aside.querySelector('#station-departures')?.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-train-id]');
      const trainId = btn?.dataset.trainId;
      if (trainId) callbacks.onSelectTrain?.(trainId);
    });

    aside.querySelector('#btn-route-from')?.addEventListener('click', () => {
      const nextTo = lastRouteTo && lastRouteTo !== stationId ? lastRouteTo : null;
      const plan = showRoutePlanner(stationId, nextTo, nowSim());
      if (nextTo) {
        callbacks.onPlanRoute?.(stationId, nextTo, plan);
      } else {
        callbacks.onEnterRouteView?.();
      }
    });

    aside.querySelector('#btn-route-to')?.addEventListener('click', () => {
      const nextFrom = lastRouteFrom && lastRouteFrom !== stationId ? lastRouteFrom : null;
      const plan = showRoutePlanner(nextFrom, stationId, nowSim());
      if (nextFrom) {
        callbacks.onPlanRoute?.(nextFrom, stationId, plan);
      } else {
        callbacks.onEnterRouteView?.();
      }
    });

    aside.querySelector('#btn-pin-home')?.addEventListener('click', () => {
      const next = setHomeStation(isHome ? null : stationId);
      callbacks.onPrefsChanged?.(next);
      const scroll = aside.scrollTop;
      showStation(stationId, nowSim());
      aside.scrollTop = scroll;
    });

    aside.querySelector('#btn-pin-office')?.addEventListener('click', () => {
      const next = setOfficeStation(isOffice ? null : stationId);
      callbacks.onPrefsChanged?.(next);
      const scroll = aside.scrollTop;
      showStation(stationId, nowSim());
      aside.scrollTop = scroll;
    });

    aside.querySelector('#btn-quick-home')?.addEventListener('click', () => {
      const latest = loadCommutePrefs();
      if (!latest.homeId || latest.homeId === stationId) return;
      const plan = showRoutePlanner(stationId, latest.homeId, nowSim());
      callbacks.onPlanRoute?.(stationId, latest.homeId, plan);
    });

    aside.querySelector('#btn-quick-office')?.addEventListener('click', () => {
      const latest = loadCommutePrefs();
      if (!latest.officeId || latest.officeId === stationId) return;
      const plan = showRoutePlanner(stationId, latest.officeId, nowSim());
      callbacks.onPlanRoute?.(stationId, latest.officeId, plan);
    });

    aside.querySelectorAll<HTMLButtonElement>('.poi-toggle').forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetId = btn.dataset.target;
        const list = targetId ? aside.querySelector(`#${CSS.escape(targetId)}`) : null;
        const extras = list ? Array.from(list.querySelectorAll<HTMLElement>('.poi-extra')) : [];
        if (extras.length === 0) return;
        const expanded = !extras[0]!.hidden;
        for (const item of extras) item.hidden = expanded;
        const curLang = lang();
        btn.textContent = expanded
          ? tr(curLang, `Lihat semua (${btn.dataset.total ?? ''})`, `Show all (${btn.dataset.total ?? ''})`)
          : tr(curLang, 'Tampilkan lebih sedikit', 'Show less');
      });
    });

    setVisible(true);
  }

  function updateStationClock(stationId: string, simMinutes: number): void {
    lastSimMinutes = simMinutes;
    if (!isOpen() || currentView.type !== 'station' || currentView.stationId !== stationId) return;
    const st = stations[stationId];
    const container = aside.querySelector('#station-departures');
    if (!st || !container) return;

    const l = lang();
    const deps = st.closed ? [] : getUpcomingDepartures(stationId, trains, simMinutes, 8);
    const depKey = st.closed
      ? 'closed'
      : `${l}|` + deps.map((d) => `${d.trainId}:${d.min}:${d.inMin < 1 ? 'soon' : Math.round(d.inMin)}`).join('|');
    if (depKey !== lastStationDepKey) {
      lastStationDepKey = depKey;
      const activeEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const focusedTrainId =
        activeEl && container.contains(activeEl)
          ? activeEl.closest<HTMLElement>('[data-train-id]')?.dataset.trainId ?? null
          : null;
      container.innerHTML = renderDeparturesHtml(stationId, st, simMinutes);
      if (focusedTrainId) {
        container
          .querySelector<HTMLElement>(`[data-train-id="${CSS.escape(focusedTrainId)}"]`)
          ?.focus({ preventScroll: true });
      }
    }

    const crowdEl = aside.querySelector('#station-crowd');
    if (crowdEl) {
      const lineIds = stationLinesFor(stationId, st);
      const crowd = getCrowdStatus(simMinutes, lineIds[0]);
      const dot = crowdEl.querySelector<HTMLElement>('.status-dot');
      const labelEl = crowdEl.querySelector<HTMLElement>('.crowd-label');
      const tip = crowdEl.querySelector<HTMLElement>('.crowd-tip');
      if (dot) dot.style.background = crowd.color;
      if (labelEl) labelEl.textContent = tr(l, crowd.labelId, crowd.labelEn);
      if (tip) {
        tip.textContent = tr(l, crowd.tipId, crowd.tipEn);
      }
    }
  }

  function computeTrainProgress(info: TrainInfo, simMinutes: number): {
    nextIdx: number;
    text: string;
    pct: number;
  } {
    return computeTrainProgressForStops(info.stops, simMinutes, lang());
  }

  const followBtnHtml = (curLang: Lang, active: boolean): string =>
    active
      ? `${esc(tr(curLang, 'Mengikuti', 'Following'))} ${iconSvg('check')}`
      : esc(tr(curLang, 'Ikuti', 'Follow'));
  const rideBtnHtml = (curLang: Lang, active: boolean): string =>
    active
      ? esc(tr(curLang, 'Keluar Kabin', 'Exit Cab'))
      : `${iconSvg('train')} ${esc(tr(curLang, 'Naik Kereta', 'Ride Train'))}`;

  function showTrain(info: TrainInfo | null, simMinutes: number, following = false, riding = false): void {
    lastSimMinutes = simMinutes;
    if (!info) {
      close();
      return;
    }

    const l = lang();
    let isFollowing = following;
    let isRiding = riding;
    currentView = { type: 'train', trainId: info.id, following: isFollowing, riding: isRiding };
    const progress = computeTrainProgress(info, simMinutes);

    const rows = info.stops
      .map((s, i) => {
        const past = progress.nextIdx < 0 || i < progress.nextIdx;
        const next = i === progress.nextIdx;
        const rowClass = past ? 'stop-row past' : next ? 'stop-row next' : 'stop-row';
        const statusText = past
          ? tr(l, 'lewat', 'passed')
          : next
            ? tr(l, 'berikutnya', 'next')
            : '';
        return (
          `<button type="button" class="${rowClass}" data-stop-idx="${i}" data-station-id="${esc(s.st)}">` +
          `<span class="stop-name">${esc(stName(s.st))}</span>` +
          `<span class="stop-time">${esc(fmtTime(s.min))}</span>` +
          `<span class="stop-status">${esc(statusText)}</span>` +
          `</button>`
        );
      })
      .join('');

    const carsCount = info.cars;
    const carsLabel = carsCount ?? '?';
    const formationTitle = carsCount
      ? tr(l, `Stamformasi ${carsCount} gerbong`, `${carsCount}-car trainset`)
      : tr(l, 'Stamformasi rangkaian', 'Trainset formation');
    const lineAlias = LINE_ALIASES[info.line]?.colorName;
    const aliasHtml = lineAlias ? ` · <span class="train-line-alias">${esc(lineAlias)}</span>` : '';

    aside.innerHTML =
      renderPanelHeaderHtml(esc(tr(l, `KA ${info.id}`, `Train ${info.id}`)), l) +
      `<div class="line-badges">${lineBadgeHtml(info.line)}</div>` +
      `<p class="train-route"><strong>${esc(stName(info.origin))} → ${esc(stName(info.dest))}</strong></p>` +
      `<p class="train-meta">` +
      `<span class="train-formation" title="${esc(formationTitle)}">${esc(carsLabel)} ${esc(tr(l, 'gerbong', 'cars'))} (SF${esc(carsLabel)})</span>` +
      `${aliasHtml}</p>` +
      renderCrowdBadgeHtml(simMinutes, info.line, 'train-crowd') +
      `<div class="panel-actions">` +
      `<button type="button" id="btn-follow-train" class="btn-pill ${isFollowing ? 'btn-primary' : 'btn-ghost'}">` +
      `${followBtnHtml(l, isFollowing)}` +
      `</button>` +
      `<button type="button" id="btn-ride-train" class="btn-pill ${isRiding ? 'btn-primary' : 'btn-ghost'}">` +
      `${rideBtnHtml(l, isRiding)}` +
      `</button>` +
      `<button type="button" id="btn-horn-train" class="btn-pill btn-ghost">${iconSvg('horn')} ${esc(tr(l, 'Klakson', 'Horn'))}</button>` +
      `</div>` +
      `<div class="progress-wrap">` +
      `<div class="progress-text">${esc(progress.text)}</div>` +
      `<div class="progress-bar"><div class="progress-fill" style="transform:scaleX(${(progress.pct / 100).toFixed(3)})"></div></div>` +
      `</div>` +
      `<section class="panel-section">` +
      `<h3>${esc(tr(l, 'Perkiraan Tiba', 'Estimated Arrivals'))}</h3>` +
      `<div class="stop-table">${rows}</div>` +
      `</section>` +
      `<p class="muted footnote">${esc(tr(
        l,
        'Jadwal GAPEKA, bukan posisi real-time. Nomor rangkaian (serial) tidak dipublikasikan KAI.',
        'GAPEKA timetable schedule, not real-time GPS. Consist serial numbers are not published by KAI.',
      ))}</p>`;

    bindCloseButton();

    const followBtn = aside.querySelector<HTMLButtonElement>('#btn-follow-train');
    followBtn?.addEventListener('click', () => {
      const currentlyFollowing =
        currentView.type === 'train' && currentView.trainId === info.id
          ? currentView.following
          : isFollowing;
      callbacks.onToggleFollow?.(!currentlyFollowing);
    });

    const rideBtn = aside.querySelector<HTMLButtonElement>('#btn-ride-train');
    rideBtn?.addEventListener('click', () => {
      callbacks.onToggleRide?.();
    });

    aside.querySelector('#btn-horn-train')?.addEventListener('click', () => {
      callbacks.onPlayHorn?.();
    });

    aside.querySelector('.stop-table')?.addEventListener('click', (e) => {
      const row = (e.target as HTMLElement).closest<HTMLElement>('[data-station-id]');
      const stId = row?.dataset.stationId;
      if (stId) callbacks.onSelectStation?.(stId);
    });

    setVisible(true);
  }

  function syncTrainMode(following: boolean, riding: boolean): void {
    if (!isOpen() || currentView.type !== 'train') return;
    currentView.following = following;
    currentView.riding = riding;
    const curLang = lang();
    const followBtn = aside.querySelector<HTMLButtonElement>('#btn-follow-train');
    if (followBtn) {
      followBtn.classList.toggle('btn-primary', following);
      followBtn.classList.toggle('btn-ghost', !following);
      followBtn.innerHTML = followBtnHtml(curLang, following);
    }
    const rideBtn = aside.querySelector<HTMLButtonElement>('#btn-ride-train');
    if (rideBtn) {
      rideBtn.classList.toggle('btn-primary', riding);
      rideBtn.classList.toggle('btn-ghost', !riding);
      rideBtn.innerHTML = rideBtnHtml(curLang, riding);
    }
  }

  function updateTrainClock(info: TrainInfo, simMinutes: number): void {
    lastSimMinutes = simMinutes;
    if (!isOpen() || currentView.type !== 'train' || currentView.trainId !== info.id) return;

    const l = lang();
    const crowdEl = aside.querySelector('#train-crowd');
    if (crowdEl) {
      const crowd = getCrowdStatus(simMinutes, info.line);
      const dot = crowdEl.querySelector<HTMLElement>('.status-dot');
      const labelEl = crowdEl.querySelector<HTMLElement>('.crowd-label');
      const tip = crowdEl.querySelector<HTMLElement>('.crowd-tip');
      if (dot) dot.style.background = crowd.color;
      if (labelEl) labelEl.textContent = tr(l, crowd.labelId, crowd.labelEn);
      if (tip) {
        tip.textContent = tr(l, crowd.tipId, crowd.tipEn);
      }
    }

    const progress = computeTrainProgress(info, simMinutes);
    const progressTextEl = aside.querySelector('.progress-text');
    const progressFillEl = aside.querySelector<HTMLElement>('.progress-fill');
    if (progressTextEl) progressTextEl.textContent = progress.text;
    if (progressFillEl) progressFillEl.style.transform = `scaleX(${(progress.pct / 100).toFixed(3)})`;

    const rows = aside.querySelectorAll<HTMLElement>('.stop-table .stop-row[data-stop-idx]');
    rows.forEach((row) => {
      const idx = Number(row.dataset.stopIdx);
      const past = progress.nextIdx < 0 || idx < progress.nextIdx;
      const next = idx === progress.nextIdx;
      row.classList.toggle('past', past);
      row.classList.toggle('next', next);
      const statusCell = row.querySelector('.stop-status');
      if (statusCell) {
        statusCell.textContent = past
          ? tr(l, 'lewat', 'passed')
          : next
            ? tr(l, 'berikutnya', 'next')
            : '';
      }
    });
  }

  function showNews(): void {
    const l = lang();
    currentView = { type: 'news' };
    const uniqueNews = [...new Map(news.map((n) => [n.url, n])).values()];
    const listHtml = uniqueNews.length
      ? `<ul class="news-list">${uniqueNews.map((n) => renderNewsItemHtml(n, true, true)).join('')}</ul>`
      : `<p class="empty-state">${esc(tr(l, 'Belum ada berita atau info gangguan KRL', 'No KRL news or disruption updates available'))}</p>`;

    aside.innerHTML =
      renderPanelHeaderHtml(esc(tr(l, 'Berita & Info KRL', 'KRL News & Updates')), l) +
      `<section class="panel-section">${listHtml}</section>`;

    bindCloseButton();

    aside.querySelector('.news-list')?.addEventListener('click', (e) => {
      const chip = (e.target as HTMLElement).closest<HTMLElement>('[data-station-id]');
      const stId = chip?.dataset.stationId;
      if (stId) callbacks.onSelectStation?.(stId);
    });

    setVisible(true);
  }

  function buildStationOptions(selectedId: string | null): string {
    const l = lang();
    const options = [`<option value="">${esc(tr(l, 'Pilih stasiun', 'Select station'))}</option>`];
    for (const [id, st] of sortedOpenStations) {
      const sel = id === selectedId ? ' selected' : '';
      options.push(`<option value="${esc(id)}"${sel}>${esc(st.name)} (${esc(id)})</option>`);
    }
    return options.join('');
  }

  function renderNextDepHtml(nd: RoutePlan['nextDeparture'], l: Lang): string {
    if (!nd) return '';
    const lineColor = lines[nd.line]?.color ?? '#8A8D91';
    const isSoon = nd.waitMin < 1;
    const waitText = isSoon
      ? tr(l, 'Berangkat', 'Departing')
      : `${tr(l, 'dlm', 'in')} ${nd.waitMin} ${tr(l, 'mnt', 'min')}`;
    return (
      `<button type="button" class="departure-row route-next-dep" data-train-id="${esc(nd.trainId)}">` +
      `<span class="line-dot" style="background:${safeColor(lineColor)}"></span>` +
      `<span class="dep-main">` +
      `<span class="dep-dest">${esc(tr(l, 'Kereta berikutnya:', 'Next train:'))} ${esc(tr(l, 'KA', 'Train'))} ${esc(nd.trainId)} → ${esc(stName(nd.dest))}</span>` +
      `<span class="dep-meta">${esc(tr(l, 'Berangkat', 'Departs'))} ${esc(fmtTime(nd.departMin))}</span>` +
      `</span>` +
      `<span class="dep-eta${isSoon ? ' soon' : ''}">${esc(waitText)}</span>` +
      `</button>`
    );
  }

  function renderPlanHtml(fromId: string | null, toId: string | null, plan: RoutePlan | null): string {
    const l = lang();
    if (!fromId || !toId) {
      return `<p class="empty-state">${esc(tr(l, 'Pilih stasiun asal dan tujuan untuk melihat rute', 'Choose origin and destination stations to view a route'))}</p>`;
    }
    if (fromId === toId) {
      return `<p class="empty-state">${esc(tr(l, 'Stasiun asal dan tujuan sama', 'Origin and destination are the same'))}</p>`;
    }
    if (!plan) {
      return `<p class="closed-note">${esc(tr(l, 'Rute tidak ditemukan di antara stasiun ini', 'No route found between these stations'))}</p>`;
    }

    const usesAirportLine = plan.legs.some((leg) => leg.line === 'bst');
    const fare = estimateKrlFare(plan.stationIds, routeStations, usesAirportLine, plan.legs);
    const kmText = l === 'en' ? `${fare.distanceKm} km` : `${String(fare.distanceKm).replace('.', ',')} km`;
    const fareNote = tr(l, fare.noteId, fare.noteEn);

    const transferSummary =
      plan.transfers.length === 0
        ? tr(l, 'Langsung (tanpa transit)', 'Direct (no transfers)')
        : tr(
            l,
            `${plan.transfers.length}× transit (${plan.transfers.map((id) => stName(id)).join(', ')})`,
            `${plan.transfers.length}× transfer (${plan.transfers.map((id) => stName(id)).join(', ')})`,
          );

    const steps: string[] = [];
    let stepNum = 1;
    plan.legs.forEach((leg, i) => {
      const lineLabel = lines[leg.line]?.label ?? leg.line;
      steps.push(
        `<li><strong>${stepNum++}.</strong> ${esc(tr(l, 'Naik', 'Board'))} ${esc(lineLabel)} ${esc(
          tr(l, 'arah', 'toward'),
        )} ${esc(stName(leg.to))} (${leg.stopsCount} ${esc(tr(l, 'stasiun', 'stops'))})</li>`,
      );
      if (i < plan.legs.length - 1) {
        const hubTip = HUB_TRANSFER_TIPS[leg.to];
        const hubTipHtml = hubTip
          ? `<div class="route-hub-tip">${iconSvg('tip')} ${esc(tr(l, hubTip[0], hubTip[1]))}</div>`
          : '';
        steps.push(
          `<li><strong>${stepNum++}.</strong> ${esc(tr(l, 'Transit di', 'Transfer at'))} ${esc(stName(leg.to))}${hubTipHtml}</li>`,
        );
      }
    });

    const nextDepHtml = renderNextDepHtml(plan.nextDeparture, l);

    const legsHtml = plan.legs
      .map((leg, i) => {
        const chips = leg.stations
          .map(
            (stId) =>
              `<button type="button" class="chip-btn station-chip" data-station-id="${esc(stId)}">${esc(stName(stId))}</button>`,
          )
          .join('');
        const transferBanner =
          i < plan.legs.length - 1
            ? `<div class="route-transfer">${iconSvg('swap')} ${esc(tr(l, 'Transit di', 'Transfer at'))} <strong>${esc(stName(leg.to))}</strong></div>`
            : '';
        return (
          `<div class="route-leg">` +
          `<div class="route-leg-head">${lineBadgeHtml(leg.line)}` +
          `<span class="route-leg-meta">${leg.stopsCount} ${esc(tr(l, 'stasiun', 'stops'))} · ~${leg.estMinutes} ${esc(tr(l, 'mnt', 'min'))}</span></div>` +
          `<div class="route-leg-title">${esc(stName(leg.from))} → ${esc(stName(leg.to))}</div>` +
          `<div class="news-chips route-chips">${chips}</div>` +
          `</div>` +
          transferBanner
        );
      })
      .join('');

    return (
      `<div class="route-summary">` +
      `<div class="route-summary-top">` +
      `<span class="route-total">${iconSvg('clock')} ~${plan.totalMinutes} ${esc(tr(l, 'menit', 'min'))}</span>` +
      `<span class="fare-pill">${esc(fare.formatted)} · ${esc(kmText)}</span>` +
      `</div>` +
      `<div class="route-transfers">${esc(transferSummary)}</div>` +
      `<div class="route-fare-note">${esc(fareNote)}</div>` +
      `<ol class="route-steps">${steps.join('')}</ol>` +
      `</div>` +
      nextDepHtml +
      `<div class="route-legs">${legsHtml}</div>`
    );
  }

  function showRoutePlanner(fromId: string | null, toId: string | null, simMinutes: number): RoutePlan | null {
    const l = lang();
    lastSimMinutes = simMinutes;
    lastRouteFrom = fromId;
    lastRouteTo = toId;
    currentView = { type: 'route', fromId, toId };

    const plan =
      fromId && toId
        ? findRoute(fromId, toId, routeStations, routeLines, trains, simMinutes)
        : null;
    lastPlan = plan;
    lastRouteDepKey = plan?.nextDeparture
      ? `${l}|${plan.nextDeparture.trainId}|${plan.nextDeparture.departMin}|${plan.nextDeparture.waitMin}`
      : 'none';

    aside.innerHTML =
      renderPanelHeaderHtml(esc(tr(l, 'Rencanakan Rute', 'Plan Route')), l) +
      `<div class="route-form">` +
      `<label class="route-field"><span>${esc(tr(l, 'Dari (Asal)', 'From (Origin)'))}</span>` +
      `<select id="route-from" class="route-select">${buildStationOptions(fromId)}</select></label>` +
      `<div class="route-swap-row">` +
      `<button type="button" id="route-swap" class="route-swap" aria-label="${esc(tr(l, 'Tukar asal dan tujuan', 'Swap origin and destination'))}">${iconSvg('swap')} ${esc(tr(l, 'Tukar', 'Swap'))}</button>` +
      `<button type="button" id="route-clear" class="btn-pill btn-ghost">${esc(tr(l, 'Hapus Rute', 'Clear Route'))}</button>` +
      `</div>` +
      `<label class="route-field"><span>${esc(tr(l, 'Ke (Tujuan)', 'To (Destination)'))}</span>` +
      `<select id="route-to" class="route-select">${buildStationOptions(toId)}</select></label>` +
      `</div>` +
      `<section class="panel-section" id="route-result">${renderPlanHtml(fromId, toId, plan)}</section>`;

    bindCloseButton();

    const fromSelect = aside.querySelector<HTMLSelectElement>('#route-from');
    const toSelect = aside.querySelector<HTMLSelectElement>('#route-to');

    const handleChange = () => {
      const nextFrom = fromSelect?.value || null;
      const nextTo = toSelect?.value || null;
      const nextPlan = showRoutePlanner(nextFrom, nextTo, nowSim());
      if (nextFrom && nextTo) {
        callbacks.onPlanRoute?.(nextFrom, nextTo, nextPlan);
      } else {
        callbacks.onClearRoute?.();
      }
    };

    fromSelect?.addEventListener('change', handleChange);
    toSelect?.addEventListener('change', handleChange);

    aside.querySelector('#route-swap')?.addEventListener('click', () => {
      const nextFrom = toSelect?.value || null;
      const nextTo = fromSelect?.value || null;
      const nextPlan = showRoutePlanner(nextFrom, nextTo, nowSim());
      if (nextFrom && nextTo) {
        callbacks.onPlanRoute?.(nextFrom, nextTo, nextPlan);
      }
    });

    aside.querySelector('#route-clear')?.addEventListener('click', () => {
      showRoutePlanner(null, null, nowSim());
      callbacks.onClearRoute?.();
    });

    aside.querySelector('#route-result')?.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      const trainBtn = target.closest<HTMLElement>('[data-train-id]');
      if (trainBtn?.dataset.trainId) {
        callbacks.onSelectTrain?.(trainBtn.dataset.trainId);
        return;
      }
      const stBtn = target.closest<HTMLElement>('[data-station-id]');
      if (stBtn?.dataset.stationId) {
        callbacks.onSelectStation?.(stBtn.dataset.stationId);
      }
    });

    setVisible(true);
    return plan;
  }

  function showExplore(simMinutes: number): void {
    const l = lang();
    lastSimMinutes = simMinutes;
    currentView = { type: 'explore' };

    const cardsHtml = LANDMARKS.map((lm) => {
      const st = stations[lm.stationId];
      const lineIds = st ? stationLinesFor(lm.stationId, st) : [];
      const badges = lineIds.map((id) => lineBadgeHtml(id)).join('');
      const desc = tr(l, lm.descId, lm.descEn);
      return (
        `<article class="landmark-card">` +
        `<div class="landmark-head">` +
        `<span class="landmark-emoji" aria-hidden="true">${iconSvg(lm.icon)}</span>` +
        `<div class="landmark-title-wrap">` +
        `<h3 class="landmark-name">${esc(lm.name)}</h3>` +
        `<div class="landmark-station">${iconSvg('train')} ${esc(stName(lm.stationId))} <span class="station-code">${esc(lm.stationId)}</span></div>` +
        `</div>` +
        `</div>` +
        `<div class="line-badges">${badges}</div>` +
        `<p class="landmark-desc">${esc(desc)}</p>` +
        `<div class="panel-actions">` +
        `<button type="button" class="btn-pill btn-ghost" data-explore-station="${esc(lm.stationId)}">${esc(tr(l, 'Lihat Stasiun', 'View Station'))}</button>` +
        `<button type="button" class="btn-pill btn-primary" data-explore-route="${esc(lm.stationId)}">${esc(tr(l, 'Rute ke sini', 'Route Here'))}</button>` +
        `</div>` +
        `</article>`
      );
    }).join('');

    aside.innerHTML =
      renderPanelHeaderHtml(esc(tr(l, 'Jelajah Wisata Jakarta', 'Explore Jakarta Landmarks')), l) +
      `<p class="muted">${esc(tr(
        l,
        'Destinasi populer di sepanjang jaringan KRL Jabodetabek',
        'Popular destinations along the Greater Jakarta KRL network',
      ))}</p>` +
      `<div class="landmark-list">${cardsHtml}</div>`;

    bindCloseButton();

    aside.querySelector('.landmark-list')?.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      const viewBtn = target.closest<HTMLElement>('[data-explore-station]');
      if (viewBtn?.dataset.exploreStation) {
        callbacks.onSelectStation?.(viewBtn.dataset.exploreStation);
        return;
      }
      const routeBtn = target.closest<HTMLElement>('[data-explore-route]');
      const destId = routeBtn?.dataset.exploreRoute;
      if (destId) {
        const latestPrefs = loadCommutePrefs();
        const fromId =
          latestPrefs.homeId && latestPrefs.homeId !== destId
            ? latestPrefs.homeId
            : destId !== 'MRI'
              ? 'MRI'
              : 'SUD';
        const nextPlan = showRoutePlanner(fromId, destId, nowSim());
        callbacks.onPlanRoute?.(fromId, destId, nextPlan);
      }
    });

    setVisible(true);
  }

  function updateRouteClock(simMinutes: number): void {
    lastSimMinutes = simMinutes;
    if (!isOpen() || currentView.type !== 'route' || !lastPlan || lastPlan.legs.length === 0) return;
    const resultEl = aside.querySelector('#route-result');
    if (!resultEl) return;

    const l = lang();
    const nd = findNextDepartureForLeg(lastPlan.legs[0]!, trains, simMinutes);
    const key = nd ? `${l}|${nd.trainId}|${nd.departMin}|${nd.waitMin}` : 'none';
    if (key === lastRouteDepKey) return;
    lastRouteDepKey = key;

    const existing = resultEl.querySelector<HTMLElement>('.route-next-dep');
    const wasFocused = existing !== null && document.activeElement === existing;
    const html = renderNextDepHtml(nd, l);
    if (!html) {
      existing?.remove();
      return;
    }
    const tmp = document.createElement('div');
    tmp.innerHTML = html;
    const nextEl = tmp.firstElementChild as HTMLElement | null;
    if (!nextEl) return;
    if (existing) {
      existing.replaceWith(nextEl);
    } else {
      const summary = resultEl.querySelector('.route-summary');
      if (summary) summary.insertAdjacentElement('afterend', nextEl);
      else resultEl.prepend(nextEl);
    }
    if (wasFocused) nextEl.focus({ preventScroll: true });
  }

  return {
    showStation,
    showTrain,
    syncTrainMode,
    updateTrainClock,
    updateStationClock,
    updateRouteClock,
    showNews,
    showRoutePlanner,
    showExplore,
    close,
    isOpen,
    isPanelOpen: isOpen,
  };
}
