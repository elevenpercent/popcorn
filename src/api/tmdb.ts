import type { Movie, RegionProviders } from '../types';
import { registerProviderNames } from '../data/providers';

const API = 'https://api.themoviedb.org/3';
export const IMG = 'https://image.tmdb.org/t/p';

export const posterUrl = (path: string | null, size: 'w92' | 'w185' | 'w342' | 'w780' = 'w780') =>
  path ? `${IMG}/${size}${path}` : null;

export const backdropUrl = (path: string | null | undefined, size: 'w780' | 'w1280' = 'w1280') =>
  path ? `${IMG}/${size}${path}` : null;

/** Base filters applied to every discovery query. */
export const BASE_FILTERS = {
  with_original_language: 'en',
  include_adult: 'false',
  'vote_count.gte': '150',
  'vote_average.gte': '5.8',
};

export interface TmdbListItem {
  id: number;
  title: string;
  release_date?: string;
  poster_path: string | null;
  backdrop_path?: string | null;
  overview: string;
  genre_ids: number[];
  vote_average: number;
  vote_count: number;
  original_language: string;
  adult: boolean;
}

interface TmdbProviderObj {
  provider_id: number;
  provider_name: string;
  logo_path?: string | null;
}

interface TmdbRegionProviders {
  flatrate?: TmdbProviderObj[];
  free?: TmdbProviderObj[];
  ads?: TmdbProviderObj[];
  rent?: TmdbProviderObj[];
  buy?: TmdbProviderObj[];
}

/** Accepts either a v3 API key or a v4 read-access token (JWT). */
async function tmdb<T>(key: string, path: string, params: Record<string, string> = {}): Promise<T> {
  const isBearer = key.length > 60 || key.startsWith('ey');
  const qs = new URLSearchParams(params);
  if (!isBearer) qs.set('api_key', key);
  const res = await fetch(`${API}${path}?${qs}`, {
    headers: isBearer ? { Authorization: `Bearer ${key}`, accept: 'application/json' } : { accept: 'application/json' },
  });
  if (!res.ok) throw new Error(`TMDB ${res.status} on ${path}`);
  return res.json() as Promise<T>;
}

export async function validateKey(key: string) {
  try {
    await tmdb(key, '/configuration');
    return true;
  } catch {
    return false;
  }
}

export function fromListItem(r: TmdbListItem): Movie {
  return {
    id: r.id,
    title: r.title,
    year: r.release_date ? Number(r.release_date.slice(0, 4)) : 0,
    runtime: null,
    posterPath: r.poster_path,
    backdropPath: r.backdrop_path ?? null,
    overview: r.overview,
    genres: r.genre_ids ?? [],
    keywords: [],
    director: null,
    cast: [],
    voteAverage: r.vote_average,
    voteCount: r.vote_count,
    detailed: false,
  };
}

/** Client-side guard for endpoints that don't accept language/vote filters. */
export const passesBaseFilters = (r: TmdbListItem) =>
  r.original_language === 'en' && !r.adult && r.vote_count >= 150 && !!r.poster_path;

export async function discover(key: string, params: Record<string, string>) {
  const data = await tmdb<{ results: TmdbListItem[]; total_pages: number }>(key, '/discover/movie', {
    ...BASE_FILTERS,
    sort_by: 'popularity.desc',
    ...params,
  });
  return { items: data.results.filter(passesBaseFilters), totalPages: data.total_pages };
}

export async function recommendations(key: string, movieId: number) {
  const data = await tmdb<{ results: TmdbListItem[] }>(key, `/movie/${movieId}/recommendations`, { page: '1' });
  return data.results.filter(passesBaseFilters);
}

/** Live movie search (allows foreign classics when searched explicitly). */
export async function searchMovies(key: string, query: string): Promise<Movie[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const data = await tmdb<{ results: TmdbListItem[] }>(key, '/search/movie', {
    query: trimmed,
    include_adult: 'false',
    page: '1',
  });
  return data.results
    .filter((r) => !r.adult && !!r.poster_path)
    .sort((a, b) => {
      const aEn = a.original_language === 'en' ? 1 : 0;
      const bEn = b.original_language === 'en' ? 1 : 0;
      if (aEn !== bEn) return bEn - aEn;
      return b.vote_count - a.vote_count;
    })
    .slice(0, 15)
    .map(fromListItem);
}

