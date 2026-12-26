import { project } from './geo';

export type Lang = 'id' | 'en';

const LANG_KEY = 'krl_lang';
const PREFS_KEY = 'krl_commute_prefs';
const LAYER_SETTINGS_KEY = 'krl_layer_settings';
const TRAIN_SIZE_KEY = 'krl_train_size_v2';

export const DEFAULT_TRAIN_SIZE = 2.5;
export const MIN_TRAIN_SIZE = 0.3;
export const MAX_TRAIN_SIZE = 5.0;

export interface LayerSettings {
  buildings: boolean;
  roads: boolean;
  labels: boolean;
  landmarks: boolean;
  weatherFx: boolean;
  alerts: boolean;
}

export const DEFAULT_LAYER_SETTINGS: LayerSettings = {
  buildings: true,
  roads: true,
  labels: true,
  landmarks: true,
  weatherFx: true,
  alerts: true,
};

export interface CommutePrefs {
  homeId: string | null;
  officeId: string | null;
}

export interface FareEstimate {
  distanceKm: number;
  rupiah: number;
  formatted: string;
  isAirport: boolean;
  noteId: string;
  noteEn: string;
}

export interface CrowdStatus {
  level: 'sepi' | 'ramai' | 'padat';
  labelId: string;
  labelEn: string;
  color: string;
  tipId: string;
  tipEn: string;
}

export interface CameraPreset {
  id: 'diorama' | 'manggarai' | 'topdown' | 'skyline';
  labelId: string;
  labelEn: string;
  pos: [number, number, number];
  target: [number, number, number];
}

export interface IntermodalBadge {
  type: 'mrt' | 'lrt' | 'tj' | 'airport' | 'kai';
  labelId: string;
  labelEn: string;
}

export interface StationIntermodalInfo {
  badges: IntermodalBadge[];
  noteId?: string;
  noteEn?: string;
}

