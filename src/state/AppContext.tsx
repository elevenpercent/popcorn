import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { AnyAction, ExplicitAction, ListName, Movie, Settings, StreamingConfig, TasteProfile } from '../types';
import { DEFAULT_SETTINGS, DEFAULT_STREAMING } from '../types';
import * as store from '../db/idb';
import { movieDetail } from '../api/tmdb';
import { FALLBACK_CATALOG } from '../data/fallbackCatalog';
import { detectDefaultCountry } from '../data/providers';
import { ACTION_WEIGHTS, applyAction, applySignal, emptyProfile, isExplicit } from '../engine/algo';

export const ACTION_LIST: Record<ExplicitAction, ListName> = {
  love: 'loved',
  like: 'liked',
  meh: 'meh',
  watched: 'watched',
  hate: 'hated',
  save: 'watch',
  skip: 'skipped',
};

const LIST_WEIGHT: Record<ListName, number> = {
  loved: ACTION_WEIGHTS.love,
  watch: ACTION_WEIGHTS.save,
  liked: ACTION_WEIGHTS.like,
  watched: ACTION_WEIGHTS.watched,
  meh: ACTION_WEIGHTS.meh,
  skipped: ACTION_WEIGHTS.skip,
  hated: ACTION_WEIGHTS.hate,
};

const FALLBACK_BY_ID = new Map(FALLBACK_CATALOG.map((m) => [m.id, m]));

interface LastUndoable {
  movie: Movie;
  prevProfile: TasteProfile;
  prevList: ListName | undefined;
}

interface AppState {
  ready: boolean;
  settings: Settings;
  updateSettings: (patch: Partial<Settings>) => void;
  updateStreaming: (patch: Partial<StreamingConfig>) => void;
  profile: TasteProfile;
  lists: Map<number, ListName>;
  movies: Map<number, Movie>;
  /** Explicit (Love/Save/Like/Skip/Hate) or implicit (dwell/details) signal. */
  act: (movie: Movie, action: AnyAction, meta?: { dwellMs?: number; source?: string }) => Promise<void>;
  canUndo: boolean;
  lastActedMovieId: number | null;
  undoLastAct: () => Promise<number | null>;
  removeFromLists: (movieId: number) => Promise<void>;
  hydrate: (movie: Movie) => Promise<Movie>;
  moviesIn: (list: ListName) => Movie[];
  exportJson: () => Promise<void>;
  importJson: (file: File) => Promise<void>;
  resetTaste: () => Promise<void>;
  interactionTotal: number;
}

