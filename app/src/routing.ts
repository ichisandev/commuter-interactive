export interface RouteStation {
  id: string;
  name: string;
  lat: number;
  lon: number;
  lines: string[];
  closed?: string;
}

export interface RouteLine {
  label: string;
  color: string;
  stations: string[];
  segments?: string[][];
}

export interface RouteTrain {
  line: string;
  route: string;
  origin?: string;
  dest?: string;
  cars?: number;
  stops: { st: string; min: number }[];
}

export interface RouteLeg {
  line: string;
  from: string;
  to: string;
  stations: string[];
  stopsCount: number;
  estMinutes: number;
}

export interface RoutePlan {
  from: string;
  to: string;
  stationIds: string[];
  geometryIds: string[];
  legs: RouteLeg[];
  transfers: string[];
  totalMinutes: number;
  nextDeparture?: {
    trainId: string;
    departMin: number;
    waitMin: number;
    dest?: string;
    line: string;
  };
}

export interface DepartureItem {
  trainId: string;
  line: string;
  dest: string;
  route: string;
  cars?: number;
  min: number;
  inMin: number;
}

const DEFAULT_HOP_MINUTES = 3;
const TRANSFER_PENALTY_MINUTES = 7;
const MINUTES_PER_DAY = 1440;

function normalizeMinute(min: number): number {
  return ((min % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid] ?? DEFAULT_HOP_MINUTES;
  }
  const lo = sorted[mid - 1] ?? DEFAULT_HOP_MINUTES;
  const hi = sorted[mid] ?? DEFAULT_HOP_MINUTES;
  return (lo + hi) / 2;
}

const EDGE_TIMES_CACHE = new WeakMap<Record<string, RouteTrain>, Map<string, number>>();

function buildEdgeTimes(trains: Record<string, RouteTrain>): Map<string, number> {
  const cached = EDGE_TIMES_CACHE.get(trains);
  if (cached) return cached;

  const samples = new Map<string, number[]>();

  for (const train of Object.values(trains)) {
    const stops = train.stops;
    for (let i = 0; i < stops.length - 1; i++) {
      const a = stops[i];
      const b = stops[i + 1];
      if (!a || !b) continue;
      const dt = normalizeMinute(b.min - a.min);
      if (dt > 0 && dt <= 60) {
        const key = `${a.st}\0${b.st}`;
        let list = samples.get(key);
        if (!list) {
          list = [];
          samples.set(key, list);
        }
        list.push(dt);
      }
    }
  }

  const medians = new Map<string, number>();
  for (const [key, list] of samples.entries()) {
    medians.set(key, median(list));
  }
  EDGE_TIMES_CACHE.set(trains, medians);
  return medians;
}

/** Expand logical leg stops into full corridor geometry IDs (splicing closed/pass-through stations). */
function expandRouteGeometry(legs: RouteLeg[], lines: Record<string, RouteLine>): string[] {
  const out: string[] = [];
  const pushUnique = (id: string) => {
    if (out[out.length - 1] !== id) out.push(id);
  };

  for (const leg of legs) {
    const line = lines[leg.line];
    const segments = line ? (line.segments ?? [line.stations]) : [];
    for (let s = 0; s < leg.stations.length - 1; s++) {
      const a = leg.stations[s]!;
      const b = leg.stations[s + 1]!;
      let bestSlice: string[] | null = null;

      for (const seg of segments) {
        for (let i = 0; i < seg.length; i++) {
          if (seg[i] !== a) continue;
          for (let j = 0; j < seg.length; j++) {
            if (seg[j] !== b || i === j) continue;
            const span = Math.abs(j - i);
            if (!bestSlice || span < bestSlice.length - 1) {
              bestSlice =
                i < j ? seg.slice(i, j + 1) : seg.slice(j, i + 1).reverse();
            }
          }
        }
      }

      if (bestSlice) {
        for (const id of bestSlice) pushUnique(id);
      } else {
        pushUnique(a);
        pushUnique(b);
      }
    }
  }

  return out;
}

interface GraphEdge {
  toKey: string;
  toSt: string;
  toLine: string;
  cost: number;
  travel: number;
}

interface HeapNode {
  key: string;
  st: string;
  line: string;
  cost: number;
}

