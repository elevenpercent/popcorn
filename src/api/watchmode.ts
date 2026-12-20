/**
 * Watchmode direct deep-link & pricing client.
 * Quota-conscious: regions and per-movie source lists are cached in IndexedDB
 * for 7 days, and sources are only fetched on demand when DetailsSheet opens.
 */
import { kvGet, kvSet } from '../db/idb';

const API = 'https://api.watchmode.com/v1';
const TTL_MS = 7 * 24 * 60 * 60 * 1000;
const TIMEOUT_MS = 8000;

export interface WatchmodeLink {
  sourceId: number;
  name: string;
  cleanName: string;
  isAddonChannel: boolean;
  type: 'sub' | 'free' | 'rent' | 'buy';
  region: string;
  webUrl: string;
  format: string | null;
  price: number | null;
}

interface RawRegion {
  country: string;
  plan_enabled?: boolean;
}

interface RawSource {
  source_id: number;
  name: string;
  type: string;
  region: string;
  web_url?: string | null;
  format?: string | null;
  price?: number | null;
}

const FORMAT_RANK: Record<string, number> = { '4K': 3, HD: 2, SD: 1 };

async function fetchJson<T>(url: string): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`Watchmode ${res.status}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

export async function validateWatchmodeKey(apiKey: string): Promise<boolean> {
  if (!apiKey.trim()) return false;
  try {
    const data = await fetchJson<RawRegion[]>(`${API}/regions/?apiKey=${encodeURIComponent(apiKey.trim())}`);
    return Array.isArray(data) && data.length > 0;
  } catch {
    return false;
  }
}

export async function getEnabledWatchmodeRegions(apiKey: string): Promise<Set<string>> {
  const cached = await kvGet<{ ts: number; regions: string[] }>('wm_regions');
  if (cached && Date.now() - cached.ts < TTL_MS) {
    return new Set(cached.regions);
  }
  try {
    const data = await fetchJson<RawRegion[]>(`${API}/regions/?apiKey=${encodeURIComponent(apiKey)}`);
    const enabled = Array.isArray(data)
      ? data.filter((r) => r.plan_enabled === true).map((r) => r.country.toUpperCase())
      : [];
    await kvSet('wm_regions', { ts: Date.now(), regions: enabled });
    return new Set(enabled);
  } catch (e) {
    console.warn('[watchmode] regions lookup failed:', e);
    return new Set(cached?.regions ?? []);
  }
}

function normalizeName(name: string): { cleanName: string; isAddonChannel: boolean } {
  const isAddonChannel = /\(via amazon|\(via apple|\(via hulu|amazon channel|apple tv channel|roku channel/i.test(name);
  const cleanName = name
    .replace(/\(Via Amazon Prime\)/i, '(Prime Add-on)')
    .replace(/\(Via Apple TV\)/i, '(Apple Add-on)')
    .replace(/\(Via Hulu\)/i, '(Hulu Add-on)')
    .replace(/\s*Amazon Channel\s*$/i, ' (Prime Add-on)')
    .replace(/\s*Apple TV Channel\s*$/i, ' (Apple Add-on)')
    .replace(/\s*Roku Channel\s*$/i, ' (Roku Add-on)')
    .trim();
  return { cleanName, isAddonChannel };
}

export async function getWatchmodeSources(
  apiKey: string,
  tmdbMovieId: number,
  regions: string[],
): Promise<WatchmodeLink[]> {
  if (!apiKey.trim() || !regions.length) return [];
  const enabled = await getEnabledWatchmodeRegions(apiKey.trim());
  const valid = Array.from(new Set(regions.map((r) => r.toUpperCase()))).filter((r) => enabled.has(r));
  if (!valid.length) return [];

  const cacheKey = `wm_src:${tmdbMovieId}:${valid.slice().sort().join(',')}`;
  const cached = await kvGet<{ ts: number; links: WatchmodeLink[] }>(cacheKey);
  if (cached && Date.now() - cached.ts < TTL_MS) return cached.links;

  try {
    const raw = await fetchJson<RawSource[]>(
      `${API}/title/movie-${tmdbMovieId}/sources/?apiKey=${encodeURIComponent(apiKey.trim())}&regions=${valid.join(',')}`,
    );
    if (!Array.isArray(raw)) return [];

    const best = new Map<string, WatchmodeLink>();
    for (const s of raw) {
      if (!s.web_url || !s.web_url.startsWith('https://')) continue;
      if (s.type !== 'sub' && s.type !== 'free' && s.type !== 'rent' && s.type !== 'buy') continue;
      const { cleanName, isAddonChannel } = normalizeName(s.name ?? '');
      const key = `${cleanName.toLowerCase()}|${s.type}|${s.region}`;
      const candidate: WatchmodeLink = {
        sourceId: s.source_id,
        name: s.name,
        cleanName,
        isAddonChannel,
        type: s.type,
        region: s.region,
        webUrl: s.web_url,
        format: s.format ?? null,
        price: typeof s.price === 'number' ? s.price : null,
      };
      const prev = best.get(key);
      if (!prev) {
        best.set(key, candidate);
        continue;
      }
      const cRank = FORMAT_RANK[candidate.format ?? ''] ?? 0;
      const pRank = FORMAT_RANK[prev.format ?? ''] ?? 0;
      const cPrice = candidate.price ?? Infinity;
      const pPrice = prev.price ?? Infinity;
      if (cPrice < pPrice || (cPrice === pPrice && cRank > pRank)) {
        best.set(key, candidate);
      }
    }

    const typeOrder: Record<WatchmodeLink['type'], number> = { sub: 0, free: 1, rent: 2, buy: 3 };
    const links = Array.from(best.values()).sort(
      (a, b) =>
        typeOrder[a.type] - typeOrder[b.type] ||
        Number(a.isAddonChannel) - Number(b.isAddonChannel) ||
        (a.price ?? 0) - (b.price ?? 0),
    );
    await kvSet(cacheKey, { ts: Date.now(), links });
    return links;
  } catch (e) {
    console.warn('[watchmode] sources lookup failed:', e);
    return cached?.links ?? [];
  }
}
