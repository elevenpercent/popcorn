/**
 * Popcorn psychological recommendation engine — LOCAL MATH ONLY.
 * No network calls live here (TMDB sourcing is in ./sourcing.ts and the
 * Gemini reranker is in ./aiReranker.ts).
 *
 * Multi-layer TikTok-inspired behavioral model:
 *   1. Long-Term 6-Dim Taste Vector with Bayesian shrinkage (exposure-calibrated
 *      genres, keywords, director, top-3 cast, decade, rating tier) + 60-day decay.
 *   2. 2nd-Order Cross-Feature Synergy (Genre×Genre + Genre×Decade) so
 *      "90s Crime" or "Sci-Fi × Thriller" scores distinctly from "Sci-Fi × Comedy".
 *   3. Fast-Decaying Live Session Mood Vector (45-min half-life) that adapts to
 *      what you're vibing with *tonight* within 2–3 interactions.
 *   4. Continuous Log-Dwell Curve + High-Intent Micro-Signals (unmute_clip,
 *      revisit, open_details, hesitate, meh vs hate, watched).
 *   5. Epsilon-greedy weaving (70% personal / 15% wildcard / 15% filter) +
 *      anti-fatigue diversity spacing.
 */
import type {
  AnyAction,
  Bucket,
  Candidate,
  ExplicitAction,
  Movie,
  SessionMood,
  TasteProfile,
  WeightMap,
} from '../types';
import { genreName } from '../data/genres';

/* ------------------------------------------------------------------ */
/* 1. Psychological signal weights & continuous dwell curve            */
/* ------------------------------------------------------------------ */

export const ACTION_WEIGHTS: Record<AnyAction, number> = {
  love: 3.2,
  save: 1.6,
  like: 1.25,
  watched: 0.25, // familiarity signal without assuming love/hate
  meh: -0.75, // forgettable / mid — dampens without hard-vetoing genre
  skip: -0.45,
  hate: -3.4, // hard visceral rejection
  dwell_short: -0.35, // fast flick-away
  dwell_long: 0.42, // deep clip watch
  open_details: 0.45, // tapped title to inspect cast/streaming
  unmute_clip: 0.65, // leaned in and turned audio ON
  revisit: 0.5, // scrolled back up to re-watch a movie
  hesitate: 0.15, // dragged partway and pulled back
};

export const DWELL_SHORT_MS = 1600;
export const DWELL_LONG_MS = 4500;

const LONG_TERM_HALF_LIFE_MS = 60 * 24 * 60 * 60 * 1000; // 60 days
const SESSION_HALF_LIFE_MS = 45 * 60 * 1000; // 45 minutes

/** Continuous psychological dwell-time curve: instant flick (-0.42) → deep clip hook (+0.65). */
export function dwellSignalWeight(dwellMs: number): number {
  if (dwellMs < 850) return -0.42;
  if (dwellMs < 1900) return -0.14;
  if (dwellMs < 3500) return 0.12;
  const sec = Math.min(18, dwellMs / 1000);
  return Math.round(Math.min(0.65, 0.22 + 0.18 * Math.log(sec / 2.2)) * 100) / 100;
}

/** How strongly each feature family absorbs a signal. */
const FEATURE_GAIN = {
  genres: 1.0,
  keywords: 0.68,
  director: 1.15,
  cast: 0.72,
  decade: 0.55,
  rating: 0.5,
  genrePair: 0.85,
  genreDecade: 0.65,
};

/** How much each feature family contributes to the long-term score. */
const SCORE_MIX = {
  genres: 0.24,
  keywords: 0.24,
  directors: 0.14,
  cast: 0.09,
  decades: 0.07,
  ratings: 0.06,
  genrePairs: 0.1,
  genreDecades: 0.06,
};

const emptySession = (): SessionMood => ({
  genres: {},
  keywords: {},
  decades: {},
  updatedAt: Date.now(),
});

export const emptyProfile = (): TasteProfile => ({
  genres: {},
  keywords: {},
  kwIds: {},
  directors: {},
  cast: {},
  decades: {},
  ratings: {},
  genrePairs: {},
  genreDecades: {},
  exposures: {},
  session: emptySession(),
  explicitCount: 0,
  updatedAt: Date.now(),
});

