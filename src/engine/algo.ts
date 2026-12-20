/**
 * Popcorn recommendation engine — LOCAL MATH ONLY.
 * No network calls live here (TMDB sourcing is in ./sourcing.ts and the
 * Gemini reranker is in ./aiReranker.ts).
 *
 * Signals combined into a single 0–99 Match Score:
 *   1. Explicit taste vector (content-based) — genres, keywords, director,
 *      top-3 cast, decade, vote-average bucket.
 *   2. Implicit behavioural signals — dwell time / detail opens.
 *   3. TMDB graph + epsilon-greedy exploration — bucket bonuses + weaving.
 *   (4. Optional AI vibe reranker lives in aiReranker.ts.)
 */
import type {
  AnyAction,
  Bucket,
  Candidate,
  ExplicitAction,
  Movie,
  TasteProfile,
  WeightMap,
} from '../types';
import { genreName } from '../data/genres';

/* ------------------------------------------------------------------ */
/* 1. Explicit + 2. implicit signal weights                            */
/* ------------------------------------------------------------------ */

export const ACTION_WEIGHTS: Record<AnyAction, number> = {
  love: 3.0,
  save: 1.5,
  like: 1.0,
  skip: -0.5,
  hate: -3.0,
  dwell_short: -0.25, // scrolled past in < 1.5s
  dwell_long: 0.3, // paused > 4s
  open_details: 0.3,
};

export const DWELL_SHORT_MS = 1500;
export const DWELL_LONG_MS = 4000;

/** How strongly each feature family absorbs a signal. */
const FEATURE_GAIN = {
  genres: 1.0,
  keywords: 0.6,
  director: 1.0,
  cast: 0.7,
  decade: 0.5,
  rating: 0.5,
};

/** How much each feature family contributes to the final match. */
const SCORE_MIX = {
  genres: 0.28,
  keywords: 0.24,
  directors: 0.14,
  cast: 0.1,
  decades: 0.08,
  ratings: 0.08,
};

export const emptyProfile = (): TasteProfile => ({
  genres: {},
  keywords: {},
  kwIds: {},
  directors: {},
  cast: {},
  decades: {},
  ratings: {},
  explicitCount: 0,
  updatedAt: Date.now(),
});

export const decadeOf = (year: number) => (year ? `${Math.floor(year / 10) * 10}s` : 'unknown');
/** Half-point rating buckets: 6.5, 7.0, 7.5 … */
export const ratingBucket = (v: number) => (Math.floor(v * 2) / 2).toFixed(1);

const bump = (m: WeightMap, key: string | null | undefined, delta: number) => {
  if (!key) return;
  const next = (m[key] ?? 0) + delta;
  // keep the map tidy — tiny weights are noise
  if (Math.abs(next) < 0.01) delete m[key];
  else m[key] = Math.round(next * 1000) / 1000;
};

/** Pure: returns a new profile with `weight` applied to every tag of `movie`. */
export function applySignal(profile: TasteProfile, movie: Movie, weight: number, explicit: boolean): TasteProfile {
  const p: TasteProfile = {
    genres: { ...profile.genres },
    keywords: { ...profile.keywords },
    kwIds: { ...profile.kwIds },
    directors: { ...profile.directors },
    cast: { ...profile.cast },
    decades: { ...profile.decades },
    ratings: { ...profile.ratings },
    explicitCount: profile.explicitCount + (explicit ? 1 : 0),
    updatedAt: Date.now(),
  };
  for (const g of movie.genres) bump(p.genres, String(g), weight * FEATURE_GAIN.genres);
  for (const k of movie.keywords.slice(0, 8)) {
    bump(p.keywords, k.name, weight * FEATURE_GAIN.keywords);
    if (k.id) p.kwIds[k.name] = k.id;
  }
  bump(p.directors, movie.director, weight * FEATURE_GAIN.director);
  for (const c of movie.cast.slice(0, 3)) bump(p.cast, c, weight * FEATURE_GAIN.cast);
  bump(p.decades, decadeOf(movie.year), weight * FEATURE_GAIN.decade);
  bump(p.ratings, ratingBucket(movie.voteAverage), weight * FEATURE_GAIN.rating);
  return p;
}

export const applyAction = (profile: TasteProfile, movie: Movie, action: AnyAction) =>
  applySignal(profile, movie, ACTION_WEIGHTS[action], isExplicit(action));

export const isExplicit = (a: AnyAction): a is ExplicitAction =>
  a === 'love' || a === 'save' || a === 'like' || a === 'skip' || a === 'hate';