function pushHeap(heap: HeapNode[], node: HeapNode): void {
  heap.push(node);
  let i = heap.length - 1;
  while (i > 0) {
    const parentIdx = (i - 1) >> 1;
    const parent = heap[parentIdx];
    const current = heap[i];
    if (!parent || !current || parent.cost <= current.cost) break;
    heap[parentIdx] = current;
    heap[i] = parent;
    i = parentIdx;
  }
}

function popHeap(heap: HeapNode[]): HeapNode | undefined {
  const top = heap[0];
  const last = heap.pop();
  if (heap.length > 0 && last) {
    heap[0] = last;
    let i = 0;
    const n = heap.length;
    while (true) {
      const leftIdx = 2 * i + 1;
      const rightIdx = 2 * i + 2;
      let smallest = i;
      const smallestNode = heap[smallest];
      const leftNode = heap[leftIdx];
      const rightNode = heap[rightIdx];
      if (leftIdx < n && leftNode && smallestNode && leftNode.cost < smallestNode.cost) {
        smallest = leftIdx;
      }
      const bestSoFar = heap[smallest];
      if (rightIdx < n && rightNode && bestSoFar && rightNode.cost < bestSoFar.cost) {
        smallest = rightIdx;
      }
      if (smallest === i) break;
      const cur = heap[i];
      const target = heap[smallest];
      if (!cur || !target) break;
      heap[i] = target;
      heap[smallest] = cur;
      i = smallest;
    }
  }
  return top;
}

/**
 * Finds the shortest KRL route between two open stations, preferring direct lines
 * via a transfer penalty at interchange stations.
 */