/** Major Jakarta KRL hub connections to MRT, LRT, TransJakarta, KA Bandara, and KAI Jarak Jauh. */
export const STATION_INTERMODAL: Record<string, StationIntermodalInfo> = {
  SUD: {
    badges: [
      { type: 'mrt', labelId: 'MRT Dukuh Atas BNI', labelEn: 'MRT Dukuh Atas BNI' },
      { type: 'lrt', labelId: 'LRT Jabodebek Dukuh Atas', labelEn: 'LRT Jabodebek Dukuh Atas' },
      { type: 'tj', labelId: 'TJ Koridor 1, 4, 6, 13', labelEn: 'TJ Corridor 1, 4, 6, 13' },
      { type: 'airport', labelId: 'KA Bandara (jalan kaki ke BNI City)', labelEn: 'Airport Rail (walk to BNI City)' },
    ],
    noteId: 'Kawasan TOD Dukuh Atas: akses jalan kaki via JPM & Terowongan Kendal ke MRT, LRT, TJ, dan BNI City.',
    noteEn: 'Dukuh Atas TOD hub: walkable via skybridge & Kendal Tunnel to MRT, LRT, TransJakarta, and BNI City.',
  },
  SUDB: {
    badges: [
      { type: 'airport', labelId: 'KA Bandara Soekarno-Hatta', labelEn: 'Soekarno-Hatta Airport Rail' },
      { type: 'mrt', labelId: 'MRT Dukuh Atas BNI', labelEn: 'MRT Dukuh Atas BNI' },
      { type: 'lrt', labelId: 'LRT Jabodebek Dukuh Atas', labelEn: 'LRT Jabodebek Dukuh Atas' },
      { type: 'tj', labelId: 'TJ Halte Dukuh Atas / Tosari', labelEn: 'TJ Dukuh Atas / Tosari' },
    ],
    noteId: 'Stasiun hub utama KA Bandara (BNI City) di kawasan TOD Dukuh Atas.',
    noteEn: 'Primary KA Bandara airport rail hub (BNI City) inside the Dukuh Atas TOD.',
  },
  MRI: {
    badges: [
      { type: 'airport', labelId: 'KA Bandara Soetta (Terminus Kota)', labelEn: 'Airport Rail (City Terminus)' },
      { type: 'tj', labelId: 'TJ Koridor 4 & 4D (Manggarai)', labelEn: 'TJ Corridor 4 & 4D (Manggarai)' },
      { type: 'kai', labelId: 'Hub Sentral Bogor & Cikarang', labelEn: 'Central Hub (Bogor & Cikarang)' },
    ],
    noteId: 'Hub transit 2 tingkat tersibuk KRL Jabodetabek dan terminus kota KA Bandara.',
    noteEn: 'Busiest 2-level KRL interchange and city terminus for the Soekarno-Hatta Airport Rail.',
  },
  THB: {
    badges: [
      { type: 'airport', labelId: 'KA Bandara Soekarno-Hatta', labelEn: 'Soekarno-Hatta Airport Rail' },
      { type: 'tj', labelId: 'TJ & Mikrotrans JakLingko', labelEn: 'TJ & JakLingko Feeders' },
    ],
    noteId: 'Simpul transit Rangkasbitung Line, Cikarang Loop, dan KA Bandara di Jakarta Pusat.',
    noteEn: 'Major interchange for Rangkasbitung Line, Cikarang Loop, and Airport Rail in Central Jakarta.',
  },
  CW: {
    badges: [
      { type: 'lrt', labelId: 'LRT Jabodebek Cikoko (Skybridge)', labelEn: 'LRT Jabodebek Cikoko (Skybridge)' },
      { type: 'tj', labelId: 'TJ Koridor 9 (Cikoko)', labelEn: 'TJ Corridor 9 (Cikoko)' },
    ],
    noteId: 'Terhubung langsung via skybridge ke Stasiun LRT Cikoko dan Halte TransJakarta Koridor 9.',
    noteEn: 'Direct skybridge connection to LRT Jabodebek Cikoko and TransJakarta Corridor 9.',
  },
  JUA: {
    badges: [
      { type: 'tj', labelId: 'TJ Koridor 2, 3, 5C, 7F, 8', labelEn: 'TJ Corridor 2, 3, 5C, 7F, 8' },
    ],
    noteId: 'Akses JPO langsung ke Halte TransJakarta Juanda dekat Masjid Istiqlal & Lapangan Banteng.',
    noteEn: 'Direct footbridge to TransJakarta Juanda shelter near Istiqlal Mosque & Lapangan Banteng.',
  },
  JAKK: {
    badges: [
      { type: 'tj', labelId: 'TJ Koridor 1 & 12 (Halte Kota)', labelEn: 'TJ Corridor 1 & 12 (Kota)' },
    ],
    noteId: 'Terminus bersejarah di Kota Tua, terhubung langsung dengan Halte TransJakarta Kota.',
    noteEn: 'Historic northern terminus in Kota Tua, directly connected to TransJakarta Kota.',
  },
  JNG: {
    badges: [
      { type: 'kai', labelId: 'KAI Jarak Jauh & Lokal', labelEn: 'KAI Intercity & Regional' },
      { type: 'tj', labelId: 'TJ Koridor 5 & 11', labelEn: 'TJ Corridor 5 & 11' },
    ],
    noteId: 'Pemberhentian KA Jarak Jauh arah Pulau Jawa sekaligus transit KRL Cikarang Loop.',
    noteEn: 'KAI intercity rail stop for Java routes with Cikarang Loop KRL and TransJakarta links.',
  },
  PSE: {
    badges: [
      { type: 'kai', labelId: 'KAI Jarak Jauh (Stasiun Utama)', labelEn: 'KAI Intercity (Major Terminal)' },
      { type: 'tj', labelId: 'TJ Koridor 2, 5, 14 (Senen Sentral)', labelEn: 'TJ Corridor 2, 5, 14 (Senen Sentral)' },
    ],
    noteId: 'Terminal utama KA Ekonomi/Bisnis Jawa dan simpul TransJakarta Senen Sentral.',
    noteEn: 'Major KAI intercity terminal for Java services and TransJakarta Senen Sentral hub.',
  },
  BKS: {
    badges: [
      { type: 'kai', labelId: 'KAI Jarak Jauh (Terbatas)', labelEn: 'KAI Intercity (Select Trains)' },
      { type: 'tj', labelId: 'TJ B11/B21 & Trans Patriot', labelEn: 'TJ B11/B21 & Trans Patriot' },
    ],
    noteId: 'Stasiun utama Kota Bekasi dengan layanan KA antarkota tertentu dan bus pengumpan.',
    noteEn: 'Main Bekasi station serving select KAI intercity trains and feeder buses.',
  },
  DU: {
    badges: [
      { type: 'airport', labelId: 'KA Bandara Soekarno-Hatta', labelEn: 'Soekarno-Hatta Airport Rail' },
      { type: 'tj', labelId: 'Mikrotrans & Feeder Jakarta Barat', labelEn: 'West Jakarta JakLingko Feeders' },
    ],
    noteId: 'Titik temu Tangerang Line, Cikarang Loop, dan KA Bandara Soekarno-Hatta.',
    noteEn: 'Junction for Tangerang Line, Cikarang Loop, and Soekarno-Hatta Airport Rail.',
  },
  KPB: {
    badges: [
      { type: 'tj', labelId: 'TJ Koridor 5 & 12 (Akses Ancol)', labelEn: 'TJ Corridor 5 & 12 (Ancol Access)' },
    ],
    noteId: 'Simpul bertingkat Cikarang Loop & Tanjung Priok Line dekat Mangga Dua.',
    noteEn: 'Bi-level interchange between Cikarang Loop and Tanjung Priok Line near Mangga Dua.',
  },
  KBY: {
    badges: [
      { type: 'tj', labelId: 'TJ Koridor 8 & 13 (Skybridge Velbak)', labelEn: 'TJ Corridor 8 & 13 (Velbak Skybridge)' },
    ],
    noteId: 'Terhubung skybridge modern ke Halte TransJakarta Kebayoran/Velbak (Koridor 8 & 13).',
    noteEn: 'Connected via modern skybridge to TransJakarta Kebayoran/Velbak (Corridors 8 & 13).',
  },
  BST: {
    badges: [
      { type: 'airport', labelId: 'Skytrain Kalayang (Terminal 1–3)', labelEn: 'Skytrain (Terminals 1–3)' },
      { type: 'tj', labelId: 'Bus DAMRI & TJ SH1 Bandara', labelEn: 'DAMRI Airport Bus & TJ SH1' },
    ],
    noteId: 'Terminus Bandara Soekarno-Hatta; naik Skytrain gratis menuju Terminal 1, 2, dan 3.',
    noteEn: 'Soekarno-Hatta Airport terminus; transfer to free Skytrain for Terminals 1, 2, and 3.',
  },
  BOO: {
    badges: [
      { type: 'kai', labelId: 'KA Pangrango (St. Bogor Paledang)', labelEn: 'Pangrango Rail (Bogor Paledang)' },
      { type: 'tj', labelId: 'Biskita Trans Pakuan', labelEn: 'Biskita Trans Pakuan' },
    ],
    noteId: 'Terminus selatan Bogor Line, dekat akses jalan kaki ke Stasiun Bogor Paledang & Kebun Raya.',
    noteEn: 'Southern terminus of Bogor Line, walkable to Bogor Paledang (Sukabumi train) & Botanical Gardens.',
  },
  UI: {
    badges: [
      { type: 'tj', labelId: 'Bus Kuning UI & TJ D21', labelEn: 'UI Campus Bus (Bikun) & TJ D21' },
    ],
    noteId: 'Akses langsung halte Bus Kuning (Bikun) Kampus Universitas Indonesia dan TransJakarta D21.',
    noteEn: 'Direct access to Universitas Indonesia free campus shuttle (Bikun) and TransJakarta D21.',
  },
  DPB: {
    badges: [
      { type: 'tj', labelId: 'TJ D11 & BisKita Trans Depok', labelEn: 'TJ D11 & BisKita Trans Depok' },
    ],
    noteId: 'Terhubung ke Terminal Terpadu Depok, bus TransJakarta D11, dan BisKita Trans Depok.',
    noteEn: 'Adjacent to Depok Integrated Terminal with TransJakarta D11 and BisKita Trans Depok.',
  },
};

