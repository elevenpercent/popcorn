import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Interaction, ListEntry, Movie, Settings, TasteProfile } from '../types';

/**
 * IndexedDB is the primary on-device store. Everything (profile, interaction
 * log with dwell time, movie metadata cache, lists) lives here so the app
 * scales to thousands of movies without touching localStorage.
 */
interface PopcornDB extends DBSchema {
  kv: { key: string; value: unknown };
  movies: { key: number; value: Movie };
  interactions: {
    key: number;
    value: Interaction;
    indexes: { byMovie: number; byTs: number };
  };
  lists: {
    key: number; // movieId — a movie lives in exactly one list
    value: ListEntry;
    indexes: { byList: string };
  };
}

let dbp: Promise<IDBPDatabase<PopcornDB>> | null = null;

export function db() {
  if (!dbp) {
    dbp = openDB<PopcornDB>('popcorn', 1, {
      upgrade(d) {
        d.createObjectStore('kv');
        d.createObjectStore('movies', { keyPath: 'id' });
        const i = d.createObjectStore('interactions', { keyPath: 'id', autoIncrement: true });
        i.createIndex('byMovie', 'movieId');
        i.createIndex('byTs', 'ts');
        const l = d.createObjectStore('lists', { keyPath: 'movieId' });
        l.createIndex('byList', 'list');
      },
    });
  }
  return dbp;
}

export async function kvGet<T>(key: string): Promise<T | undefined> {
  return (await (await db()).get('kv', key)) as T | undefined;
}
export async function kvSet(key: string, value: unknown) {
  await (await db()).put('kv', value, key);
}

export async function getProfile() {
  return kvGet<TasteProfile>('profile');
}
export async function saveProfile(p: TasteProfile) {
  return kvSet('profile', p);
}
export async function getSettings() {
  return kvGet<Settings>('settings');
}
export async function saveSettings(s: Settings) {
  return kvSet('settings', s);
}

export async function putMovies(movies: Movie[]) {
  const tx = (await db()).transaction('movies', 'readwrite');
  await Promise.all([...movies.map((m) => tx.store.put(m)), tx.done]);
}
export async function getMovie(id: number) {
  return (await db()).get('movies', id);
}
export async function getMovies(ids: number[]) {
  const d = await db();
  const tx = d.transaction('movies');
  const out = await Promise.all(ids.map((id) => tx.store.get(id)));
  return out.filter(Boolean) as Movie[];
}

export async function logInteraction(i: Interaction) {
  return (await db()).add('interactions', i);
}
export async function interactionCount() {
  return (await db()).count('interactions');
}

export async function setList(entry: ListEntry) {
  return (await db()).put('lists', entry);
}
export async function removeFromList(movieId: number) {
  return (await db()).delete('lists', movieId);
}
export async function allLists() {
  return (await db()).getAll('lists');
}

/* ---------- Portability: 1-tap JSON export / import ---------- */

export interface Backup {
  app: 'popcorn';
  version: 1;
  exportedAt: string;
  kv: Record<string, unknown>;
  movies: Movie[];
  interactions: Interaction[];
  lists: ListEntry[];
}

export async function exportAll(): Promise<Backup> {
  const d = await db();
  const keys = await d.getAllKeys('kv');
  const kv: Record<string, unknown> = {};
  for (const k of keys) kv[k] = await d.get('kv', k);
  // Never export secrets.
  if (kv.settings && typeof kv.settings === 'object') {
    kv.settings = { ...(kv.settings as Settings), tmdbKey: '', watchmodeKey: '', geminiKey: '', supabaseAnonKey: '' };
  }
  return {
    app: 'popcorn',
    version: 1,
    exportedAt: new Date().toISOString(),
    kv,
    movies: await d.getAll('movies'),
    interactions: await d.getAll('interactions'),
    lists: await d.getAll('lists'),
  };
}

export async function importAll(b: Backup) {
  if (b?.app !== 'popcorn') throw new Error('Not a Popcorn backup file');
  const d = await db();
  const current = (await d.get('kv', 'settings')) as Settings | undefined;
  const tx = d.transaction(['kv', 'movies', 'interactions', 'lists'], 'readwrite');
  await Promise.all([
    tx.objectStore('kv').clear(),
    tx.objectStore('movies').clear(),
    tx.objectStore('interactions').clear(),
    tx.objectStore('lists').clear(),
  ]);
  for (const [k, v] of Object.entries(b.kv ?? {})) {
    let value = v;
    // Keep this device's keys when restoring.
    if (k === 'settings' && current) {
      const s = v as Settings;
      value = {
        ...s,
        tmdbKey: current.tmdbKey,
        watchmodeKey: current.watchmodeKey,
        geminiKey: current.geminiKey,
        supabaseAnonKey: current.supabaseAnonKey,
        supabaseUrl: s.supabaseUrl || current.supabaseUrl,
      };
    }
    await tx.objectStore('kv').put(value, k);
  }
  for (const m of b.movies ?? []) await tx.objectStore('movies').put(m);
  for (const i of b.interactions ?? []) {
    const { id, ...rest } = i;
    await tx.objectStore('interactions').put(id !== undefined ? i : rest);
  }
  for (const l of b.lists ?? []) await tx.objectStore('lists').put(l);
  await tx.done;
}

export async function wipeAll() {
  const d = await db();
  const tx = d.transaction(['kv', 'movies', 'interactions', 'lists'], 'readwrite');
  await Promise.all([
    tx.objectStore('movies').clear(),
    tx.objectStore('interactions').clear(),
    tx.objectStore('lists').clear(),
    tx.objectStore('kv').delete('profile'),
  ]);
  await tx.done;
}