/** Implicit dwell classification for a card that was scrolled away from. */
export function classifyDwell(dwellMs: number, actedOn: boolean): AnyAction | null {
  if (dwellMs > DWELL_LONG_MS) return 'dwell_long';
  if (!actedOn && dwellMs < DWELL_SHORT_MS) return 'dwell_short';
  return null;
}

/* ------------------------------------------------------------------ */
/* Scoring                                                             */
/* ------------------------------------------------------------------ */

/** Squash a raw accumulated weight into [-1, 1]. */
const squash = (w: number | undefined) => (w ? Math.tanh(w / 3) : 0);

/** Family score: sum of squashed weights / sqrt(n) so many weak tags don't dominate. */
function family(map: WeightMap, keys: string[]): { v: number; best?: [string, number]; worst?: [string, number] } {
  if (!keys.length) return { v: 0 };
  let sum = 0;
  let best: [string, number] | undefined;
  let worst: [string, number] | undefined;
  for (const k of keys) {
    const s = squash(map[k]);
    sum += s;
    if (s > 0 && (!best || s > best[1])) best = [k, s];
    if (s < 0 && (!worst || s < worst[1])) worst = [k, s];
  }
  return { v: Math.max(-1, Math.min(1, sum / Math.sqrt(keys.length))), best, worst };
}

export interface ScoreContext {
  bucket?: Bucket;
  seedTitle?: string;
  filterLabel?: string;
}

export interface ScoreResult {
  score: number;
  why: string;
}

const BUCKET_BONUS: Record<Bucket, number> = {
  graph: 0.12, // TMDB graph neighbour of a Loved film
  personal: 0.04,
  filter: 0,
  wildcard: 0,
  cold: 0,
};

export function scoreMovie(profile: TasteProfile, m: Movie, ctx: ScoreContext = {}): ScoreResult {
  const g = family(profile.genres, m.genres.map(String));
  const k = family(profile.keywords, m.keywords.map((x) => x.name));
  const d = family(profile.directors, m.director ? [m.director] : []);
  const c = family(profile.cast, m.cast);
  const dec = family(profile.decades, [decadeOf(m.year)]);
  const r = family(profile.ratings, [ratingBucket(m.voteAverage)]);

  const raw =
    SCORE_MIX.genres * g.v +
    SCORE_MIX.keywords * k.v +
    SCORE_MIX.directors * d.v +
    SCORE_MIX.cast * c.v +
    SCORE_MIX.decades * dec.v +
    SCORE_MIX.ratings * r.v;

  // Quality prior keeps cold-start scores sensible.
  const quality = Math.max(-1, Math.min(1, (m.voteAverage - 6.5) / 2.5)) * 0.1;
  const bonus = ctx.bucket ? BUCKET_BONUS[ctx.bucket] : 0;
  const score = Math.round(Math.max(0, Math.min(99, 50 + 49 * Math.tanh(2.2 * (raw + quality + bonus)))));

  return { score, why: explain(profile, m, ctx, { g, k, d, c, dec }) };
}

function explain(
  profile: TasteProfile,
  m: Movie,
  ctx: ScoreContext,
  f: Record<'g' | 'k' | 'd' | 'c' | 'dec', ReturnType<typeof family>>,
): string {
  if (ctx.bucket === 'graph' && ctx.seedTitle) return `Because you loved ${ctx.seedTitle}`;
  if (ctx.bucket === 'wildcard') {
    const top = topTags(profile.genres, 1)[0];
    return top ? `Wildcard · a break from your ${genreName(Number(top[0]))} streak` : 'Wildcard · acclaimed, off your usual path';
  }
  if (ctx.bucket === 'cold') return `Crowd favourite in ${ctx.filterLabel ?? genreName(m.genres[0])}`;

  const candidates: [number, string][] = [];
  if (f.d.best) candidates.push([f.d.best[1] * 1.3, `${f.d.best[0]} — a director you rate`]);
  if (f.c.best) candidates.push([f.c.best[1] * 1.0, `Stars ${f.c.best[0]}, a recurring favourite`]);
  if (f.k.best) candidates.push([f.k.best[1] * 1.1, `Fits your “${f.k.best[0]}” streak`]);
  if (f.g.best) candidates.push([f.g.best[1] * 0.9, `Heavy on ${genreName(Number(f.g.best[0]))}, your strong suit`]);
  if (f.dec.best) candidates.push([f.dec.best[1] * 0.6, `Right in your ${f.dec.best[0]} sweet spot`]);
  candidates.sort((a, b) => b[0] - a[0]);
  if (candidates[0]) return candidates[0][1];
  if (ctx.bucket === 'filter') return `From your ${ctx.filterLabel ?? 'genre'} filter`;
  return m.voteAverage >= 7.8 ? 'Critically adored — testing your range' : 'Exploring new ground for your taste';
}