/** Fetch all available movie streaming providers for a specific ISO region. */
export async function fetchRegionProviders(key: string, region: string): Promise<{ id: number; name: string }[]> {
  const data = await tmdb<{ results: { provider_id: number; provider_name: string; display_priority?: number }[] }>(
    key,
    '/watch/providers/movie',
    { watch_region: region },
  );
  registerProviderNames(data.results ?? []);
  return (data.results ?? [])
    .slice()
    .sort((a, b) => (a.display_priority ?? 999) - (b.display_priority ?? 999))
    .map((p) => ({ id: p.provider_id, name: p.provider_name.trim() }));
}

function parseWatchProviders(raw?: Record<string, TmdbRegionProviders>): Record<string, RegionProviders> {
  if (!raw) return {};
  const out: Record<string, RegionProviders> = {};
  const dedup = (arr?: TmdbProviderObj[]) => {
    if (!arr?.length) return undefined;
    registerProviderNames(arr);
    const ids = Array.from(new Set(arr.map((p) => p.provider_id)));
    return ids.length ? ids : undefined;
  };
  for (const [region, entry] of Object.entries(raw)) {
    const sub = dedup(entry.flatrate);
    const free = dedup([...(entry.free ?? []), ...(entry.ads ?? [])]);
    const rentBuy = dedup([...(entry.rent ?? []), ...(entry.buy ?? [])]);
    if (sub || free || rentBuy) {
      const compact: RegionProviders = {};
      if (sub) compact.sub = sub;
      if (free) compact.free = free;
      if (rentBuy) compact.rentBuy = rentBuy;
      out[region] = compact;
    }
  }
  return out;
}

interface TmdbDetail {
  id: number;
  title: string;
  release_date?: string;
  runtime: number | null;
  poster_path: string | null;
  backdrop_path?: string | null;
  overview: string;
  genres: { id: number; name: string }[];
  vote_average: number;
  vote_count: number;
  keywords?: { keywords: { id: number; name: string }[] };
  credits?: { cast: { name: string; order: number }[]; crew: { name: string; job: string }[] };
  'watch/providers'?: { results?: Record<string, TmdbRegionProviders> };
  videos?: { results?: { site: string; type: string; key: string; official?: boolean }[] };
  reviews?: {
    results?: {
      id: string;
      author: string;
      author_details?: { name?: string; username?: string; rating?: number | null };
      content: string;
      created_at?: string;
    }[];
  };
}

/** Single-call detail fetch including keywords, credits, 100+ country watch/providers, YouTube clips, and reviews. */
export async function movieDetail(key: string, id: number): Promise<Movie> {
  const d = await tmdb<TmdbDetail>(key, `/movie/${id}`, {
    append_to_response: 'keywords,credits,watch/providers,videos,reviews',
  });
  const yt = (d.videos?.results ?? []).filter((v) => v.site === 'YouTube' && v.key);
  const byType = (type: string) => {
    const matches = yt.filter((v) => v.type === type);
    return matches.find((v) => v.official) ?? matches[0] ?? null;
  };
  const clip = byType('Clip');
  const teaser = byType('Teaser');
  const officialTrailer = byType('Trailer');
  const bestClip = clip ?? teaser ?? officialTrailer;
  const clipKind: Movie['clipKind'] = clip ? 'clip' : teaser ? 'teaser' : officialTrailer ? 'trailer' : null;

  const reviews = (d.reviews?.results ?? [])
    .filter((r) => r.content && r.content.trim().length > 24)
    .slice(0, 4)
    .map((r) => ({
      id: r.id,
      author: r.author_details?.name || r.author || r.author_details?.username || 'Viewer',
      rating: typeof r.author_details?.rating === 'number' ? r.author_details.rating : null,
      content: r.content.trim(),
      createdAt: r.created_at ? r.created_at.slice(0, 10) : '',
    }));

  return {
    id: d.id,
    title: d.title,
    year: d.release_date ? Number(d.release_date.slice(0, 4)) : 0,
    runtime: d.runtime,
    posterPath: d.poster_path,
    backdropPath: d.backdrop_path ?? null,
    overview: d.overview,
    genres: d.genres.map((g) => g.id),
    keywords: (d.keywords?.keywords ?? []).slice(0, 14).map((k) => ({ id: k.id, name: k.name.toLowerCase() })),
    director: d.credits?.crew.find((c) => c.job === 'Director')?.name ?? null,
    cast: (d.credits?.cast ?? [])
      .sort((a, b) => a.order - b.order)
      .slice(0, 3)
      .map((c) => c.name),
    voteAverage: d.vote_average,
    voteCount: d.vote_count,
    detailed: true,
    watchProviders: parseWatchProviders(d['watch/providers']?.results),
    trailerKey: officialTrailer ? officialTrailer.key : null,
    clipKey: bestClip ? bestClip.key : null,
    clipKind,
    reviews,
  };
}