export function findRoute(
  fromId: string,
  toId: string,
  stations: Record<string, RouteStation>,
  lines: Record<string, RouteLine>,
  trains: Record<string, RouteTrain>,
  simMinutes: number,
): RoutePlan | null {
  const fromSt = stations[fromId];
  const toSt = stations[toId];
  if (!fromSt || !toSt || fromSt.closed || toSt.closed || fromId === toId) {
    return null;
  }

  const edgeTimes = buildEdgeTimes(trains);
  const getHopMinutes = (a: string, b: string): number =>
    edgeTimes.get(`${a}\0${b}`) ?? edgeTimes.get(`${b}\0${a}`) ?? DEFAULT_HOP_MINUTES;

  const adj = new Map<string, GraphEdge[]>();
  const stationLines = new Map<string, Set<string>>();

  const addEdge = (fromKey: string, edge: GraphEdge) => {
    let list = adj.get(fromKey);
    if (!list) {
      list = [];
      adj.set(fromKey, list);
    }
    list.push(edge);
  };

  for (const [lineId, line] of Object.entries(lines)) {
    const segments = line.segments ?? [line.stations];
    for (const seg of segments) {
      let prevOpen: string | null = null;
      let accForward = 0;
      let accBackward = 0;

      for (let i = 0; i < seg.length; i++) {
        const st = seg[i];
        if (!st) continue;
        if (i > 0) {
          const prevRaw = seg[i - 1];
          if (prevRaw) {
            accForward += getHopMinutes(prevRaw, st);
            accBackward += getHopMinutes(st, prevRaw);
          }
        }

        const stObj = stations[st];
        // Skip closed stations and pass-through geometry stations (e.g. non-stop
        // stations along the Airport Line corridor) while accumulating travel time.
        if (!stObj || stObj.closed || !stObj.lines.includes(lineId)) {
          continue;
        }

        let lineSet = stationLines.get(st);
        if (!lineSet) {
          lineSet = new Set<string>();
          stationLines.set(st, lineSet);
        }
        lineSet.add(lineId);

        if (prevOpen !== null && prevOpen !== st) {
          const kPrev = `${prevOpen}\0${lineId}`;
          const kCur = `${st}\0${lineId}`;
          // Prefer direct observed schedule timing between adjacent open stations
          // (e.g. SUDB <-> THB skipping closed KAT) over summed fallback hops.
          const fwdTime = edgeTimes.get(`${prevOpen}\0${st}`) ?? accForward;
          const bwdTime = edgeTimes.get(`${st}\0${prevOpen}`) ?? accBackward;
          addEdge(kPrev, {
            toKey: kCur,
            toSt: st,
            toLine: lineId,
            cost: fwdTime,
            travel: fwdTime,
          });
          addEdge(kCur, {
            toKey: kPrev,
            toSt: prevOpen,
            toLine: lineId,
            cost: bwdTime,
            travel: bwdTime,
          });
        }

        prevOpen = st;
        accForward = 0;
        accBackward = 0;
      }
    }
  }

  for (const [st, lineSet] of stationLines.entries()) {
    if (lineSet.size < 2) continue;
    const lineList = [...lineSet];
    for (const l1 of lineList) {
      for (const l2 of lineList) {
        if (l1 === l2) continue;
        const airportBias = l2 === 'bst' ? 15 : 0;
        addEdge(`${st}\0${l1}`, {
          toKey: `${st}\0${l2}`,
          toSt: st,
          toLine: l2,
          cost: TRANSFER_PENALTY_MINUTES + airportBias,
          travel: 0,
        });
      }
    }
  }

  const startLines = stationLines.get(fromId);
  const targetLines = stationLines.get(toId);
  if (!startLines || startLines.size === 0 || !targetLines || targetLines.size === 0) {
    return null;
  }

  const dist = new Map<string, number>();
  const parent = new Map<string, { prevKey: string; st: string; line: string; travel: number }>();
  const heap: HeapNode[] = [];

  for (const lineId of startLines) {
    const key = `${fromId}\0${lineId}`;
    const initCost = lineId === 'bst' ? 15 : 0;
    dist.set(key, initCost);
    pushHeap(heap, { key, st: fromId, line: lineId, cost: initCost });
  }

  let endNode: HeapNode | null = null;
  while (heap.length > 0) {
    const cur = popHeap(heap);
    if (!cur) break;
    const bestKnown = dist.get(cur.key);
    if (bestKnown !== undefined && cur.cost > bestKnown) continue;
    if (cur.st === toId) {
      endNode = cur;
      break;
    }

    const edges = adj.get(cur.key);
    if (!edges) continue;
    for (const edge of edges) {
      const nextCost = cur.cost + edge.cost;
      const oldCost = dist.get(edge.toKey);
      if (oldCost === undefined || nextCost < oldCost) {
        dist.set(edge.toKey, nextCost);
        parent.set(edge.toKey, {
          prevKey: cur.key,
          st: edge.toSt,
          line: edge.toLine,
          travel: edge.travel,
        });
        pushHeap(heap, {
          key: edge.toKey,
          st: edge.toSt,
          line: edge.toLine,
          cost: nextCost,
        });
      }
    }
  }

  if (!endNode) return null;

  const steps: { st: string; line: string; travel: number }[] = [];
  let cursorKey: string | undefined = endNode.key;
  while (cursorKey) {
    const p = parent.get(cursorKey);
    if (!p) {
      const [st, line] = cursorKey.split('\0');
      if (st && line) {
        steps.push({ st, line, travel: 0 });
      }
      break;
    }
    steps.push({ st: p.st, line: p.line, travel: p.travel });
    cursorKey = p.prevKey;
  }
  steps.reverse();

  const firstStep = steps[0];
  if (!firstStep) return null;

  const legs: RouteLeg[] = [];
  let curLine = firstStep.line;
  let curStations = [firstStep.st];
  let curMinutes = 0;
  let totalRawMinutes = 0;

  for (let i = 1; i < steps.length; i++) {
    const step = steps[i];
    if (!step) continue;
    if (step.line !== curLine) {
      if (curStations.length >= 2) {
        const legFrom = curStations[0]!;
        const legTo = curStations[curStations.length - 1]!;
        legs.push({
          line: curLine,
          from: legFrom,
          to: legTo,
          stations: curStations,
          stopsCount: curStations.length - 1,
          estMinutes: Math.max(1, Math.round(curMinutes)),
        });
      }
      curLine = step.line;
      curStations = [step.st];
      curMinutes = 0;
    } else {
      curStations.push(step.st);
      curMinutes += step.travel;
      totalRawMinutes += step.travel;
    }
  }

  if (curStations.length >= 2) {
    const legFrom = curStations[0]!;
    const legTo = curStations[curStations.length - 1]!;
    legs.push({
      line: curLine,
      from: legFrom,
      to: legTo,
      stations: curStations,
      stopsCount: curStations.length - 1,
      estMinutes: Math.max(1, Math.round(curMinutes)),
    });
  }

  if (legs.length === 0) return null;

  const transfers = legs.slice(1).map((leg) => leg.from);
  const stationIds: string[] = [...legs[0]!.stations];
  for (let i = 1; i < legs.length; i++) {
    const leg = legs[i];
    if (leg) {
      stationIds.push(...leg.stations.slice(1));
    }
  }

  const firstLeg = legs[0]!;
  const nextDeparture = findNextDepartureForLeg(firstLeg, trains, simMinutes);
  const transferMinutes = transfers.length * TRANSFER_PENALTY_MINUTES;
  const geometryIds = expandRouteGeometry(legs, lines);

  return {
    from: fromId,
    to: toId,
    stationIds,
    geometryIds: geometryIds.length >= 2 ? geometryIds : stationIds,
    legs,
    transfers,
    totalMinutes: Math.max(1, Math.round(totalRawMinutes + transferMinutes)),
    ...(nextDeparture ? { nextDeparture } : {}),
  };
}