/* ------------------------------------------------------------------ */
/* Profile introspection                                               */
/* ------------------------------------------------------------------ */

export function topTags(map: WeightMap, n: number, sign: 1 | -1 = 1): [string, number][] {
  return Object.entries(map)
    .filter(([, w]) => (sign > 0 ? w > 0 : w < 0))
    .sort((a, b) => (sign > 0 ? b[1] - a[1] : a[1] - b[1]))
    .slice(0, n);
}

/** Compact profile for network transfer (rooms) and the AI prompt. */
export function liteProfile(p: TasteProfile, n = 40): TasteProfile {
  const trim = (m: WeightMap) => Object.fromEntries([...topTags(m, n, 1), ...topTags(m, Math.ceil(n / 2), -1)]);
  return {
    genres: trim(p.genres),
    keywords: trim(p.keywords),
    kwIds: Object.fromEntries(topTags(p.keywords, 10).map(([k]) => [k, p.kwIds[k]]).filter(([, id]) => id)),
    directors: trim(p.directors),
    cast: trim(p.cast),
    decades: trim(p.decades),
    ratings: trim(p.ratings),
    explicitCount: p.explicitCount,
    updatedAt: p.updatedAt,
  };
}

/* ------------------------------------------------------------------ */
/* 3. Epsilon-greedy weaving: 70% personal / 15% wildcard / 15% filter */
/* ------------------------------------------------------------------ */

export const MIX = { personal: 0.7, wildcard: 0.15, filter: 0.15 };

/**
 * Weave already-scored buckets into one stack. Within each bucket the best
 * scores come first; buckets are interleaved by deficit so exploration cards
 * are spread evenly instead of clumped at the end.
 */
