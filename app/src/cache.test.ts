import { describe, expect, it, beforeEach, mock } from 'bun:test';
import { fetchCachedJson, fetchCachedBinary, purgeDataCache } from './cache';

describe('client cache module', () => {
  beforeEach(async () => {
    await purgeDataCache();
  });

  it('fetches and caches JSON in memory fallback when CacheStorage is unavailable', async () => {
    let fetchCount = 0;
    const testData = { name: 'Manggarai', code: 'MRI' };

    // Mock global fetch
    const originalFetch = globalThis.fetch;
    globalThis.fetch = mock(async () => {
      fetchCount++;
      return new Response(JSON.stringify(testData), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as unknown as typeof fetch;

    try {
      const first = await fetchCachedJson<{ name: string; code: string }>('/data/test.json');
      expect(first).toEqual(testData);
      expect(fetchCount).toBe(1);

      // Second call should return cached data without additional network fetch
      const second = await fetchCachedJson<{ name: string; code: string }>('/data/test.json');
      expect(second).toEqual(testData);
      expect(fetchCount).toBe(1);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('fetches and caches binary ArrayBuffer in memory fallback', async () => {
    let fetchCount = 0;
    const rawBytes = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    const originalFetch = globalThis.fetch;
    globalThis.fetch = mock(async () => {
      fetchCount++;
      return new Response(rawBytes.buffer, {
        status: 200,
        headers: { 'Content-Type': 'application/octet-stream' },
      });
    }) as unknown as typeof fetch;

    try {
      const buf1 = await fetchCachedBinary('/data/test.bin');
      const buf2 = await fetchCachedBinary('/data/test.bin');
      expect(new Uint8Array(buf1)).toEqual(rawBytes);
      expect(new Uint8Array(buf2)).toEqual(rawBytes);
      expect(fetchCount).toBe(1);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('throws on HTTP failure without double-fetching when CacheStorage is active', async () => {
    let fetchCount = 0;
    const store = new Map<string, Response>();
    const fakeCache = {
      match: async (url: string) => store.get(url),
      put: async (url: string, res: Response) => {
        store.set(url, res);
      },
    };
    const originalFetch = globalThis.fetch;
    const originalWindow = (globalThis as Record<string, unknown>).window;
    (globalThis as Record<string, unknown>).window = {
      caches: {
        open: async () => fakeCache,
        delete: async () => {
          store.clear();
          return true;
        },
      },
    };
    globalThis.fetch = mock(async () => {
      fetchCount++;
      return new Response('Not Found', { status: 404 });
    }) as unknown as typeof fetch;

    try {
      await expect(fetchCachedJson('/data/missing.json')).rejects.toThrow('HTTP 404');
      expect(fetchCount).toBe(1);
    } finally {
      globalThis.fetch = originalFetch;
      if (originalWindow === undefined) {
        delete (globalThis as Record<string, unknown>).window;
      } else {
        (globalThis as Record<string, unknown>).window = originalWindow;
      }
    }
  });

  it('handles CacheStorage hit and quota rejection gracefully', async () => {
    let fetchCount = 0;
    const store = new Map<string, Response>();
    let failPut = true;
    const fakeCache = {
      match: async (url: string) => store.get(url)?.clone(),
      put: async (url: string, res: Response) => {
        if (failPut) throw new Error('QuotaExceededError');
        store.set(url, res);
      },
    };
    const originalFetch = globalThis.fetch;
    const originalWindow = (globalThis as Record<string, unknown>).window;
    (globalThis as Record<string, unknown>).window = {
      caches: {
        open: async () => fakeCache,
        delete: async () => true,
      },
    };
    globalThis.fetch = mock(async () => {
      fetchCount++;
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as unknown as typeof fetch;

    try {
      // Miss with quota failure on put should still return parsed JSON without unhandled rejection
      const r1 = await fetchCachedJson<{ ok: boolean }>('/data/quota.json');
      expect(r1).toEqual({ ok: true });
      expect(fetchCount).toBe(1);

      // Populate cache and verify hit serves immediately
      failPut = false;
      store.set('/data/cached.json', new Response(JSON.stringify({ ok: true }), { status: 200 }));
      const r2 = await fetchCachedJson<{ ok: boolean }>('/data/cached.json');
      expect(r2).toEqual({ ok: true });
      expect(fetchCount).toBe(1);
    } finally {
      globalThis.fetch = originalFetch;
      if (originalWindow === undefined) {
        delete (globalThis as Record<string, unknown>).window;
      } else {
        (globalThis as Record<string, unknown>).window = originalWindow;
      }
    }
  });
});