export const decadeOf = (year: number) => (year ? `${Math.floor(year / 10) * 10}s` : 'unknown');
/** Half-point rating buckets: 6.5, 7.0, 7.5 … */
export const ratingBucket = (v: number) => (Math.floor(v * 2) / 2).toFixed(1);

const pairKey = (a: number, b: number) => (a < b ? `${a}:${b}` : `${b}:${a}`);

function movieGenrePairs(genres: number[]): string[] {
  const gs = genres.slice(0, 4);
  const out: string[] = [];
  for (let i = 0; i < gs.length; i++) {
    for (let j = i + 1; j < gs.length; j++) out.push(pairKey(gs[i], gs[j]));
  }
  return out;
}

function movieGenreDecades(genres: number[], year: number): string[] {
  const dec = decadeOf(year);
  if (dec === 'unknown') return [];
  return genres.slice(0, 3).map((g) => `${g}@${dec}`);
}

const decayMap = (m: WeightMap | undefined, factor: number): WeightMap => {
  if (!m) return {};
  if (factor >= 0.995) return { ...m };
  const out: WeightMap = {};
  for (const [k, v] of Object.entries(m)) {
    const nv = v * factor;
    if (Math.abs(nv) >= 0.015) out[k] = Math.round(nv * 1000) / 1000;
  }
  return out;
};

const bump = (m: WeightMap, key: string | null | undefined, delta: number) => {
  if (!key || !delta) return;
  const next = (m[key] ?? 0) + delta;
  if (Math.abs(next) < 0.01) delete m[key];
  else m[key] = Math.round(next * 1000) / 1000;
};

const bumpExp = (exp: WeightMap, key: string | null | undefined, delta = 1) => {
  if (!key) return;
  const next = (exp[key] ?? 0) + delta;
  if (next <= 0) delete exp[key];
  else exp[key] = Math.round(next * 100) / 100;
};

/** Pure: returns a new profile with `weight` applied to every long-term, synergy, and live-session feature. */
export function applySignal(profile: TasteProfile, movie: Movie, weight: number, explicit: boolean): TasteProfile {
  const now = Date.now();
  const dtLong = Math.max(0, now - (profile.updatedAt || now));
  const longFactor = Math.pow(0.5, dtLong / LONG_TERM_HALF_LIFE_MS);

  const prevSession = profile.session ?? emptySession();
  const dtSess = Math.max(0, now - (prevSession.updatedAt || now));
  const sessFactor = Math.pow(0.5, dtSess / SESSION_HALF_LIFE_MS);

  const p: TasteProfile = {
    genres: decayMap(profile.genres, longFactor),
    keywords: decayMap(profile.keywords, longFactor),
    kwIds: { ...profile.kwIds },
    directors: decayMap(profile.directors, longFactor),
    cast: decayMap(profile.cast, longFactor),
    decades: decayMap(profile.decades, longFactor),
    ratings: decayMap(profile.ratings, longFactor),
    genrePairs: decayMap(profile.genrePairs, longFactor),
    genreDecades: decayMap(profile.genreDecades, longFactor),
    exposures: { ...(profile.exposures ?? {}) },
    session: {
      genres: decayMap(prevSession.genres, sessFactor),
      keywords: decayMap(prevSession.keywords, sessFactor),
      decades: decayMap(prevSession.decades, sessFactor),
      updatedAt: now,
    },
    explicitCount: profile.explicitCount + (explicit ? 1 : 0),
    updatedAt: now,
  };

  const expStep = explicit ? 1 : 0.35;
  const dec = decadeOf(movie.year);
  const pairs = movieGenrePairs(movie.genres);
  const gDecs = movieGenreDecades(movie.genres, movie.year);

  for (const g of movie.genres) {
    const gk = String(g);
    bump(p.genres, gk, weight * FEATURE_GAIN.genres);
    bump(p.session!.genres, gk, weight * 0.9);
    bumpExp(p.exposures!, `g:${gk}`, expStep);
  }
  for (const k of movie.keywords.slice(0, 8)) {
    bump(p.keywords, k.name, weight * FEATURE_GAIN.keywords);
    bump(p.session!.keywords, k.name, weight * 0.7);
    bumpExp(p.exposures!, `k:${k.name}`, expStep);
    if (k.id) p.kwIds[k.name] = k.id;
  }
  if (movie.director) {
    bump(p.directors, movie.director, weight * FEATURE_GAIN.director);
    bumpExp(p.exposures!, `d:${movie.director}`, expStep);
  }
  for (const c of movie.cast.slice(0, 3)) {
    bump(p.cast, c, weight * FEATURE_GAIN.cast);
    bumpExp(p.exposures!, `c:${c}`, expStep);
  }
  bump(p.decades, dec, weight * FEATURE_GAIN.decade);
  bump(p.session!.decades, dec, weight * 0.55);
  bump(p.ratings, ratingBucket(movie.voteAverage), weight * FEATURE_GAIN.rating);

  for (const pk of pairs) {
    bump(p.genrePairs!, pk, weight * FEATURE_GAIN.genrePair);
    bumpExp(p.exposures!, `gp:${pk}`, expStep);
  }
  for (const gd of gDecs) {
    bump(p.genreDecades!, gd, weight * FEATURE_GAIN.genreDecade);
  }

  return p;
}