export function findNextDepartureForLeg(
  leg: RouteLeg,
  trains: Record<string, RouteTrain>,
  simMinutes: number,
): RoutePlan['nextDeparture'] {
  const simNow = normalizeMinute(simMinutes);
  const boardSt = leg.from;
  const targetSt = leg.to;
  const nextSt = leg.stations[1];
  let best: RoutePlan['nextDeparture'] | undefined;
  let bestWait = Infinity;

  for (const [trainId, train] of Object.entries(trains)) {
    if (train.line !== leg.line) continue;
    const fromIdx = train.stops.findIndex((s) => s.st === boardSt);
    if (fromIdx < 0) continue;
    const isLastStop = fromIdx >= train.stops.length - 1;
    if (isLastStop && (!train.dest || train.dest === boardSt)) continue;

    // Verify this train actually reaches leg.to (in stops or as its implicit dest)
    let toIdx = train.stops.findIndex((s, idx) => idx > fromIdx && s.st === targetSt);
    if (toIdx < 0) {
      if (train.dest === targetSt) {
        toIdx = train.stops.length;
      } else {
        continue;
      }
    }

    // Verify it travels in the planned direction (important on Cikarang Loop)
    if (nextSt && nextSt !== targetSt) {
      const passesNext = train.stops.some((s, idx) => idx > fromIdx && idx < toIdx && s.st === nextSt);
      if (!passesNext) continue;
    }

    const stop = train.stops[fromIdx];
    if (!stop) continue;
    const depMin = normalizeMinute(stop.min);
    let waitMin = depMin - simNow;
    if (waitMin < 0) waitMin += MINUTES_PER_DAY;

    if (waitMin < bestWait) {
      bestWait = waitMin;
      const lastStop = train.stops[train.stops.length - 1];
      best = {
        trainId,
        departMin: depMin,
        waitMin: Math.round(waitMin),
        dest: train.dest ?? lastStop?.st,
        line: train.line,
      };
    }
  }

  return best;
}

/**
 * Returns the next upcoming train departures from a station sorted by wait time ascending,
 * excluding trains that terminate at `stationId` and wrapping cleanly past midnight.
 */
export function getUpcomingDepartures(
  stationId: string,
  trains: Record<string, RouteTrain>,
  simMinutes: number,
  limit = 8,
): DepartureItem[] {
  const simNow = normalizeMinute(simMinutes);
  const items: DepartureItem[] = [];

  for (const [trainId, train] of Object.entries(trains)) {
    const idx = train.stops.findIndex((s) => s.st === stationId);
    if (idx < 0) continue;
    const isLastStop = idx >= train.stops.length - 1;
    if (isLastStop && (!train.dest || train.dest === stationId)) continue;

    const stop = train.stops[idx];
    if (!stop) continue;

    const min = normalizeMinute(stop.min);
    let inMin = min - simNow;
    if (inMin < 0) inMin += MINUTES_PER_DAY;

    const lastStop = train.stops[train.stops.length - 1];
    items.push({
      trainId,
      line: train.line,
      dest: train.dest ?? lastStop?.st ?? '',
      route: train.route,
      cars: train.cars,
      min,
      inMin,
    });
  }

  items.sort((a, b) => a.inMin - b.inMin || a.trainId.localeCompare(b.trainId));
  return items.slice(0, Math.max(0, limit));
}
