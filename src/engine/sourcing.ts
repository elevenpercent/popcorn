/**
 * Candidate sourcing (network side of Algo 3).
 *  - 70% personal: /movie/{id}/recommendations from Loved films + /discover
 *    on the top weighted genres / keywords
 *  - 15% wildcards: acclaimed films OUTSIDE the user's usual genres
 *  - 15% the user's selected genre filter
 *  - Streaming & VPN-aware: when strict mode is active, discovers directly on
 *    exact home + rotating VPN hub provider IDs and post-filters after hydration.
 */
import type { Bucket, Candidate, GenreFilter, Movie, StreamingConfig, TasteProfile, ThemeFilter } from '../types';
import { discover, fromListItem, recommendations, type TmdbListItem } from '../api/tmdb';
import { FALLBACK_CATALOG } from '../data/fallbackCatalog';
import { genreName } from '../data/genres';
import { isVetoed, scoreMovie, topTags, weave, type MergedTaste } from './algo';
import {
  discoveryProviderParams,
  hasActiveProviderFilter,
  resolveAvailability,
} from './availability';

export interface BatchOptions {
  tmdbKey: string;
  profile: TasteProfile;
  mode: 'cold' | 'foryou';
  filter: GenreFilter;
  theme?: ThemeFilter | null;
  exclude: Set<number>;
  seeds: Movie[]; // loved films used as graph seeds
  hydrate: (m: Movie) => Promise<Movie>;
  veto?: MergedTaste;
  streaming?: StreamingConfig;
  size?: number;
  round?: number;
}

export const filterLabel = (f: GenreFilter) => f.ids.map(genreName).join(' + ');

const rand = (n: number) => 1 + Math.floor(Math.random() * n);
const shuffle = <T,>(a: T[]) => {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
};

const matchesFilter = (m: Movie, f: GenreFilter) => f.ids.every((g) => m.genres.includes(g));

function toCandidate(
  profile: TasteProfile,
  movie: Movie,
  bucket: Bucket,
  f: GenreFilter,
  streaming?: StreamingConfig,
  seedTitle?: string,
): Candidate {
  const { score, why } = scoreMovie(profile, movie, { bucket, seedTitle, filterLabel: filterLabel(f) });
  let finalScore = score;
  if (streaming && streaming.mode === 'boost' && hasActiveProviderFilter(streaming)) {
    const avail = resolveAvailability(movie, streaming);
    if (avail.status === 'home' || avail.status === 'vpn') {
      finalScore = Math.min(99, score + 6);
    }
  }
  return { movie, bucket, seedTitle, score: finalScore, why };
}

/* ------------------------------ Offline ----------------------------- */