export const applyAction = (profile: TasteProfile, movie: Movie, action: AnyAction, dwellMs?: number) => {
  let w = ACTION_WEIGHTS[action];
  // Modulate implicit dwell actions with the continuous psychological dwell curve
  if ((action === 'dwell_short' || action === 'dwell_long') && typeof dwellMs === 'number' && dwellMs > 0) {
    w = dwellSignalWeight(dwellMs);
  }
  return applySignal(profile, movie, w, isExplicit(action));
};

export const isExplicit = (a: AnyAction): a is ExplicitAction =>
  a === 'love' || a === 'save' || a === 'like' || a === 'meh' || a === 'watched' || a === 'skip' || a === 'hate';

/** Implicit dwell classification for a card that was scrolled away from. */
export function classifyDwell(dwellMs: number, actedOn: boolean): AnyAction | null {
  if (dwellMs > DWELL_LONG_MS) return 'dwell_long';
  if (!actedOn && dwellMs < DWELL_SHORT_MS) return 'dwell_short';
  return null;
}

/* ------------------------------------------------------------------ */
/* Scoring (Long-Term + Bayesian Shrinkage + Synergy + Session Mood)  */
/* ------------------------------------------------------------------ */

/** Squash a raw accumulated weight into [-1, 1] with optional exposure confidence. */
const squash = (w: number | undefined, exp = 0) => {
  if (!w) return 0;
  // Bayesian confidence multiplier: prevents 1-hit overfitting while rewarding proven consistency
  const conf = exp > 0 ? Math.min(1, (exp + 1.2) / (exp + 2.4)) * 1.12 : 1;
  return Math.tanh((w * conf) / 2.8);
};