export function weave(
  personal: Candidate[],
  wildcard: Candidate[],
  filter: Candidate[],
  size: number,
): Candidate[] {
  const queues = {
    personal: [...personal].sort((a, b) => b.score - a.score),
    wildcard: [...wildcard].sort((a, b) => b.score - a.score),
    filter: [...filter].sort((a, b) => b.score - a.score),
  };
  const taken = { personal: 0, wildcard: 0, filter: 0 };
  const out: Candidate[] = [];
  const seen = new Set<number>();
  while (out.length < size) {
    const n = out.length + 1;
    // pick the non-empty bucket furthest below its target share
    let pick: keyof typeof queues | null = null;
    let worst = -Infinity;
    for (const b of Object.keys(queues) as (keyof typeof queues)[]) {
      if (!queues[b].length) continue;
      const deficit = MIX[b] * n - taken[b];
      if (deficit > worst) {
        worst = deficit;
        pick = b;
      }
    }
    if (!pick) break;
    const c = queues[pick].shift()!;
    if (seen.has(c.movie.id)) continue;
    seen.add(c.movie.id);
    taken[pick]++;
    out.push(c);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Group rooms: merge N taste vectors + hard vetoes                    */
/* ------------------------------------------------------------------ */

export interface MergedTaste {
  profile: TasteProfile;
  vetoGenres: Set<string>;
  vetoKeywords: Set<string>;
  vetoDirectors: Set<string>;
}

const VETO = { genres: -3.0, keywords: -1.8, directors: -2.5 };

/**
 * Average every player's POSITIVE weights (a dislike from one player never
 * drags a tag below zero for the group — instead strong dislikes become a
 * hard veto).
 */
export function mergeProfiles(profiles: TasteProfile[]): MergedTaste {
  const merged = emptyProfile();
  const n = Math.max(1, profiles.length);
  const dims = ['genres', 'keywords', 'directors', 'cast', 'decades', 'ratings'] as const;
  for (const dim of dims) {
    const acc: WeightMap = {};
    for (const p of profiles) for (const [k, w] of Object.entries(p[dim])) if (w > 0) acc[k] = (acc[k] ?? 0) + w;
    for (const k of Object.keys(acc)) acc[k] = acc[k] / n;
    merged[dim] = acc;
  }
  for (const p of profiles) Object.assign(merged.kwIds, p.kwIds);
  merged.explicitCount = profiles.length ? Math.min(...profiles.map((p) => p.explicitCount)) : 0;

  const veto = (dim: 'genres' | 'keywords' | 'directors') =>
    new Set(profiles.flatMap((p) => Object.entries(p[dim]).filter(([, w]) => w <= VETO[dim]).map(([k]) => k)));

  return {
    profile: merged,
    vetoGenres: veto('genres'),
    vetoKeywords: veto('keywords'),
    vetoDirectors: veto('directors'),
  };
}

export function isVetoed(m: Movie, t: MergedTaste) {
  return (
    m.genres.some((g) => t.vetoGenres.has(String(g))) ||
    m.keywords.some((k) => t.vetoKeywords.has(k.name)) ||
    (!!m.director && t.vetoDirectors.has(m.director))
  );
}

/* ------------------------------------------------------------------ */
/* Unicorn: predicted favorite 2-genre combos from user interactions   */
/* ------------------------------------------------------------------ */

export interface PredictedCombo {
  ids: [number, number];
  label: string;
  affinity: number;
  personalized: boolean;
  reason: string;
}

/** Well-populated 2-genre intersections on TMDB so Unicorn never hits an empty niche. */
const VIABLE_COMBOS: [number, number][] = [
  [878, 53], // Sci-Fi + Thriller
  [80, 53], // Crime + Thriller
  [80, 35], // Crime + Comedy
  [27, 9648], // Horror + Mystery
  [27, 53], // Horror + Thriller
  [27, 878], // Horror + Sci-Fi
  [27, 35], // Horror + Comedy
  [18, 53], // Drama + Thriller
  [18, 80], // Drama + Crime
  [9648, 53], // Mystery + Thriller
  [878, 18], // Sci-Fi + Drama
  [35, 18], // Comedy + Drama
  [35, 10749], // Comedy + Romance
  [18, 10749], // Drama + Romance
  [28, 878], // Action + Sci-Fi
  [28, 53], // Action + Thriller
  [28, 80], // Action + Crime
  [14, 12], // Fantasy + Adventure
  [16, 12], // Animation + Adventure
  [36, 18], // History + Drama
];

const pairKey = (a: number, b: number) => (a < b ? `${a}:${b}` : `${b}:${a}`);

export function predictFavoriteCombos(
  profile: TasteProfile,
  positiveMovies: Movie[] = [],
  limit = 4,
): PredictedCombo[] {
  const hasSignal = Object.keys(profile.genres).length > 0 || positiveMovies.length > 0;
  if (!hasSignal) {
    const starters: [number, number][] = [
      [878, 53],
      [80, 35],
      [27, 9648],
      [18, 80],
    ];
    return starters.slice(0, limit).map(([a, b]) => ({
      ids: [a, b],
      label: `${genreName(a)} × ${genreName(b)}`,
      affinity: 88,
      personalized: false,
      reason: 'Starter mix · interacts & scrolls will personalize this',
    }));
  }

  // Count actual 2-genre co-occurrences in liked/loved/saved movies
  const co: Record<string, number> = {};
  const observedPairs = new Map<string, [number, number]>();
  for (const m of positiveMovies) {
    const gs = m.genres.slice(0, 4);
    for (let i = 0; i < gs.length; i++) {
      for (let j = i + 1; j < gs.length; j++) {
        const k = pairKey(gs[i], gs[j]);
        co[k] = (co[k] ?? 0) + 1;
        if (!observedPairs.has(k)) observedPairs.set(k, [gs[i], gs[j]]);
      }
    }
  }

  const candidateMap = new Map<string, [number, number]>();
  for (const p of VIABLE_COMBOS) candidateMap.set(pairKey(p[0], p[1]), p);
  for (const [k, p] of observedPairs) candidateMap.set(k, p);

  const scored: Array<PredictedCombo & { raw: number }> = [];
  for (const [k, [g1, g2]] of candidateMap) {
    const w1 = profile.genres[String(g1)] ?? 0;
    const w2 = profile.genres[String(g2)] ?? 0;
    if (w1 <= -1.2 || w2 <= -1.2) continue;
    const hits = co[k] ?? 0;
    const raw =
      squash(w1) * 0.95 +
      squash(w2) * 0.95 +
      (w1 > 0 && w2 > 0 ? 0.28 : 0) +
      0.5 * Math.tanh(hits / 1.8);
    const ordered: [number, number] = w2 > w1 ? [g2, g1] : [g1, g2];
    const affinity = Math.round(Math.max(54, Math.min(99, 60 + 39 * Math.tanh(1.15 * raw))));
    const reason =
      hits >= 2
        ? `Appeared together in ${hits} films you saved or liked`
        : w1 > 0 && w2 > 0
          ? `Fuses your top ${genreName(ordered[0])} + ${genreName(ordered[1])} signals`
          : `Predicted bridge from your ${genreName(ordered[0])} affinity`;
    scored.push({
      ids: ordered,
      label: `${genreName(ordered[0])} × ${genreName(ordered[1])}`,
      affinity,
      personalized: true,
      reason,
      raw,
    });
  }

  scored.sort((a, b) => b.raw - a.raw);
  return scored.slice(0, limit).map(({ raw: _raw, ...rest }) => rest);
}