function offlineBatch(o: BatchOptions): Candidate[] {
  const size = o.size ?? 20;
  let pool = FALLBACK_CATALOG.filter((m) => !o.exclude.has(m.id) && !(o.veto && isVetoed(m, o.veto)));
  if (o.veto && pool.length < 5) {
    pool = FALLBACK_CATALOG.filter(
      (m) =>
        !o.exclude.has(m.id) &&
        !m.keywords.some((k) => o.veto!.vetoKeywords.has(k.name)) &&
        !(m.director && o.veto!.vetoDirectors.has(m.director)),
    );
  }

  if (o.theme) {
    const matched = pool.filter((m) =>
      o.theme!.kind === 'keyword'
        ? m.keywords.some((k) => k.id === o.theme!.id || k.name === o.theme!.label.toLowerCase())
        : m.genres.includes(o.theme!.id),
    );
    return matched
      .map((m) => toCandidate(o.profile, m, 'filter', o.filter, o.streaming))
      .sort((a, b) => b.score - a.score || b.movie.voteAverage - a.movie.voteAverage)
      .slice(0, size);
  }

  if (o.mode === 'cold') {
    const inFilter = pool.filter((m) => matchesFilter(m, o.filter));
    return inFilter
      .map((m) => toCandidate(o.profile, m, 'filter', o.filter, o.streaming))
      .sort((a, b) => b.score - a.score || b.movie.voteAverage - a.movie.voteAverage)
      .slice(0, size);
  }

  const topGenres = new Set(topTags(o.profile.genres, 3).map(([g]) => Number(g)));
  const personal: Candidate[] = [];
  const wild: Candidate[] = [];
  const filt: Candidate[] = [];
  for (const m of pool) {
    // simulated graph edge: shares a director or a keyword with a loved film
    const seed = o.seeds.find(
      (s) => (s.director && s.director === m.director) || s.keywords.some((k) => m.keywords.some((x) => x.name === k.name)),
    );
    if (seed) personal.push(toCandidate(o.profile, m, 'graph', o.filter, o.streaming, seed.title));
    else if (topGenres.size && !m.genres.some((g) => topGenres.has(g)) && m.voteAverage >= 7.6)
      wild.push(toCandidate(o.profile, m, 'wildcard', o.filter, o.streaming));
    else if (matchesFilter(m, o.filter)) filt.push(toCandidate(o.profile, m, 'filter', o.filter, o.streaming));
    else personal.push(toCandidate(o.profile, m, 'personal', o.filter, o.streaming));
  }
  return weave(personal, wild, filt, size);
}

/* ------------------------------- TMDB ------------------------------- */

async function safe<T>(p: Promise<T>, fallback: T): Promise<T> {
  try {
    return await p;
  } catch (e) {
    console.warn('[sourcing]', e);
    return fallback;
  }
}