/** Family score: sum of squashed weights / sqrt(n) so many weak tags don't dominate. */
function family(
  map: WeightMap | undefined,
  keys: string[],
  exposures?: WeightMap,
  expPrefix?: string,
): { v: number; best?: [string, number]; worst?: [string, number] } {
  if (!map || !keys.length) return { v: 0 };
  let sum = 0;
  let best: [string, number] | undefined;
  let worst: [string, number] | undefined;
  for (const k of keys) {
    const exp = exposures && expPrefix ? exposures[`${expPrefix}${k}`] ?? 0 : 0;
    const s = squash(map[k], exp);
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
  graph: 0.11,
  personal: 0.04,
  filter: 0,
  wildcard: 0,
  cold: 0,
};

export function scoreMovie(profile: TasteProfile, m: Movie, ctx: ScoreContext = {}): ScoreResult {
  const exp = profile.exposures;
  const g = family(profile.genres, m.genres.map(String), exp, 'g:');
  const k = family(profile.keywords, m.keywords.map((x) => x.name), exp, 'k:');
  const d = family(profile.directors, m.director ? [m.director] : [], exp, 'd:');
  const c = family(profile.cast, m.cast, exp, 'c:');
  const dec = family(profile.decades, [decadeOf(m.year)]);
  const r = family(profile.ratings, [ratingBucket(m.voteAverage)]);
  const gp = family(profile.genrePairs, movieGenrePairs(m.genres), exp, 'gp:');
  const gd = family(profile.genreDecades, movieGenreDecades(m.genres, m.year));

  const longTerm =
    SCORE_MIX.genres * g.v +
    SCORE_MIX.keywords * k.v +
    SCORE_MIX.directors * d.v +
    SCORE_MIX.cast * c.v +
    SCORE_MIX.decades * dec.v +
    SCORE_MIX.ratings * r.v +
    SCORE_MIX.genrePairs * gp.v +
    SCORE_MIX.genreDecades * gd.v;

  // Live Session Mood (decays with 45-min half-life so tonight's vibe steers the stack immediately)
  let sessionScore = 0;
  let sessionHot: string | null = null;
  if (profile.session) {
    const age = Math.max(0, Date.now() - profile.session.updatedAt);
    const freshness = Math.pow(0.5, age / SESSION_HALF_LIFE_MS);
    if (freshness > 0.08) {
      const sg = family(profile.session.genres, m.genres.map(String));
      const sk = family(profile.session.keywords, m.keywords.map((x) => x.name));
      const sd = family(profile.session.decades, [decadeOf(m.year)]);
      sessionScore = freshness * (0.48 * sg.v + 0.36 * sk.v + 0.16 * sd.v);
      if (sg.best && sg.best[1] > 0.45 && freshness > 0.35) {
        sessionHot = genreName(Number(sg.best[0]));
      }
    }
  }

  // Quality prior keeps cold-start scores sensible, fading slightly once personal rating taste matures
  const priorWeight = profile.explicitCount > 15 ? 0.07 : 0.11;
  const quality = Math.max(-1, Math.min(1, (m.voteAverage - 6.5) / 2.5)) * priorWeight;
  const bonus = ctx.bucket ? BUCKET_BONUS[ctx.bucket] : 0;

  const combined = longTerm * 0.78 + sessionScore * 0.28 + quality + bonus;
  const score = Math.round(Math.max(0, Math.min(99, 50 + 49 * Math.tanh(2.25 * combined))));

  return { score, why: explain(profile, m, ctx, { g, k, d, c, dec, gp }, sessionHot) };
}

function explain(
  profile: TasteProfile,
  m: Movie,
  ctx: ScoreContext,
  f: Record<'g' | 'k' | 'd' | 'c' | 'dec' | 'gp', ReturnType<typeof family>>,
  sessionHot: string | null,
): string {
  if (ctx.bucket === 'graph' && ctx.seedTitle) return `Because you loved ${ctx.seedTitle}`;
  if (ctx.bucket === 'wildcard') {
    const top = topTags(profile.genres, 1)[0];
    return top ? `Wildcard · a break from ${genreName(Number(top[0]))}` : 'Wildcard · acclaimed off your path';
  }
  if (ctx.bucket === 'cold') return `Top pick in ${ctx.filterLabel ?? genreName(m.genres[0])}`;

  const candidates: [number, string][] = [];
  if (f.d.best) candidates.push([f.d.best[1] * 1.35, `${f.d.best[0]} — a director you love`]);
  if (f.gp.best && f.gp.best[1] > 0.4) {
    const [a, b] = f.gp.best[0].split(':').map(Number);
    candidates.push([f.gp.best[1] * 1.2, `Your ${genreName(a)} × ${genreName(b)} sweet spot`]);
  }
  if (f.k.best) candidates.push([f.k.best[1] * 1.12, `Matches your “${f.k.best[0]}” streak`]);
  if (f.c.best) candidates.push([f.c.best[1] * 1.0, `Stars ${f.c.best[0]}`]);
  if (sessionHot) candidates.push([0.92, `Fits tonight’s ${sessionHot} mood`]);
  if (f.g.best) candidates.push([f.g.best[1] * 0.85, `Strong ${genreName(Number(f.g.best[0]))} match`]);
  if (f.dec.best) candidates.push([f.dec.best[1] * 0.6, `Right in your ${f.dec.best[0]} era`]);
  candidates.sort((a, b) => b[0] - a[0]);
  if (candidates[0]) return candidates[0][1];
  if (ctx.bucket === 'filter') return `${ctx.filterLabel ?? 'Genre'} pick`;
  return m.voteAverage >= 7.8 ? 'Acclaimed · calibrating your taste' : 'Exploring new range for you';
}

/* ------------------------------------------------------------------ */
/* Profile introspection                                               */
/* ------------------------------------------------------------------ */

export function topTags(map: WeightMap | undefined, n: number, sign: 1 | -1 = 1): [string, number][] {
  if (!map) return [];
  return Object.entries(map)
    .filter(([, w]) => (sign > 0 ? w > 0 : w < 0))
    .sort((a, b) => (sign > 0 ? b[1] - a[1] : a[1] - b[1]))
    .slice(0, n);
}

/** Compact profile for network transfer (rooms) and the AI prompt. */
export function liteProfile(p: TasteProfile, n = 40): TasteProfile {
  const trim = (m: WeightMap | undefined) =>
    Object.fromEntries([...topTags(m, n, 1), ...topTags(m, Math.ceil(n / 2), -1)]);
  return {
    genres: trim(p.genres),
    keywords: trim(p.keywords),
    kwIds: Object.fromEntries(topTags(p.keywords, 10).map(([k]) => [k, p.kwIds[k]]).filter(([, id]) => id)),
    directors: trim(p.directors),
    cast: trim(p.cast),
    decades: trim(p.decades),
    ratings: trim(p.ratings),
    genrePairs: trim(p.genrePairs),
    explicitCount: p.explicitCount,
    updatedAt: p.updatedAt,
  };
}

/* ------------------------------------------------------------------ */
/* 3. Epsilon-greedy weaving + Anti-Fatigue Diversity                  */
/* ------------------------------------------------------------------ */

export const MIX = { personal: 0.7, wildcard: 0.15, filter: 0.15 };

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

    // Anti-fatigue: avoid putting the exact same director back-to-back if an alternate exists nearby
    const q = queues[pick];
    const lastDir = out[out.length - 1]?.movie.director;
    let chosenIdx = 0;
    if (lastDir && q.length > 1 && q[0].movie.director === lastDir) {
      const alt = q.findIndex((item, idx) => idx > 0 && idx <= 4 && item.movie.director !== lastDir);
      if (alt > 0) chosenIdx = alt;
    }
    const [c] = q.splice(chosenIdx, 1);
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

const VIABLE_COMBOS: [number, number][] = [
  [878, 53],
  [80, 53],
  [80, 35],
  [27, 9648],
  [27, 53],
  [27, 878],
  [27, 35],
  [18, 53],
  [18, 80],
  [9648, 53],
  [878, 18],
  [35, 18],
  [35, 10749],
  [18, 10749],
  [28, 878],
  [28, 53],
  [28, 80],
  [14, 12],
  [16, 12],
  [36, 18],
];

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
    const pairBonus = squash(profile.genrePairs?.[k]);
    const hits = co[k] ?? 0;
    const raw =
      squash(w1) * 0.85 +
      squash(w2) * 0.85 +
      pairBonus * 0.7 +
      (w1 > 0 && w2 > 0 ? 0.24 : 0) +
      0.45 * Math.tanh(hits / 1.8);
    const ordered: [number, number] = w2 > w1 ? [g2, g1] : [g1, g2];
    const affinity = Math.round(Math.max(54, Math.min(99, 60 + 39 * Math.tanh(1.1 * raw))));
    const reason =
      hits >= 2
        ? `Appeared together in ${hits} films you loved or saved`
        : w1 > 0 && w2 > 0
          ? `Fuses your ${genreName(ordered[0])} + ${genreName(ordered[1])} signals`
          : `Predicted bridge from your ${genreName(ordered[0])} taste`;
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
