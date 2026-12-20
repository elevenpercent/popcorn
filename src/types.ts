export interface Keyword {
  id: number;
  name: string;
}

export interface RegionProviders {
  sub?: number[]; // flatrate
  free?: number[]; // free + ads
  rentBuy?: number[]; // rent + buy
}

export interface MovieReview {
  id: string;
  author: string;
  rating: number | null;
  content: string;
  createdAt: string;
}

export interface ThemeFilter {
  kind: 'keyword' | 'genre';
  id: number;
  label: string;
}

export interface Movie {
  id: number;
  title: string;
  year: number;
  runtime: number | null;
  posterPath: string | null;
  backdropPath?: string | null;
  overview: string;
  genres: number[];
  keywords: Keyword[];
  director: string | null;
  cast: string[];
  voteAverage: number;
  voteCount: number;
  /** true once full detail (keywords + credits) has been merged in */
  detailed: boolean;
  watchProviders?: Record<string, RegionProviders>;
  trailerKey?: string | null;
  clipKey?: string | null;
  clipKind?: 'clip' | 'teaser' | 'trailer' | null;
  reviews?: MovieReview[];
}

export type ExplicitAction = 'love' | 'save' | 'like' | 'meh' | 'watched' | 'skip' | 'hate';
export type ImplicitAction = 'dwell_short' | 'dwell_long' | 'open_details' | 'unmute_clip' | 'revisit' | 'hesitate';
export type AnyAction = ExplicitAction | ImplicitAction;

export interface Interaction {
  id?: number;
  movieId: number;
  action: AnyAction;
  ts: number;
  dwellMs: number;
  source: string;
}

export type WeightMap = Record<string, number>;

export interface SessionMood {
  genres: WeightMap;
  keywords: WeightMap;
  decades: WeightMap;
  updatedAt: number;
}

export interface TasteProfile {
  genres: WeightMap;
  keywords: WeightMap; // key: keyword name (lowercase)
  /** keyword name -> TMDB keyword id, for /discover with_keywords */
  kwIds: Record<string, number>;
  directors: WeightMap;
  cast: WeightMap;
  decades: WeightMap; // key: "1990s"
  ratings: WeightMap; // key: rating bucket e.g. "7.5"
  /** 2nd-order cross-feature synergies (Genre×Genre and Genre×Decade) */
  genrePairs?: WeightMap;
  genreDecades?: WeightMap;
  /** Exposure counts for Bayesian shrinkage / confidence calibration */
  exposures?: WeightMap;
  /** Fast-decaying live session mood (TikTok-style tonight's vibe) */
  session?: SessionMood;
  explicitCount: number;
  updatedAt: number;
}

export type ListName = 'watch' | 'loved' | 'liked' | 'meh' | 'watched' | 'hated' | 'skipped';

export interface ListEntry {
  movieId: number;
  list: ListName;
  addedAt: number;
}

export type Bucket = 'personal' | 'graph' | 'wildcard' | 'filter' | 'cold';

export interface Candidate {
  movie: Movie;
  bucket: Bucket;
  /** For graph candidates, the loved film that seeded it */
  seedTitle?: string;
  score: number; // 0-99
  why: string;
  aiReason?: string;
}

export interface GenreFilter {
  kind: 'single' | 'combo';
  ids: number[]; // 1 or 2 genre ids
}

export type ProviderMode = 'any' | 'strict' | 'boost';

export interface CustomProviderPick {
  id: number;
  name: string;
}

export interface StreamingConfig {
  setupComplete: boolean;
  mode: ProviderMode; // 'any' = "Don't worry about providers"
  country: string; // ISO-3166-1 alpha-2, e.g. 'US'
  vpnEnabled: boolean;
  vpnMode: 'global' | 'custom';
  vpnCountries: string[];
  services: string[]; // IDs from EXACT_PROVIDERS
  matchChannelEquivalents: boolean; // e.g. owning 'max' also matches 'HBO Max Amazon Channel' (1825)
  allowRentBuy?: boolean; // okay with paying to rent/buy on YouTube, Prime, Apple, etc.
  customProviders: CustomProviderPick[];
}

export interface Settings {
  tmdbKey: string;
  watchmodeKey: string;
  geminiKey: string;
  geminiModel: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
  displayName: string;
  theme?: 'light' | 'dark';
  filter: GenreFilter;
  streaming: StreamingConfig;
}

const ENV_TMDB = (
  (import.meta.env.VITE_TMDB_READ_TOKEN as string | undefined) ||
  (import.meta.env.VITE_TMDB_KEY as string | undefined) ||
  ''
).trim();
const ENV_WATCHMODE = ((import.meta.env.VITE_WATCHMODE_KEY as string | undefined) || '').trim();
const ENV_GEMINI = ((import.meta.env.VITE_GEMINI_KEY as string | undefined) || '').trim();

export const DEFAULT_STREAMING: StreamingConfig = {
  setupComplete: false,
  mode: 'any',
  country: 'US',
  vpnEnabled: false,
  vpnMode: 'global',
  vpnCountries: ['US', 'GB', 'CA', 'AU', 'JP'],
  services: [],
  matchChannelEquivalents: true,
  allowRentBuy: false,
  customProviders: [],
};

export const DEFAULT_SETTINGS: Settings = {
  tmdbKey: ENV_TMDB,
  watchmodeKey: ENV_WATCHMODE,
  geminiKey: ENV_GEMINI,
  geminiModel: 'gemini-3.5-flash-lite',
  supabaseUrl: '',
  supabaseAnonKey: '',
  displayName: '',
  theme: 'light',
  filter: { kind: 'single', ids: [27] },
  streaming: DEFAULT_STREAMING,
};

export const COLD_START_SWIPES = 10;