export async function buildBatch(o: BatchOptions): Promise<Candidate[]> {
  if (!o.tmdbKey) return offlineBatch(o);
  const size = o.size ?? 20;
  const round = o.round ?? 0;
  const key = o.tmdbKey;
  const used = new Set(o.exclude);
  const take = (items: TmdbListItem[]) =>
    items.filter((r) => {
      if (used.has(r.id)) return false;
      if (o.veto && r.genre_ids.some((g) => o.veto!.vetoGenres.has(String(g)))) return false;
      used.add(r.id);
      return true;
    });
  const hydrateAll = (ms: Movie[]) => Promise.all(ms.map((m) => safe(o.hydrate(m), m)));
  const notVetoed = (m: Movie) => !(o.veto && isVetoed(m, o.veto));

  const strict = !!(o.streaming && o.streaming.mode === 'strict' && hasActiveProviderFilter(o.streaming));
  const { homeQuery, vpnQuery } = o.streaming ? discoveryProviderParams(o.streaming, round) : { homeQuery: null, vpnQuery: null };
  const provParams = strict && homeQuery ? homeQuery : {};
  const matchesStreaming = (m: Movie) => {
    if (!strict || !o.streaming) return true;
    const avail = resolveAvailability(m, o.streaming);
    return avail.status === 'home' || avail.status === 'vpn';
  };

  if (o.theme) {
    const themeParam: Record<string, string> =
      o.theme.kind === 'keyword'
        ? { with_keywords: String(o.theme.id) }
        : { with_genres: String(o.theme.id) };
    const [p1, p2] = await Promise.all([
      safe(
        discover(key, {
          ...provParams,
          ...themeParam,
          sort_by: 'vote_count.desc',
          'vote_count.gte': '80',
          page: String(round * 2 + 1),
        }),
        { items: [] as TmdbListItem[], totalPages: 0 },
      ),
      safe(
        discover(key, {
          ...provParams,
          ...themeParam,
          sort_by: 'popularity.desc',
          'vote_count.gte': '80',
          page: String(round * 2 + 2),
        }),
        { items: [] as TmdbListItem[], totalPages: 0 },
      ),
    ]);
    const combinedRaw = take([...p1.items, ...p2.items]).slice(0, size + 4).map(fromListItem);
    const hydrated = (await hydrateAll(combinedRaw)).filter(notVetoed);
    const strictlyFiltered = hydrated.filter(matchesStreaming);
    const chosen = strict && strictlyFiltered.length >= 2 ? strictlyFiltered : hydrated;
    const out = chosen
      .map((m) => ({
        ...toCandidate(o.profile, m, 'filter', o.filter, o.streaming),
        why: `Theme · ${o.theme!.label}`,
      }))
      .sort((a, b) => b.score - a.score || b.movie.voteAverage - a.movie.voteAverage);
    return out.length ? out.slice(0, size) : offlineBatch(o);
  }

  if (o.mode === 'cold') {
    const genreParam = o.filter.ids.join(',');
    const p1 = String(round * 2 + 1);
    const p2 = String(round * 2 + 2);
    const [homeP1, homeP2, vpnRes] = await Promise.all([
      safe(
        discover(key, {
          ...provParams,
          with_genres: genreParam,
          sort_by: 'vote_count.desc',
          page: p1,
        }),
        { items: [] as TmdbListItem[], totalPages: 0 },
      ),
      safe(
        discover(key, {
          ...provParams,
          with_genres: genreParam,
          sort_by: 'popularity.desc',
          'vote_average.gte': '6.5',
          page: p2,
        }),
        { items: [] as TmdbListItem[], totalPages: 0 },
      ),
      strict && vpnQuery
        ? safe(
            discover(key, {
              ...vpnQuery.params,
              with_genres: genreParam,
              sort_by: 'vote_count.desc',
              page: String(round + 1),
            }),
            { items: [] as TmdbListItem[], totalPages: 0 },
          )
        : Promise.resolve({ items: [] as TmdbListItem[], totalPages: 0 }),
    ]);

    const combinedRaw = take([...homeP1.items, ...homeP2.items, ...vpnRes.items])
      .filter((r) => o.filter.ids.every((g) => r.genre_ids.includes(g)))
      .slice(0, size + 6)
      .map(fromListItem);
    const hydrated = (await hydrateAll(combinedRaw)).filter((m) => notVetoed(m) && matchesFilter(m, o.filter));
    const strictlyFiltered = hydrated.filter(matchesStreaming);
    const chosen = strict && strictlyFiltered.length >= 2 ? strictlyFiltered : hydrated;
    const out = chosen
      .map((m) => toCandidate(o.profile, m, 'filter', o.filter, o.streaming))
      .sort((a, b) => b.score - a.score || b.movie.voteAverage - a.movie.voteAverage);
    return out.length ? out.slice(0, size) : offlineBatch(o);
  }

  const topGenres = topTags(o.profile.genres, 3).map(([g]) => g);
  const topKw = topTags(o.profile.keywords, 6)
    .map(([k]) => o.profile.kwIds[k])
    .filter(Boolean)
    .slice(0, 3);
  const seeds = shuffle(o.seeds).slice(0, 3);

  const [graphLists, byGenre, byKw, wild, filt, vpnPull] = await Promise.all([
    Promise.all(seeds.map((s) => safe(recommendations(key, s.id), [] as TmdbListItem[]))),
    topGenres.length
      ? safe(
          discover(key, {
            ...provParams,
            with_genres: topGenres.slice(0, 2).join('|'),
            page: String(rand(3) + round),
          }),
          { items: [] as TmdbListItem[], totalPages: 0 },
        )
      : safe(
          discover(key, {
            ...provParams,
            sort_by: 'popularity.desc',
            'vote_average.gte': '7.2',
            'vote_count.gte': strict ? '350' : '900',
            page: String(round + 1),
          }),
          { items: [] as TmdbListItem[], totalPages: 0 },
        ),
    topKw.length
      ? safe(
          discover(key, {
            ...provParams,
            with_keywords: topKw.join('|'),
            page: String(rand(2)),
          }),
          { items: [] as TmdbListItem[], totalPages: 0 },
        )
      : Promise.resolve({ items: [] as TmdbListItem[], totalPages: 0 }),
    safe(
      discover(key, {
        ...provParams,
        without_genres: topGenres.join(','),
        sort_by: 'vote_average.desc',
        'vote_count.gte': strict ? '500' : '1500',
        page: String(rand(5)),
      }),
      { items: [] as TmdbListItem[], totalPages: 0 },
    ),
    safe(
      discover(key, {
        ...provParams,
        with_genres: o.filter.ids.join(','),
        page: String(rand(4) + round),
      }),
      { items: [] as TmdbListItem[], totalPages: 0 },
    ),
    strict && vpnQuery
      ? safe(
          discover(key, {
            ...vpnQuery.params,
            ...(topGenres.length ? { with_genres: topGenres.slice(0, 2).join('|') } : {}),
            page: String(rand(3) + round),
          }),
          { items: [] as TmdbListItem[], totalPages: 0 },
        )
      : Promise.resolve({ items: [] as TmdbListItem[], totalPages: 0 }),
  ]);

  // Graph candidates remember which loved film seeded them.
  const graphMovies: { m: Movie; seed: string }[] = [];
  graphLists.forEach((list, i) => take(list).forEach((r) => graphMovies.push({ m: fromListItem(r), seed: seeds[i].title })));
  const personalRaw = [...take(byGenre.items), ...take(byKw.items), ...take(vpnPull.items)].map(fromListItem);

  // Pre-rank on cheap list data, then hydrate only what we'll likely show.
  const pre = (m: Movie) => scoreMovie(o.profile, m).score;
  const graphTop = graphMovies.sort((a, b) => pre(b.m) - pre(a.m)).slice(0, strict ? 12 : 10);
  const personalTop = personalRaw.sort((a, b) => pre(b) - pre(a)).slice(0, strict ? 16 : Math.max(6, 18 - graphTop.length));
  const wildTop = shuffle(take(wild.items)).slice(0, strict ? 6 : 5).map(fromListItem);
  const filtTop = take(filt.items).slice(0, strict ? 6 : 5).map(fromListItem);

  const [gH, pH, wH, fH] = await Promise.all([
    hydrateAll(graphTop.map((g) => g.m)),
    hydrateAll(personalTop),
    hydrateAll(wildTop),
    hydrateAll(filtTop),
  ]);

  const gAll = gH.map((m, i) => ({ m, seed: graphTop[i].seed })).filter(({ m }) => notVetoed(m));
  const pAll = pH.filter(notVetoed);
  const wAll = wH.filter(notVetoed);
  const fAll = fH.filter(notVetoed);

  const strictCount =
    gAll.filter(({ m }) => matchesStreaming(m)).length +
    pAll.filter(matchesStreaming).length +
    wAll.filter(matchesStreaming).length +
    fAll.filter(matchesStreaming).length;

  const useStrictPost = strict && strictCount >= 2;

  const personal = [
    ...gAll
      .filter(({ m }) => !useStrictPost || matchesStreaming(m))
      .map(({ m, seed }) => toCandidate(o.profile, m, 'graph', o.filter, o.streaming, seed)),
    ...pAll
      .filter((m) => !useStrictPost || matchesStreaming(m))
      .map((m) => toCandidate(o.profile, m, 'personal', o.filter, o.streaming)),
  ];
  const wildC = wAll
    .filter((m) => !useStrictPost || matchesStreaming(m))
    .map((m) => toCandidate(o.profile, m, 'wildcard', o.filter, o.streaming));
  const filtC = fAll
    .filter((m) => !useStrictPost || matchesStreaming(m))
    .map((m) => toCandidate(o.profile, m, 'filter', o.filter, o.streaming));

  const out = weave(personal, wildC, filtC, size);
  return out.length ? out : offlineBatch(o);
}
