import type { Candidate, Movie, Settings, TasteProfile } from '../types';
import { liteProfile, mergeProfiles, scoreMovie, topTags } from '../engine/algo';
import { buildBatch } from '../engine/sourcing';
import { rerankByVibe } from '../engine/aiReranker';
import { genreName } from '../data/genres';

export interface StackPlayer {
  name: string;
  taste: TasteProfile;
  seen: number[];
}

/**
 * Build one shared stack for N players:
 *  - average every player's positive weights
 *  - hard-veto anything seen by ANYONE or matching ANYONE's hate tags
 *  - if an AI key is active, let Gemini curate the shared order
 */
export async function buildGroupStack(opts: {
  players: StackPlayer[];
  settings: Settings;
  hydrate: (m: Movie) => Promise<Movie>;
  hostLoved: Movie[];
  hostHated: Movie[];
  respectStreaming?: boolean;
  size?: number;
}): Promise<Candidate[]> {
  const { players, settings } = opts;
  const merged = mergeProfiles(players.map((p) => p.taste));
  const exclude = new Set(players.flatMap((p) => p.seen));
  const hasTaste = Object.keys(merged.profile.genres).length > 0;

  const raw = await buildBatch({
    tmdbKey: settings.tmdbKey,
    profile: merged.profile,
    mode: hasTaste ? 'foryou' : 'cold',
    filter: settings.filter,
    exclude,
    seeds: opts.hostLoved,
    hydrate: opts.hydrate,
    veto: merged,
    streaming: opts.respectStreaming ? settings.streaming : undefined,
    size: opts.size ?? 30,
  });

  // Re-explain each card for the group.
  let stack: Candidate[] = raw.map((c) => {
    const { score } = scoreMovie(merged.profile, c.movie, { bucket: c.bucket });
    return { ...c, score, why: c.bucket === 'graph' ? c.why : groupWhy(c, players) };
  });

  if (settings.geminiKey) {
    const shared = topTags(merged.profile.genres, 4).map(([g]) => genreName(Number(g)));
    const ai = await rerankByVibe({
      apiKey: settings.geminiKey,
      model: settings.geminiModel,
      loved: opts.hostLoved,
      hated: opts.hostHated,
      candidates: stack,
      groupNote: `${players.length} people (${players.map((p) => p.name).join(', ')}). Shared genre overlap: ${shared.join(', ') || 'unknown'}. Prefer crowd-pleasers everyone can agree on; avoid divisive picks.`,
    });
    if (ai) stack = ai;
  }
  return stack;
}

function groupWhy(c: Candidate, players: StackPlayer[]) {
  const fans = players.filter((p) => scoreMovie(liteProfile(p.taste), c.movie).score >= 62).map((p) => p.name);
  if (fans.length === players.length && players.length > 1) return 'Overlap pick · fits every taste';
  if (fans.length) return `Strong for ${fans.slice(0, 2).join(' & ')}${fans.length > 2 ? ` +${fans.length - 2}` : ''}`;
  if (c.bucket === 'wildcard') return 'Wildcard · neutral ground for all';
  return c.why;
}
