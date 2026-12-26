/**
 * Client-Side Caching for KRL Jabodetabek 3D
 *
 * Implements Stale-While-Revalidate (SWR) caching backed by the standard
 * Web CacheStorage API (`window.caches`) with in-memory fallback.
 *
 * - On first visit: Downloads from network, populates CacheStorage.
 * - On repeat visits: Instantly serves cached data (<3ms), eliminating network
 *   latency for multi-megabyte datasets (schedules.json, buildings.bin).
 * - Background revalidation updates the cache if fresh data is published.
 */

const CACHE_NAME = 'krl-jabodetabek-cache-v1';
const MEMORY_CACHE = new Map<string, unknown>();

function isCacheStorageAvailable(): boolean {
  return typeof window !== 'undefined' && 'caches' in window;
}

/**
 * Non-blocking background revalidation to keep CacheStorage fresh.
 */
function revalidateInBackground(cache: Cache, url: string): void {
  // Defer slightly so initial 3D scene construction and animation get CPU priority
  setTimeout(() => {
    fetch(url)
      .then((res) => {
        if (res.ok) {
          return cache.put(url, res).catch(() => {});
        }
        return undefined;
      })
      .catch(() => {
        // Silent catch: network may be offline or slow; cached copy remains valid
      });
  }, 1200);
}

async function openCacheSafe(): Promise<Cache | null> {
  if (!isCacheStorageAvailable()) return null;
  try {
    return await window.caches.open(CACHE_NAME);
  } catch {
    return null;
  }
}

/**
 * Fetch and cache JSON data with Stale-While-Revalidate.
 * Throws Error on network failure if no cached copy exists.
 */
export async function fetchCachedJson<T>(url: string): Promise<T> {
  // 1. Try CacheStorage (scoped strictly to cache reads so HTTP errors never double-fetch)
  const cache = await openCacheSafe();
  if (cache) {
    try {
      const cached = await cache.match(url);
      if (cached && cached.ok) {
        revalidateInBackground(cache, url);
        return (await cached.json()) as T;
      }
    } catch {
      // Cache read/parse failed; fall through to network
    }
  }

  // 2. In-memory cache fallback (for non-secure contexts / blocked CacheStorage)
  if (!cache && MEMORY_CACHE.has(url)) {
    return MEMORY_CACHE.get(url) as T;
  }

  // 3. Single network fetch
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  if (cache) {
    void cache.put(url, res.clone()).catch(() => {});
    return (await res.json()) as T;
  }
  const data = (await res.json()) as T;
  MEMORY_CACHE.set(url, data);
  return data;
}

/**
 * Fetch and cache binary ArrayBuffer data (e.g. 2.5MB /data/buildings.bin).
 */
export async function fetchCachedBinary(url: string): Promise<ArrayBuffer> {
  const cache = await openCacheSafe();
  if (cache) {
    try {
      const cached = await cache.match(url);
      if (cached && cached.ok) {
        revalidateInBackground(cache, url);
        return await cached.arrayBuffer();
      }
    } catch {
      // Cache read failed; fall through to network
    }
  }

  if (!cache && MEMORY_CACHE.has(url)) {
    const cachedBuf = MEMORY_CACHE.get(url) as ArrayBuffer;
    return cachedBuf.slice(0);
  }

  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  if (cache) {
    void cache.put(url, res.clone()).catch(() => {});
    return await res.arrayBuffer();
  }
  const buf = await res.arrayBuffer();
  MEMORY_CACHE.set(url, buf);
  return buf.slice(0);
}

/**
 * Clear the client data cache (for debugging, testing, or hard resets).
 */
export async function purgeDataCache(): Promise<boolean> {
  MEMORY_CACHE.clear();
  if (!isCacheStorageAvailable()) return false;
  try {
    return await window.caches.delete(CACHE_NAME);
  } catch {
    return false;
  }
}