const Ctx = createContext<AppState | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [profile, setProfile] = useState<TasteProfile>(emptyProfile);
  const [lists, setLists] = useState<Map<number, ListName>>(new Map());
  const [movies, setMovies] = useState<Map<number, Movie>>(new Map());
  const [interactionTotal, setInteractionTotal] = useState(0);
  const [lastActedMovieId, setLastActedMovieId] = useState<number | null>(null);

  const profileRef = useRef(profile);
  profileRef.current = profile;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const listsRef = useRef(lists);
  listsRef.current = lists;
  const undoRef = useRef<LastUndoable | null>(null);

  const load = useCallback(async () => {
    const [s, p, entries, count] = await Promise.all([
      store.getSettings(),
      store.getProfile(),
      store.allLists(),
      store.interactionCount(),
    ]);
    const detectedCountry = detectDefaultCountry();
    const merged: Settings = {
      ...DEFAULT_SETTINGS,
      ...(s ?? {}),
      tmdbKey: s?.tmdbKey || DEFAULT_SETTINGS.tmdbKey,
      watchmodeKey: s?.watchmodeKey || DEFAULT_SETTINGS.watchmodeKey,
      geminiKey: s?.geminiKey || DEFAULT_SETTINGS.geminiKey,
      streaming: {
        ...DEFAULT_STREAMING,
        country: detectedCountry,
        ...(s?.streaming ?? {}),
      },
    };
    setSettings(merged);
    setProfile(p ?? emptyProfile());
    entries.sort((a, b) => a.addedAt - b.addedAt);
    setLists(new Map(entries.map((e) => [e.movieId, e.list])));
    const ms = await store.getMovies(entries.map((e) => e.movieId));
    setMovies(new Map(ms.map((m) => [m.id, m])));
    setInteractionTotal(count);
    undoRef.current = null;
    setLastActedMovieId(null);
    setReady(true);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const updateSettings = useCallback((patch: Partial<Settings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      store.saveSettings(next);
      return next;
    });
  }, []);

  const updateStreaming = useCallback((patch: Partial<StreamingConfig>) => {
    setSettings((prev) => {
      const next = { ...prev, streaming: { ...prev.streaming, ...patch } };
      store.saveSettings(next);
      return next;
    });
  }, []);

  /** Ensure full metadata (keywords + credits + 100+ country providers + trailer), cached in IndexedDB. */
  const hydrate = useCallback(async (movie: Movie): Promise<Movie> => {
    const hasKey = !!settingsRef.current.tmdbKey;
    if (movie.detailed && (!hasKey || (movie.watchProviders && movie.reviews !== undefined))) return movie;
    const cached = await store.getMovie(movie.id);
    if (cached?.detailed && (!hasKey || (cached.watchProviders && cached.reviews !== undefined))) return cached;
    const fb = FALLBACK_BY_ID.get(movie.id);
    const key = settingsRef.current.tmdbKey;
    if (!key) return fb ?? movie;
    try {
      const full = await movieDetail(key, movie.id);
      await store.putMovies([full]);
      setMovies((prev) => {
        const next = new Map(prev);
        next.set(full.id, full);
        return next;
      });
      return full;
    } catch {
      return fb ?? movie;
    }
  }, []);

  const act = useCallback<AppState['act']>(
    async (movie, action, meta = {}) => {
      const full = isExplicit(action) || action === 'open_details' ? await hydrate(movie) : movie;
      const prevProfile = profileRef.current;
      const prevList = listsRef.current.get(full.id);
      let next: TasteProfile;
      if (isExplicit(action) && prevList) {
        const neutral = applySignal(prevProfile, full, -LIST_WEIGHT[prevList], false);
        next = applySignal(neutral, full, ACTION_WEIGHTS[action], false);
      } else {
        next = applyAction(prevProfile, full, action, meta.dwellMs);
      }
      profileRef.current = next;
      setProfile(next);
      store.saveProfile(next);
      store.logInteraction({
        movieId: full.id,
        action,
        ts: Date.now(),
        dwellMs: Math.round(meta.dwellMs ?? 0),
        source: meta.source ?? 'feed',
      });
      setInteractionTotal((n) => n + 1);
      if (isExplicit(action)) {
        undoRef.current = { movie: full, prevProfile, prevList };
        setLastActedMovieId(full.id);
        const list = ACTION_LIST[action];
        await store.putMovies([full]);
        await store.setList({ movieId: full.id, list, addedAt: Date.now() });
        setMovies((m) => new Map(m).set(full.id, full));
        setLists((l) => new Map(l).set(full.id, list));
      }
    },
    [hydrate],
  );

  const undoLastAct = useCallback(async (): Promise<number | null> => {
    const snap = undoRef.current;
    if (!snap) return null;
    undoRef.current = null;
    setLastActedMovieId(null);

    profileRef.current = snap.prevProfile;
    setProfile(snap.prevProfile);
    await store.saveProfile(snap.prevProfile);

    if (snap.prevList) {
      await store.setList({ movieId: snap.movie.id, list: snap.prevList, addedAt: Date.now() });
      setLists((l) => new Map(l).set(snap.movie.id, snap.prevList!));
    } else {
      await store.removeFromList(snap.movie.id);
      setLists((l) => {
        const n = new Map(l);
        n.delete(snap.movie.id);
        return n;
      });
    }
    setInteractionTotal((n) => Math.max(0, n - 1));
    return snap.movie.id;
  }, []);

  const removeFromLists = useCallback(async (movieId: number) => {
    const prevList = listsRef.current.get(movieId);
    const cached = await store.getMovie(movieId);
    if (prevList && cached) {
      const reversed = applySignal(profileRef.current, cached, -LIST_WEIGHT[prevList], false);
      const next: TasteProfile = {
        ...reversed,
        explicitCount: Math.max(0, reversed.explicitCount - 1),
      };
      profileRef.current = next;
      setProfile(next);
      await store.saveProfile(next);
    }
    await store.removeFromList(movieId);
    setLists((l) => {
      const n = new Map(l);
      n.delete(movieId);
      return n;
    });
  }, []);

  const moviesIn = useCallback(
    (list: ListName) => {
      const out: Movie[] = [];
      lists.forEach((l, id) => {
        if (l === list) {
          const m = movies.get(id);
          if (m) out.push(m);
        }
      });
      return out;
    },
    [lists, movies],
  );

  const exportJson = useCallback(async () => {
    const data = await store.exportAll();
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `popcorn-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }, []);

  const importJson = useCallback(
    async (file: File) => {
      const data = JSON.parse(await file.text());
      await store.importAll(data);
      await load();
    },
    [load],
  );

  const resetTaste = useCallback(async () => {
    await store.wipeAll();
    await load();
  }, [load]);

  const value = useMemo<AppState>(
    () => ({
      ready,
      settings,
      updateSettings,
      updateStreaming,
      profile,
      lists,
      movies,
      act,
      canUndo: lastActedMovieId !== null,
      lastActedMovieId,
      undoLastAct,
      removeFromLists,
      hydrate,
      moviesIn,
      exportJson,
      importJson,
      resetTaste,
      interactionTotal,
    }),
    [
      ready,
      settings,
      updateSettings,
      updateStreaming,
      profile,
      lists,
      movies,
      act,
      lastActedMovieId,
      undoLastAct,
      removeFromLists,
      hydrate,
      moviesIn,
      exportJson,
      importJson,
      resetTaste,
      interactionTotal,
    ],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp outside AppProvider');
  return v;
}
