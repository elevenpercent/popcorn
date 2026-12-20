import { useEffect, useState } from 'react';
import type { ExplicitAction, Movie } from '../types';
import { useApp } from '../state/AppContext';
import { searchMovies } from '../api/tmdb';
import { FALLBACK_CATALOG } from '../data/fallbackCatalog';
import { Sheet } from './Sheet';
import { Poster } from './Poster';
import { DetailsSheet } from './DetailsSheet';
import { IconBookmark, IconHeart, IconThumb } from './Icons';

export function SearchSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { settings, lists, act } = useApp();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Movie[]>([]);
  const [loading, setLoading] = useState(false);
  const [details, setDetails] = useState<Movie | null>(null);

  useEffect(() => {
    if (!open) return;
    const q = query.trim();
    if (!q) {
      setResults([]);
      setLoading(false);
      return;
    }
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        if (settings.tmdbKey) {
          setResults(await searchMovies(settings.tmdbKey, q));
        } else {
          const lower = q.toLowerCase();
          setResults(
            FALLBACK_CATALOG.filter((m) => m.title.toLowerCase().includes(lower)).slice(0, 15),
          );
        }
      } catch {
        setResults([]);
      } finally {
        setLoading(false);
      }
    }, 260);
    return () => window.clearTimeout(timer);
  }, [open, query, settings.tmdbKey]);

  const quickAct = (m: Movie, a: ExplicitAction) => {
    act(m, a, { source: 'search' });
  };

  return (
    <>
      <Sheet open={open} onClose={onClose} title="Search Films" id="search-sheet">
        <div className="space-y-4">
          <input
            id="search-input"
            className="field"
            autoFocus
            value={query}
            placeholder="Search any movie to check apps & rate…"
            onChange={(e) => setQuery(e.target.value)}
          />
          {loading && <p className="blink text-center font-mono text-[12px] uppercase tracking-[0.14em] text-mute">Searching…</p>}
          {!loading && query.trim() && results.length === 0 && (
            <p className="py-8 text-center font-mono text-[12px] uppercase tracking-[0.14em] text-mute">No matches</p>
          )}
          {!query.trim() && (
            <p className="py-6 text-center text-[13px] leading-relaxed text-mute">
              Check exact Prime / Apple / VPN availability or rate classics to train Taste DNA.
            </p>
          )}
          <ul className="divide-y divide-line">
            {results.map((m) => {
              const current = lists.get(m.id);
              return (
                <li key={m.id} className="flex items-center gap-3 py-3">
                  <button
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    onClick={() => setDetails(m)}
                    aria-label={`Open ${m.title}`}
                  >
                    <Poster movie={m} size="w185" className="w-11 shrink-0 rounded-[3px]" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[15px] font-medium tracking-[-0.01em]">{m.title}</p>
                      <p className="mt-0.5 font-mono text-[12px] uppercase tracking-[0.06em] text-mute">
                        {[m.year || null, m.voteAverage ? `★ ${m.voteAverage.toFixed(1)}` : null, current ? current.toUpperCase() : null]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                  </button>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      aria-label={`Save ${m.title}`}
                      onClick={() => quickAct(m, 'save')}
                      className={`flex h-9 w-9 items-center justify-center rounded-full border ${
                        current === 'watch' ? 'border-paper bg-paper text-ink' : 'hairline text-paper hover:border-paper'
                      }`}
                    >
                      <IconBookmark width={14} height={14} />
                    </button>
                    <button
                      aria-label={`Hate ${m.title}`}
                      onClick={() => quickAct(m, 'hate')}
                      className={`flex h-9 w-9 items-center justify-center rounded-full border ${
                        current === 'hated' ? 'border-paper bg-paper text-ink' : 'hairline text-paper hover:border-paper'
                      }`}
                    >
                      <IconThumb down width={14} height={14} />
                    </button>
                    <button
                      aria-label={`Love ${m.title}`}
                      onClick={() => quickAct(m, 'love')}
                      className={`flex h-9 w-9 items-center justify-center rounded-full border ${
                        current === 'loved' ? 'border-paper bg-paper text-ink' : 'hairline text-paper hover:border-paper'
                      }`}
                    >
                      <IconHeart filled={current === 'loved'} width={14} height={14} />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </Sheet>
      <DetailsSheet movie={details} onClose={() => setDetails(null)} />
    </>
  );
}
