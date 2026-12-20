import { useMemo, useState } from 'react';
import type { ExplicitAction, ListName, Movie, TasteProfile } from '../types';
import { useApp } from '../state/AppContext';
import { scoreMovie, topTags } from '../engine/algo';
import { hasActiveProviderFilter, hasSelectedServices, resolveAvailability } from '../engine/availability';
import { genreName } from '../data/genres';
import { Poster } from '../components/Poster';
import { DetailsSheet } from '../components/DetailsSheet';
import { metaLine } from '../components/format';
import { IconClose, IconHeart, IconThumb } from '../components/Icons';

type Sub = 'watch' | 'loved' | 'liked' | 'hated' | 'dna';
const SUBS: { id: Sub; label: string }[] = [
  { id: 'watch', label: 'To Watch' },
  { id: 'loved', label: 'Loved' },
  { id: 'liked', label: 'Liked' },
  { id: 'hated', label: 'Hated' },
  { id: 'dna', label: 'Taste DNA' },
];

export function Taste() {
  const { lists, moviesIn, profile } = useApp();
  const [sub, setSub] = useState<Sub>('watch');
  const [details, setDetails] = useState<Movie | null>(null);
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    lists.forEach((l) => (c[l] = (c[l] ?? 0) + 1));
    return c;
  }, [lists]);

  return (
    <div className="flex h-full flex-col">
      <div className="no-scrollbar flex shrink-0 justify-between gap-3 overflow-x-auto border-b hairline px-4" role="tablist">
        {SUBS.map((s) => (
          <button
            key={s.id}
            id={`sub-${s.id}`}
            role="tab"
            aria-selected={sub === s.id}
            onClick={() => setSub(s.id)}
            className={`relative shrink-0 py-3.5 font-mono text-[11px] uppercase tracking-[0.04em] transition-colors ${sub === s.id ? 'text-paper' : 'text-mute hover:text-paper'}`}
          >
            {s.label}
            {s.id !== 'dna' && <span className="ml-1 text-mute">{counts[s.id] ?? 0}</span>}
            {sub === s.id && <span className="absolute inset-x-0 bottom-0 h-px bg-paper" />}
          </button>
        ))}
      </div>
      <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {sub === 'dna' ? <TasteDNA profile={profile} /> : <ListPane list={sub} movies={moviesIn(sub)} profile={profile} onOpen={setDetails} />}
      </div>
      <DetailsSheet movie={details} onClose={() => setDetails(null)} />
    </div>
  );
}