/** Canonical color aliases and search/matching keywords for all 7 lines. */
export const LINE_ALIASES: Record<string, { colorName: string; keywords: string[] }> = {
  bogor: {
    colorName: 'Red Line',
    keywords: ['red line', 'jalur merah', 'bogor', 'nambo', 'jakarta kota'],
  },
  cikarang: {
    colorName: 'Blue Line',
    keywords: ['blue line', 'jalur biru', 'cikarang', 'bekasi', 'lingkar cikarang'],
  },
  rangkasbitung: {
    colorName: 'Green Line',
    keywords: ['green line', 'jalur hijau', 'rangkasbitung', 'serpong', 'tanah abang'],
  },
  tangerang: {
    colorName: 'Brown Line',
    keywords: ['brown line', 'jalur cokelat', 'tangerang', 'duri'],
  },
  tanjungpriok: {
    colorName: 'Pink Line',
    keywords: ['pink line', 'jalur pink', 'tanjung priok', 'tanjung priuk'],
  },
  bst: {
    colorName: 'KA Bandara',
    keywords: ['ka bandara', 'airport rail', 'soekarno-hatta', 'soekarno hatta', 'bni city', 'bst'],
  },
  merak: {
    colorName: 'Merak Local',
    keywords: ['merak', 'merak local', 'lokal merak', 'cilegon', 'serang'],
  },
};

