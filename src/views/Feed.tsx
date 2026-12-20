import { useCallback, useEffect, useRef, useState } from 'react';
import type { Candidate, ExplicitAction, Movie } from '../types';
import { useApp } from '../state/AppContext';
import { buildBatch, filterLabel } from '../engine/sourcing';
import { DWELL_LONG_MS, DWELL_SHORT_MS, scoreMovie } from '../engine/algo';
import { resolveAvailability } from '../engine/availability';
import { rerankByVibe } from '../engine/aiReranker';
import { posterUrl } from '../api/tmdb';
import { FeedCard, type HeartIntent } from '../components/FeedCard';
import { GenrePicker } from '../components/GenrePicker';
import { DetailsSheet } from '../components/DetailsSheet';
import { IconSearch, IconUndo } from '../components/Icons';

const RENDER_WINDOW = 4;

interface FeedProps {
  active: boolean;
  onSearch: () => void;
  onOpenMeSetup: (target: 'stream' | 'keys') => void;
}

export function Feed({ active, onSearch, onOpenMeSetup }: FeedProps) {
  const {
    ready,
    settings,
    updateSettings,
    profile,
    lists,
    act,
    removeFromLists,
    canUndo,
    undoLastAct,
    hydrate,
    moviesIn,
    interactionTotal,
  } = useApp();

  const [feedTab, setFeedTab] = useState<'foryou' | 'genre'>('foryou');
  const engineMode: 'foryou' | 'cold' = feedTab === 'foryou' ? 'foryou' : 'cold';

  const [queue, setQueue] = useState<Candidate[]>([]);
  const [index, setIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const [exhausted, setExhausted] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [details, setDetails] = useState<Candidate | null>(null);
  const [toast, setToast] = useState('');
  const [undoVisible, setUndoVisible] = useState(false);

  const scroller = useRef<HTMLDivElement>(null);
  const live = useRef({ queue, index, lists, profile, settings, engineMode, feedTab });
  live.current = { queue, index, lists, profile, settings, engineMode, feedTab };
  const gen = useRef(0);
  const busy = useRef(false);
  const round = useRef(0);
  const enteredAt = useRef(performance.now());
  const detailsOpened = useRef(new Set<number>());
  const dwellLongFired = useRef(new Set<number>());
  const prevInteractions = useRef(0);
  const undoTimer = useRef<number | null>(null);
  const toastTimer = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 2200);
  }, []);

  /* -------------------------- batch loading ------------------------- */

  const seedsAndTaste = useCallback(() => {
    const loved = moviesIn('loved').reverse();
    const seeds: Movie[] = loved.length ? loved : [...moviesIn('liked'), ...moviesIn('watch')].reverse();
    return { loved, hated: moviesIn('hated').reverse(), seeds };
  }, [moviesIn]);

  /**
   * loadMode:
   *  - 'append':   prefetch more cards at the tail
   *  - 'upcoming': keep cards up through `index` intact and replace everything after `index`
   *  - 'full':     fresh deck starting at card 0 (used on initial load or For You ↔ Genre switch)
   */
  const load = useCallback(
    async (loadMode: 'append' | 'upcoming' | 'full') => {
      if (busy.current && loadMode === 'append') return;
      const isReset = loadMode !== 'append';
      const myGen = isReset ? ++gen.current : gen.current;
      busy.current = true;
      setLoading(true);
      if (isReset) {
        setExhausted(false);
        round.current = 0;
      }
      if (loadMode === 'full') {
        setQueue([]);
        setIndex(0);
        if (scroller.current) scroller.current.scrollTop = 0;
      }

      const L = live.current;
      const keep =
        loadMode === 'full'
          ? []
          : loadMode === 'upcoming'
            ? L.queue.slice(0, L.index + 1)
            : L.queue;
      const exclude = new Set<number>([...L.lists.keys(), ...keep.map((c) => c.movie.id)]);
      const { loved, hated, seeds } = seedsAndTaste();

      const batch = await buildBatch({
        tmdbKey: L.settings.tmdbKey,
        profile: L.profile,
        mode: L.engineMode,
        filter: L.settings.filter,
        exclude,
        seeds,
        hydrate,
        streaming: L.settings.streaming,
        round: round.current++,
      });
      if (myGen !== gen.current) return;

      setQueue((q) => {
        const base =
          loadMode === 'full'
            ? []
            : loadMode === 'upcoming'
              ? q.slice(0, live.current.index + 1)
              : q;
        const have = new Set(base.map((c) => c.movie.id));
        return [...base, ...batch.filter((c) => !have.has(c.movie.id))];
      });
      if (loadMode === 'full') {
        enteredAt.current = performance.now();
      }
      if (!batch.length) setExhausted(true);
      busy.current = false;
      setLoading(false);

      // Algo 4: optional AI vibe rerank — never reorders what is currently on screen.
      if (L.settings.geminiKey && L.engineMode === 'foryou' && batch.length > 2) {
        setAiBusy(true);
        rerankByVibe({ apiKey: L.settings.geminiKey, model: L.settings.geminiModel, loved, hated, candidates: batch })
          .then((ranked) => {
            if (!ranked || myGen !== gen.current) return;
            const pos = new Map(ranked.map((c, i) => [c.movie.id, i]));
            const byId = new Map(ranked.map((c) => [c.movie.id, c]));
            setQueue((q) => {
              const cut = live.current.index + 2;
              const head = q.slice(0, cut);
              const tail = q.slice(cut);
              const others = tail.filter((c) => !pos.has(c.movie.id));
              const mine = tail
                .filter((c) => pos.has(c.movie.id))
                .map((c) => byId.get(c.movie.id)!)
                .sort((a, b) => pos.get(a.movie.id)! - pos.get(b.movie.id)!);
              return [...head, ...others, ...mine];
            });
          })
          .finally(() => setAiBusy(false));
      }
    },
    [hydrate, seedsAndTaste],
  );

  // Initial load
  useEffect(() => {
    if (ready && !live.current.queue.length) load('full');
  }, [ready, load]);

  // Switching top division (For You ↔ Genre) or changing keys/streaming → fresh deck
  const st = settings.streaming;
  const streamingKey = `${st.mode}|${st.country}|${st.vpnEnabled ? `${st.vpnMode}:${st.vpnCountries.join(',')}` : 'novpn'}|${st.services.join(',')}|${st.matchChannelEquivalents}|${st.customProviders.map((c) => c.id).join(',')}`;
  const fullResetKey = `${feedTab}|${!!settings.tmdbKey}|${streamingKey}`;
  const firstFull = useRef(true);
  useEffect(() => {
    if (firstFull.current) {
      firstFull.current = false;
      return;
    }
    if (ready) load('full');
  }, [fullResetKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Changing genre chip or Unicorn combo while in Genre → refresh all movies after current card
  const genreOnlyKey = `${settings.filter.kind}:${settings.filter.ids.join(',')}`;
  const firstGenre = useRef(true);
  useEffect(() => {
    if (firstGenre.current) {
      firstGenre.current = false;
      return;
    }
    if (!ready) return;
    if (live.current.feedTab === 'genre') {
      load(live.current.queue.length ? 'upcoming' : 'full');
      showToast(`Up next · ${filterLabel(settings.filter)}`);
    }
  }, [genreOnlyKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Prefetch next batch when ≤5 cards remain
  useEffect(() => {
    if (ready && queue.length && !exhausted && queue.length - index <= 5) load('append');
  }, [index, queue.length, exhausted, ready, load]);

  // Preload the next 3 posters into the HTTP/SW cache
  useEffect(() => {
    for (let i = 1; i <= 3; i++) {
      const c = queue[index + i];
      const url = c && posterUrl(c.movie.posterPath, 'w780');
      if (url) {
        const img = new Image();
        img.decoding = 'async';
        img.src = url;
      }
    }
  }, [index, queue]);

  /* ---------------------- dwell-time tracking ----------------------- */

  const leaveCard = useCallback(
    (i: number) => {
      const c = live.current.queue[i];
      if (!c) return;
      const dwell = performance.now() - enteredAt.current;
      if (
        live.current.lists.has(c.movie.id) ||
        detailsOpened.current.has(c.movie.id) ||
        dwellLongFired.current.has(c.movie.id)
      ) {
        return;
      }
      if (dwell < DWELL_SHORT_MS) {
        act(c.movie, 'dwell_short', { dwellMs: dwell, source: 'dwell' });
      }
    },
    [act],
  );

  // Live 4-second dwell timer: fire dwell_long once per unacted card while visible
  useEffect(() => {
    if (!active || !ready) return;
    const c = queue[index];
    if (!c || lists.has(c.movie.id) || dwellLongFired.current.has(c.movie.id)) return;
    const timer = window.setTimeout(() => {
      if (live.current.index !== index) return;
      if (live.current.lists.has(c.movie.id) || dwellLongFired.current.has(c.movie.id)) return;
      dwellLongFired.current.add(c.movie.id);
      act(c.movie, 'dwell_long', { dwellMs: DWELL_LONG_MS, source: 'dwell' });
    }, DWELL_LONG_MS);
    return () => window.clearTimeout(timer);
  }, [active, ready, queue, index, lists, act]);

  // Reset feed cleanly if taste profile was wiped
  useEffect(() => {
    if (ready && prevInteractions.current > 0 && interactionTotal === 0) {
      gen.current++;
      busy.current = false;
      dwellLongFired.current.clear();
      detailsOpened.current.clear();
      live.current.queue = [];
      live.current.index = 0;
      setIndex(0);
      setQueue([]);
      setExhausted(false);
      if (scroller.current) scroller.current.scrollTop = 0;
      enteredAt.current = performance.now();
      load('full');
    }
    prevInteractions.current = interactionTotal;
  }, [ready, interactionTotal, load]);

  const onScroll = useCallback(() => {
    const el = scroller.current;
    if (!el || !el.clientHeight) return;
    const i = Math.round(el.scrollTop / el.clientHeight);
    if (i !== live.current.index) {
      leaveCard(live.current.index);
      enteredAt.current = performance.now();
      setIndex(i);
    }
  }, [leaveCard]);

  // Pause dwell while Me tab is active and restore snap offset on return
  useEffect(() => {
    if (active) {
      enteredAt.current = performance.now();
      requestAnimationFrame(() => {
        const el = scroller.current;
        if (el && el.clientHeight) el.scrollTop = live.current.index * el.clientHeight;
      });
    }
  }, [active]);

  /* ---------------------------- actions ----------------------------- */

  const showUndo = useCallback(() => {
    setUndoVisible(true);
    if (undoTimer.current) window.clearTimeout(undoTimer.current);
    undoTimer.current = window.setTimeout(() => setUndoVisible(false), 4500);
  }, []);

  const scrollNext = useCallback((fromIdx: number) => {
    const el = scroller.current;
    if (el && el.clientHeight && live.current.index === fromIdx) {
      el.scrollTo({ top: (fromIdx + 1) * el.clientHeight, behavior: 'smooth' });
    }
  }, []);

  const onSwipeCommit = useCallback(
    (c: Candidate, i: number, action: ExplicitAction) => {
      const dwell = performance.now() - enteredAt.current;
      act(c.movie, action, { dwellMs: dwell, source: c.bucket });
      showUndo();
      if (navigator.vibrate) navigator.vibrate(action === 'hate' ? 18 : 10);
      scrollNext(i);
    },
    [act, showUndo, scrollNext],
  );

  const onHeart = useCallback(
    (c: Candidate, intent: HeartIntent) => {
      const dwell = performance.now() - enteredAt.current;
      if (intent === 'clear') {
        removeFromLists(c.movie.id);
        return;
      }
      act(c.movie, intent, { dwellMs: dwell, source: c.bucket });
      showUndo();
      if (navigator.vibrate) navigator.vibrate(intent === 'love' ? 18 : 8);
    },
    [act, removeFromLists, showUndo],
  );

  const onUndo = useCallback(async () => {
    if (undoTimer.current) window.clearTimeout(undoTimer.current);
    setUndoVisible(false);
    const movieId = await undoLastAct();
    if (movieId === null) return;
    const idx = live.current.queue.findIndex((c) => c.movie.id === movieId);
    const el = scroller.current;
    if (idx >= 0 && el && el.clientHeight) {
      setIndex(idx);
      enteredAt.current = performance.now();
      el.scrollTo({ top: idx * el.clientHeight, behavior: 'smooth' });
    }
  }, [undoLastAct]);

  const onDetails = useCallback(
    (c: Candidate) => {
      setDetails(c);
      if (!detailsOpened.current.has(c.movie.id)) {
        detailsOpened.current.add(c.movie.id);
        act(c.movie, 'open_details', { dwellMs: performance.now() - enteredAt.current, source: 'details' });
      }
    },
    [act],
  );

  // Keyboard navigation & quick triage (disabled while typing or a modal sheet is open)
  useEffect(() => {
    if (!active || details) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const L = live.current;
      const el = scroller.current;
      const cur = L.queue[L.index];
      if (e.key === 'z' && canUndo) {
        e.preventDefault();
        onUndo();
        return;
      }
      if (!cur) return;

      if (e.key === 'ArrowDown' || e.key === 'j') {
        e.preventDefault();
        if (el && el.clientHeight) {
          const next = Math.min(L.queue.length - 1, L.index + 1);
          el.scrollTo({ top: next * el.clientHeight, behavior: 'smooth' });
        }
      } else if (e.key === 'ArrowUp' || e.key === 'k') {
        e.preventDefault();
        if (el && el.clientHeight) {
          const prev = Math.max(0, L.index - 1);
          el.scrollTo({ top: prev * el.clientHeight, behavior: 'smooth' });
        }
      } else if (e.key === 'ArrowRight' || e.key === 's') {
        e.preventDefault();
        onSwipeCommit(cur, L.index, 'save');
      } else if (e.key === 'ArrowLeft' || e.key === 'h') {
        e.preventDefault();
        onSwipeCommit(cur, L.index, 'hate');
      } else if (e.key === 'l') {
        e.preventDefault();
        const state = L.lists.get(cur.movie.id);
        onHeart(cur, state === 'loved' ? 'clear' : state === 'liked' ? 'love' : 'like');
      } else if (e.key === 'i') {
        e.preventDefault();
        onDetails(cur);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, details, canUndo, onSwipeCommit, onHeart, onDetails, onUndo]);

  /* ----------------------------- render ----------------------------- */

  return (
    <div className="relative h-full w-full overflow-hidden bg-ink">
      {/* Floating Reels-style Top Bar: For You | Genre division + Search */}
      <header className="pointer-events-none absolute inset-x-0 top-0 z-20 px-3 pt-2.5">
        <div className="grid h-10 grid-cols-[1fr_auto_1fr] items-center">
          <div className="flex items-center">
            {(aiBusy || loading) && queue.length > 0 && (
              <span className="blink pointer-events-auto rounded-full border hairline bg-ink/85 px-2.5 py-1 font-mono text-[11px] uppercase tracking-[0.08em] text-mute">
                {aiBusy ? 'AI vibe' : 'Loading'}
              </span>
            )}
          </div>

          <div
            className="pointer-events-auto flex items-center rounded-full border hairline bg-ink/85 p-0.5"
            role="tablist"
            aria-label="Feed division"
          >
            <button
              type="button"
              id="mode-foryou"
              role="tab"
              aria-selected={feedTab === 'foryou'}
              onClick={() => setFeedTab('foryou')}
              className={`h-8 rounded-full px-4 font-mono text-[11px] font-medium uppercase tracking-[0.1em] transition-colors ${
                feedTab === 'foryou' ? 'bg-paper text-ink' : 'text-mute hover:text-paper'
              }`}
            >
              For You
            </button>
            <button
              type="button"
              id="mode-genre"
              role="tab"
              aria-selected={feedTab === 'genre'}
              onClick={() => setFeedTab('genre')}
              className={`h-8 rounded-full px-4 font-mono text-[11px] font-medium uppercase tracking-[0.1em] transition-colors ${
                feedTab === 'genre' ? 'bg-paper text-ink' : 'text-mute hover:text-paper'
              }`}
            >
              Genre
            </button>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              id="search-button"
              onClick={onSearch}
              aria-label="Search movies"
              className="pointer-events-auto flex h-10 w-10 items-center justify-center rounded-full border hairline bg-ink/85 text-paper transition-colors hover:border-paper active:scale-95"
            >
              <IconSearch width={18} height={18} />
            </button>
          </div>
        </div>

        {feedTab === 'genre' && (
          <div className="pointer-events-auto mt-2">
            <GenrePicker value={settings.filter} onChange={(filter) => updateSettings({ filter })} />
          </div>
        )}
      </header>

      <div ref={scroller} onScroll={onScroll} className="snap-feed h-full w-full" id="feed-scroller">
        {queue.map((c, i) => {
          if (Math.abs(i - index) > RENDER_WINDOW) {
            return <div key={c.movie.id} className="snap-card h-full" />;
          }
          const liveScore = scoreMovie(profile, c.movie, {
            bucket: c.bucket,
            seedTitle: c.seedTitle,
            filterLabel: filterLabel(settings.filter),
          });
          const keepOldWhy =
            c.bucket === 'filter' && !settings.filter.ids.every((g) => c.movie.genres.includes(g));
          const card: Candidate = {
            ...c,
            score: liveScore.score,
            why: keepOldWhy ? c.why : liveScore.why,
          };
          const avail = resolveAvailability(card.movie, settings.streaming);
          return (
            <FeedCard
              key={c.movie.id}
              c={card}
              index={i}
              isCurrent={i === index}
              feedActive={active}
              detailsOpen={!!details}
              listState={lists.get(c.movie.id)}
              avail={avail}
              onSwipeHate={() => onSwipeCommit(card, i, 'hate')}
              onSwipeSeeLater={() => onSwipeCommit(card, i, 'save')}
              onHeart={(intent) => onHeart(card, intent)}
              onDetails={() => onDetails(card)}
            />
          );
        })}

        {!queue.length && !exhausted && (
          <div className="snap-card flex h-full flex-col items-center justify-center gap-3">
            <span className="blink font-mono text-[11px] uppercase tracking-[0.22em] text-mute">Curating your feed</span>
          </div>
        )}

        {exhausted && (
          <div className="snap-card flex h-full flex-col items-center justify-center gap-5 px-10 text-center">
            <p className="font-mono text-[12px] uppercase tracking-[0.2em] text-mute">End of stack</p>
            <p className="text-balance text-[22px] font-semibold leading-tight tracking-[-0.02em]">
              {feedTab === 'genre'
                ? `No more ${filterLabel(settings.filter)} films match your current filters.`
                : settings.tmdbKey
                  ? 'Nothing new left in this stack right now.'
                  : 'You’ve reached the end of the offline catalog.'}
            </p>
            <p className="text-[14px] text-mute">
              {settings.tmdbKey
                ? 'Try another genre, tap the Unicorn mix, or widen your subscriptions in Me.'
                : 'Add a free TMDB key in Me → Keys for an unlimited live catalog.'}
            </p>
            <button
              type="button"
              className="btn btn-solid px-6"
              onClick={() => onOpenMeSetup(settings.tmdbKey ? 'stream' : 'keys')}
            >
              {settings.tmdbKey ? 'Adjust subscriptions' : 'Add TMDB key'}
            </button>
          </div>
        )}
      </div>

      {undoVisible && canUndo && (
        <div
          className="rise absolute inset-x-0 z-30 flex justify-center"
          style={{ top: feedTab === 'genre' ? '106px' : '60px' }}
        >
          <button
            type="button"
            id="feed-undo"
            onClick={onUndo}
            className="flex h-9 items-center gap-1.5 rounded-full border border-paper bg-ink/90 px-4 font-mono text-[11px] uppercase tracking-[0.12em] text-paper active:scale-95"
          >
            <IconUndo width={13} height={13} /> Undo
          </button>
        </div>
      )}

      {toast && (
        <div
          className="rise pointer-events-none absolute inset-x-0 z-30 flex justify-center"
          style={{
            top:
              undoVisible && canUndo
                ? feedTab === 'genre'
                  ? '150px'
                  : '104px'
                : feedTab === 'genre'
                  ? '106px'
                  : '60px',
          }}
        >
          <span className="rounded-full border border-paper bg-ink/90 px-4 py-2 font-mono text-[11px] uppercase tracking-[0.1em]">
            {toast}
          </span>
        </div>
      )}

      <DetailsSheet
        movie={details?.movie ?? null}
        why={details ? details.aiReason ?? details.why : undefined}
        onClose={() => setDetails(null)}
      />
    </div>
  );
}