function ListPane({ list, movies, profile, onOpen }: { list: ListName; movies: Movie[]; profile: TasteProfile; onOpen: (m: Movie) => void }) {
  const { act, removeFromLists, settings } = useApp();
  const [open, setOpen] = useState<number | null>(null);
  const [onlyMine, setOnlyMine] = useState(false);

  const showFilterBar =
    list === 'watch' &&
    movies.length > 0 &&
    (hasActiveProviderFilter(settings.streaming) || hasSelectedServices(settings.streaming) || movies.some((m) => !!m.watchProviders));

  // To Watch is auto-ranked by live Match %.
  const allRows = useMemo(() => {
    const scored = movies.map((m) => ({
      m,
      score: scoreMovie(profile, m).score,
      avail: resolveAvailability(m, settings.streaming),
    }));
    return list === 'watch' ? scored.sort((a, b) => b.score - a.score) : scored.reverse();
  }, [movies, profile, list, settings.streaming]);

  const streamableCount = useMemo(
    () =>
      allRows.filter((r) =>
        hasSelectedServices(settings.streaming)
          ? r.avail.status === 'home' || r.avail.status === 'vpn'
          : r.avail.status === 'other_sub',
      ).length,
    [allRows, settings.streaming],
  );

  const rows = onlyMine
    ? allRows.filter((r) =>
        hasSelectedServices(settings.streaming)
          ? r.avail.status === 'home' || r.avail.status === 'vpn'
          : r.avail.status === 'other_sub',
      )
    : allRows;

  if (!allRows.length)
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 px-10 text-center">
        <p className="font-mono text-[12px] uppercase tracking-[0.2em] text-mute">Empty</p>
        <p className="text-[15px] text-mute">
          {list === 'watch' ? 'Tap “Haven’t seen → Save” in the feed to build your watchlist.' : 'Rate films you’ve seen in the feed and they’ll land here.'}
        </p>
      </div>
    );

  const rate = (m: Movie, a: ExplicitAction) => {
    act(m, a, { source: 'lists' });
    setOpen(null);
  };

  return (
    <div>
      {showFilterBar && (
        <div className="flex items-center gap-2 border-b hairline px-4 py-2.5">
          <button
            id="watch-filter-all"
            onClick={() => setOnlyMine(false)}
            className={`h-9 rounded-full border px-3.5 font-mono text-[11px] uppercase tracking-[0.08em] ${
              !onlyMine ? 'border-paper bg-paper text-ink' : 'hairline text-mute hover:text-paper'
            }`}
          >
            All ({allRows.length})
          </button>
          <button
            id="watch-filter-mine"
            onClick={() => setOnlyMine(true)}
            className={`h-9 rounded-full border px-3.5 font-mono text-[11px] uppercase tracking-[0.08em] ${
              onlyMine ? 'border-paper bg-paper text-ink' : 'hairline text-mute hover:text-paper'
            }`}
          >
            {hasSelectedServices(settings.streaming) ? 'On My Apps' : 'Streaming Now'} ({streamableCount})
          </button>
        </div>
      )}

      {!rows.length ? (
        <p className="px-6 py-12 text-center font-mono text-[12px] text-mute">No saved films match your current apps/VPN right now.</p>
      ) : (
        <ul className="divide-y divide-line">
          {rows.map(({ m, score, avail }, i) => {
            const onMine = avail.status === 'home' || avail.status === 'vpn';
            return (
              <li key={m.id} className="px-4">
                <div className="flex items-center gap-3.5 py-3">
                  {list === 'watch' && <span className="w-5 shrink-0 font-mono text-[11px] tabular-nums text-mute">{String(i + 1).padStart(2, '0')}</span>}
                  <button onClick={() => onOpen(m)} className="w-12 shrink-0" aria-label={`Open ${m.title}`}>
                    <Poster movie={m} size="w185" className="w-12 rounded-[3px]" />
                  </button>
                  <button className="min-w-0 flex-1 text-left" onClick={() => setOpen(open === m.id ? null : m.id)}>
                    <p className="truncate text-[15px] font-medium tracking-[-0.01em]">{m.title}</p>
                    <p className="mt-0.5 font-mono text-[12px] uppercase tracking-[0.06em] text-mute">{metaLine(m.year, m.runtime)}</p>
                    {list === 'watch' && avail.pill && (
                      <p className={`mt-1 truncate font-mono text-[12px] uppercase tracking-[0.04em] ${onMine ? 'text-paper' : 'text-mute'}`}>
                        {avail.pill}
                      </p>
                    )}
                  </button>
                  <span className="shrink-0 font-mono text-[12px] tabular-nums">{score}%</span>
                </div>
                {open === m.id && (
                  <div className="rise flex gap-2 pb-3">
                    {(['hate', 'like', 'love'] as const)
                      .filter((a) => `${a}d` !== list && !(a === 'love' && list === 'loved'))
                      .map((a) => (
                        <button key={a} className={`btn h-9 flex-1 ${a === 'love' ? 'btn-solid' : ''}`} onClick={() => rate(m, a)}>
                          {a === 'love' ? <IconHeart filled width={14} height={14} /> : <IconThumb down={a === 'hate'} width={14} height={14} />}
                          {list === 'watch' ? `Seen · ${a}` : a}
                        </button>
                      ))}
                    <button className="btn h-9 w-9 shrink-0 px-0" aria-label="Remove" onClick={() => removeFromLists(m.id)}>
                      <IconClose width={14} height={14} />
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function Bars({ title, items, label = (k: string) => k, negative }: { title: string; items: [string, number][]; label?: (k: string) => string; negative?: boolean }) {
  const max = Math.max(...items.map(([, w]) => Math.abs(w)), 1);
  return (
    <section className="border-b hairline px-4 py-5">
      <h3 className="label mb-3.5">{title}</h3>
      {items.length ? (
        <ul className="space-y-2.5">
          {items.map(([k, w]) => (
            <li key={k} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1.5">
              <span className="truncate text-[14px] capitalize">{label(k)}</span>
              <span className="font-mono text-[11px] tabular-nums text-mute">
                {negative ? '−' : '+'}
                {Math.abs(w).toFixed(1)}
              </span>
              <span className="col-span-2 h-px bg-line">
                <span className={`block h-px ${negative ? 'bg-mute' : 'bg-paper'}`} style={{ width: `${(Math.abs(w) / max) * 100}%` }} />
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="font-mono text-[12px] text-mute">— not enough signal yet</p>
      )}
    </section>
  );
}

function TasteDNA({ profile }: { profile: TasteProfile }) {
  const { interactionTotal, lists } = useApp();
  const avoid: [string, number][] = [
    ...topTags(profile.genres, 3, -1).map(([k, w]) => [genreName(Number(k)), w] as [string, number]),
    ...topTags(profile.keywords, 4, -1),
    ...topTags(profile.directors, 2, -1),
  ]
    .sort((a, b) => a[1] - b[1])
    .slice(0, 6);

  return (
    <div className="rise">
      <div className="grid grid-cols-3 divide-x divide-line border-b hairline">
        {[
          ['Ratings', profile.explicitCount],
          ['Signals', interactionTotal],
          ['Films', lists.size],
        ].map(([l, v]) => (
          <div key={l} className="px-4 py-5">
            <div className="text-[28px] font-semibold tabular-nums tracking-[-0.03em]">{v}</div>
            <div className="label mt-1">{l}</div>
          </div>
        ))}
      </div>
      <Bars title="Top vibes" items={topTags(profile.keywords, 8)} />
      <Bars title="Genres" items={topTags(profile.genres, 5)} label={(k) => genreName(Number(k))} />
      <Bars title="Directors" items={topTags(profile.directors, 5)} />
      <Bars title="Decades" items={topTags(profile.decades, 4)} />
      <Bars title="Avoid list" items={avoid} negative />
      <p className="px-4 py-6 text-center font-mono text-[12px] text-mute">
        Love +3 · Save +1.5 · Like +1 · Skip −0.5 · Hate −3 · Dwell ±0.3
      </p>
    </div>
  );
}