function safeGetStorage(key: string): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function safeSetStorage(key: string, value: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, value);
    }
  } catch {
    // Ignore storage errors in private browsing or restricted contexts.
  }
}

/** Read persisted UI language, defaulting to Indonesian ('id'). */
export function getLang(): Lang {
  return safeGetStorage(LANG_KEY) === 'en' ? 'en' : 'id';
}

/** Persist UI language preference. */
export function setLang(lang: Lang): void {
  safeSetStorage(LANG_KEY, lang);
}

/** Lightweight bilingual selector helper. */
export function tr(lang: Lang, idText: string, enText: string): string {
  return lang === 'en' ? enText : idText;
}

function defaultPrefs(): CommutePrefs {
  return { homeId: null, officeId: null };
}

/** Load saved home/office stations from localStorage. */
export function loadCommutePrefs(): CommutePrefs {
  const raw = safeGetStorage(PREFS_KEY);
  if (!raw) return defaultPrefs();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return defaultPrefs();
    const obj = parsed as Record<string, unknown>;
    const homeId = typeof obj.homeId === 'string' && obj.homeId.length > 0 ? obj.homeId : null;
    const officeId = typeof obj.officeId === 'string' && obj.officeId.length > 0 ? obj.officeId : null;
    return { homeId, officeId };
  } catch {
    return defaultPrefs();
  }
}

/** Persist commute preferences to localStorage. */
export function saveCommutePrefs(prefs: CommutePrefs): void {
  safeSetStorage(PREFS_KEY, JSON.stringify(prefs));
}

/** Load persisted 3D map layer visibility settings from localStorage. */
export function loadLayerSettings(): LayerSettings {
  const raw = safeGetStorage(LAYER_SETTINGS_KEY);
  if (!raw) return { ...DEFAULT_LAYER_SETTINGS };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) {
      return { ...DEFAULT_LAYER_SETTINGS };
    }
    const obj = parsed as Record<string, unknown>;
    return {
      buildings:
        typeof obj.buildings === 'boolean' ? obj.buildings : DEFAULT_LAYER_SETTINGS.buildings,
      roads: typeof obj.roads === 'boolean' ? obj.roads : DEFAULT_LAYER_SETTINGS.roads,
      labels: typeof obj.labels === 'boolean' ? obj.labels : DEFAULT_LAYER_SETTINGS.labels,
      landmarks:
        typeof obj.landmarks === 'boolean' ? obj.landmarks : DEFAULT_LAYER_SETTINGS.landmarks,
      weatherFx:
        typeof obj.weatherFx === 'boolean' ? obj.weatherFx : DEFAULT_LAYER_SETTINGS.weatherFx,
      alerts: typeof obj.alerts === 'boolean' ? obj.alerts : DEFAULT_LAYER_SETTINGS.alerts,
    };
  } catch {
    return { ...DEFAULT_LAYER_SETTINGS };
  }
}

/** Persist 3D map layer visibility settings to localStorage. */
export function saveLayerSettings(settings: LayerSettings): void {
  safeSetStorage(LAYER_SETTINGS_KEY, JSON.stringify(settings));
}

/** Clamp a train size multiplier into [0.3, 5.0] rounded to 1 decimal place. */
export function clampTrainSize(val: number): number {
  if (!Number.isFinite(val)) return DEFAULT_TRAIN_SIZE;
  const clamped = Math.min(MAX_TRAIN_SIZE, Math.max(MIN_TRAIN_SIZE, val));
  return Math.round(clamped * 10) / 10;
}

/** Load persisted train size scale from localStorage (clamped 0.3..5.0, default 2.5). */
export function loadTrainSize(): number {
  const raw = safeGetStorage(TRAIN_SIZE_KEY);
  if (!raw) return DEFAULT_TRAIN_SIZE;
  const parsed = Number(raw);
  return clampTrainSize(parsed);
}

/** Persist train size scale to localStorage. */
export function saveTrainSize(size: number): void {
  safeSetStorage(TRAIN_SIZE_KEY, clampTrainSize(size).toFixed(1));
}

/** Update and persist the user's home station. */
export function setHomeStation(id: string | null): CommutePrefs {
  const prefs = loadCommutePrefs();
  const next: CommutePrefs = { ...prefs, homeId: id };
  saveCommutePrefs(next);
  return next;
}

/** Update and persist the user's office station. */
export function setOfficeStation(id: string | null): CommutePrefs {
  const prefs = loadCommutePrefs();
  const next: CommutePrefs = { ...prefs, officeId: id };
  saveCommutePrefs(next);
  return next;
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const r = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * r * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formatRupiah(amount: number): string {
  return `Rp ${Math.round(amount).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
}

function pathKm(
  ids: string[],
  stations: Record<string, { lat: number; lon: number }>,
): number {
  let straightKm = 0;
  for (let i = 1; i < ids.length; i++) {
    const prevId = ids[i - 1];
    const currId = ids[i];
    if (!prevId || !currId) continue;
    const prev = stations[prevId];
    const curr = stations[currId];
    if (!prev || !curr) continue;
    straightKm += haversineKm(prev.lat, prev.lon, curr.lat, curr.lon);
  }
  return straightKm * 1.12;
}

/**
 * Estimate KRL Jabodetabek / KA Bandara / KA Lokal Merak fare along a route
 * using Haversine distance * 1.12 track curvature factor.
 */
export function estimateKrlFare(
  stationIds: string[],
  stations: Record<string, { lat: number; lon: number }>,
  usesAirportLine = false,
  legs?: { line: string; stations: string[] }[],
): FareEstimate {
  const totalKm = pathKm(stationIds, stations);
  const distanceKm = Math.round(totalKm * 10) / 10;

  let krlKm = 0;
  let hasKrl = false;
  let hasMerak = false;
  let hasAirport = usesAirportLine;

  if (legs && legs.length > 0) {
    hasAirport = legs.some((l) => l.line === 'bst');
    hasMerak = legs.some((l) => l.line === 'merak');
    for (const leg of legs) {
      if (leg.line !== 'bst' && leg.line !== 'merak') {
        hasKrl = true;
        krlKm += pathKm(leg.stations, stations);
      }
    }
  } else if (!usesAirportLine) {
    hasKrl = true;
    krlKm = totalKm;
  }

  const krlFare = hasKrl ? 3000 + Math.ceil(Math.max(0, krlKm - 25) / 10) * 1000 : 0;
  const merakFare = hasMerak ? 3000 : 0;
  const nonAirportFare = krlFare + merakFare;

  if (hasAirport) {
    const reachesAirport = stationIds.includes('BST');
    const airportRange = reachesAirport ? 'Rp 30.000–70.000' : 'Rp 10.000–30.000';
    const airportMid = reachesAirport ? 50000 : 20000;
    const formatted =
      nonAirportFare > 0
        ? `${airportRange} + ${formatRupiah(nonAirportFare)}`
        : airportRange;
    const noteId =
      nonAirportFare > 0
        ? `Tiket terpisah: KA Bandara (${airportRange}) + KRL/Lokal (${formatRupiah(nonAirportFare)}).`
        : reachesAirport
          ? 'Tarif KA Bandara Soekarno-Hatta berlaku (Rp 30.000–70.000 tergantung stasiun keberangkatan).'
          : 'Tarif KA Bandara dalam kota berlaku (Rp 10.000–30.000 untuk rute Manggarai/BNI City/Duri/Batu Ceper).';
    const noteEn =
      nonAirportFare > 0
        ? `Separate tickets: Airport Rail (${airportRange}) + KRL/Local (${formatRupiah(nonAirportFare)}).`
        : reachesAirport
          ? 'KA Bandara Soekarno-Hatta airport rail tariff applies (Rp 30.000–70.000 depending on origin station).'
          : 'Intra-city KA Bandara tariff applies (Rp 10.000–30.000 for Manggarai/BNI City/Duri/Batu Ceper hops).';
    return {
      distanceKm,
      rupiah: airportMid + nonAirportFare,
      formatted,
      isAirport: true,
      noteId,
      noteEn,
    };
  }

  if (hasMerak && !hasKrl) {
    return {
      distanceKm,
      rupiah: merakFare,
      formatted: formatRupiah(merakFare),
      isAirport: false,
      noteId: 'Tarif flat KA Lokal Merak: Rp 3.000 per perjalanan (tiket terpisah dari KRL Jabodetabek).',
      noteEn: 'Flat KA Lokal Merak fare: Rp 3.000 per trip (separate ticket from Jabodetabek KRL).',
    };
  }

  if (hasMerak && hasKrl) {
    return {
      distanceKm,
      rupiah: nonAirportFare,
      formatted: formatRupiah(nonAirportFare),
      isAirport: false,
      noteId: `Tiket terpisah: KRL Jabodetabek (${formatRupiah(krlFare)}) + KA Lokal Merak (${formatRupiah(merakFare)}).`,
      noteEn: `Separate tickets: Jabodetabek KRL (${formatRupiah(krlFare)}) + KA Lokal Merak (${formatRupiah(merakFare)}).`,
    };
  }

  return {
    distanceKm,
    rupiah: krlFare,
    formatted: formatRupiah(krlFare),
    isAirport: false,
    noteId: 'Tarif standar KRL Jabodetabek: Rp 3.000 untuk 25 km pertama, +Rp 1.000 per 10 km berikutnya.',
    noteEn: 'Standard Jabodetabek KRL fare: Rp 3.000 for the first 25 km, +Rp 1.000 per additional 10 km.',
  };
}

/** Estimate rush-hour crowding and practical commuter tips for a simulation time (minutes in day). */
export function getCrowdStatus(simMinutes: number, lineKey?: string): CrowdStatus {
  const mins = ((simMinutes % 1440) + 1440) % 1440;
  const isMorningPeak = mins >= 360 && mins < 540;
  const isEveningPeak = mins >= 990 && mins < 1200;

  if (isMorningPeak || isEveningPeak) {
    let tipId = isMorningPeak
      ? 'Estimasi jam sibuk pagi: siapkan waktu ekstra saat transit di Manggarai & Tanah Abang.'
      : 'Estimasi jam sibuk sore: peron Manggarai & Tanah Abang biasanya padat, utamakan gerbong ujung.';
    let tipEn = isMorningPeak
      ? 'Typical morning rush hour: allow extra transfer time at Manggarai & Tanah Abang.'
      : 'Typical evening rush hour: Manggarai & Tanah Abang platforms are usually crowded; try end cars.';

    if (lineKey === 'bst') {
      tipId = 'KA Bandara memiliki tempat duduk bernomor; tetap antisipasi kepadatan di BNI City/Manggarai.';
      tipEn = 'Airport train has reserved seating; allow extra time when connecting at BNI City/Manggarai.';
    } else if (lineKey === 'rangkasbitung') {
      tipId = 'Lintas Rangkasbitung padat di Tanah Abang & Palmerah; manfaatkan gerbong khusus wanita di ujung rangkaian.';
      tipEn = 'Rangkasbitung line peaks at Tanah Abang & Palmerah; women-only cars are at both train ends.';
    } else if (lineKey === 'bogor') {
      tipId = 'Lintas Bogor sangat padat menuju pusat kota; antre tertib saat berpindah peron di Manggarai.';
      tipEn = 'Bogor line is heavily loaded toward central Jakarta; follow platform queues when transferring at Manggarai.';
    }

    return {
      level: 'padat',
      labelId: 'Padat',
      labelEn: 'Crowded',
      color: '#e5484d',
      tipId,
      tipEn,
    };
  }

  const isShoulder =
    (mins >= 300 && mins < 360) ||
    (mins >= 540 && mins < 660) ||
    (mins >= 900 && mins < 990) ||
    (mins >= 1200 && mins < 1290);

  if (isShoulder) {
    return {
      level: 'ramai',
      labelId: 'Ramai',
      labelEn: 'Moderate',
      color: '#d9a441',
      tipId:
        lineKey === 'bst'
          ? 'Jam transisi nyaman untuk ke Bandara; cek jadwal keberangkatan KA Bandara.'
          : 'Jam peralihan cukup ramai di stasiun transit utama; umumnya masih mudah mendapat tempat.',
      tipEn:
        lineKey === 'bst'
          ? 'Comfortable shoulder window for the airport rail; verify departure slot.'
          : 'Shoulder hours are moderately busy at major interchanges, with reasonable boarding space.',
    };
  }

  return {
    level: 'sepi',
    labelId: 'Sepi',
    labelEn: 'Quiet',
    color: '#4cc38a',
    tipId: 'Jam lengang — nyaman untuk perjalanan santai, wisata kota, dan bawa barang.',
    tipEn: 'Off-peak hours — relaxed ride with plenty of seats, ideal for sightseeing and luggage.',
  };
}

/** Find the closest open station to the given coordinates using Haversine distance. */
export function findNearestStation<T extends { id: string; lat: number; lon: number; closed?: string }>(
  lat: number,
  lon: number,
  stations: Record<string, T>,
): { station: T; distanceKm: number } | null {
  let bestStation: T | null = null;
  let bestDistance = Infinity;

  for (const station of Object.values(stations)) {
    if (station.closed) continue;
    const dist = haversineKm(lat, lon, station.lat, station.lon);
    if (dist < bestDistance) {
      bestDistance = dist;
      bestStation = station;
    }
  }

  if (!bestStation) return null;
  return {
    station: bestStation,
    distanceKm: Math.round(bestDistance * 100) / 100,
  };
}

const manggaraiPos = project(-6.2099, 106.8502);
const MANGGARAI_X = Math.round(manggaraiPos.x);
const MANGGARAI_Z = Math.round(manggaraiPos.z);

/** Preset camera viewpoints for commuters and visitors. */
export const CAMERA_PRESETS: CameraPreset[] = [
  {
    id: 'diorama',
    labelId: 'Diorama',
    labelEn: 'Diorama',
    pos: [0, 11500, 15000],
    target: [0, 0, 2500],
  },
  {
    id: 'manggarai',
    labelId: 'Manggarai',
    labelEn: 'Manggarai Hub',
    pos: [MANGGARAI_X + 680, 460, MANGGARAI_Z + 860],
    target: [MANGGARAI_X, 25, MANGGARAI_Z],
  },
  {
    id: 'topdown',
    labelId: 'Peta Atas',
    labelEn: 'Top-Down',
    pos: [0, 38000, 2500],
    target: [0, 0, 2500],
  },
  {
    id: 'skyline',
    labelId: 'Sudirman–Monas',
    labelEn: 'Skyline',
    pos: [-1600, 380, 2400],
    target: [400, 90, -1400],
  },
];
