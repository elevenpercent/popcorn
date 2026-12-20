import { useCallback, useEffect, useRef, useState } from 'react';
import type { Candidate, ExplicitAction, Movie, ThemeFilter } from '../types';
import { useApp } from '../state/AppContext';
import { buildBatch, filterLabel } from '../engine/sourcing';
import { DWELL_LONG_MS, DWELL_SHORT_MS, scoreMovie } from '../engine/algo';
import { resolveAvailability } from '../engine/availability';
import { rerankByVibe } from '../engine/aiReranker';
import { posterUrl } from '../api/tmdb';
import { FeedCard } from '../components/FeedCard';
import { GenrePicker } from '../components/GenrePicker';
import { DetailsSheet } from '../components/DetailsSheet';
import { IconClose, IconSearch, IconUndo } from '../components/Icons';

const RENDER_WINDOW = 4;

interface FeedProps {
  active: boolean;
  externalTheme?: ThemeFilter | null;
  onExternalThemeConsumed?: () => void;
  onSearch: () => void;
  onOpenMeSetup: (target: 'stream' | 'keys') => void;
}

export function Feed({ active, externalTheme, onExternalThemeConsumed, onSearch, onOpenMeSetup }: FeedProps) {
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
  const [activeTheme, setActiveTheme] = useState<ThemeFilter | null>(null);
  const [scrollLocked, setScrollLocked] = useState(false);
  const engineMode: 'foryou' | 'cold' = feedTab === 'foryou' ? 'foryou' : 'cold';

  useEffect(() => {
    if (!externalTheme) return;
    setActiveTheme(externalTheme);
    setFeedTab('foryou');
    onExternalThemeConsumed?.();
  }, [externalTheme, onExternalThemeConsumed]);

  const [queue, setQueue] = useState<Candidate[]>([]);
  const [index, setIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const [exhausted, setExhausted] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [details, setDetails] = useState<Candidate | null>(null);
  const [toast, setToast] = useState('');
  const [undoVisible, setUndoVisible] = useState(false);

  const scroller = useRef<HTMLDivElement>(null);
  const live = useRef({ queue, index, lists, profile, settings, engineMode, feedTab, activeTheme });
  live.current = { queue, index, lists, profile, settings, engineMode, feedTab, activeTheme };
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
    toastTimer.current = window.setTimeout(() => setToast(''), 2000);
  }, []);

  /* -------------------------- batch loading ------------------------- */

  const seedsAndTaste = useCallback(() => {
    const loved = moviesIn('loved').reverse();
    const seeds: Movie[] = loved.length ? loved : [...moviesIn('liked'), ...moviesIn('watch')].reverse();
    return { loved, hated: moviesIn('hated').reverse(), seeds };
  }, [moviesIn]);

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
        theme: L.activeTheme,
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

      if (L.settings.geminiKey && L.engineMode === 'foryou' && !L.activeTheme && batch.length > 2) {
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

  useEffect(() => {
    if (ready && !live.current.queue.length) load('full');
  }, [ready, load]);

  const st = settings.streaming;
  const streamingKey = `${st.mode}|${st.country}|${st.vpnEnabled ? `${st.vpnMode}:${st.vpnCountries.join(',')}` : 'novpn'}|${st.services.join(',')}|${st.matchChannelEquivalents}|${st.customProviders.map((c) => c.id).join(',')}`;
  const themeKey = activeTheme ? `${activeTheme.kind}:${activeTheme.id}` : 'none';
  const fullResetKey = `${feedTab}|${themeKey}|${!!settings.tmdbKey}|${streamingKey}`;
  const firstFull = useRef(true);
  useEffect(() => {
    if (firstFull.current) {
      firstFull.current = false;
      return;
    }
    if (ready) load('full');
  }, [fullResetKey]); // eslint-disable-line react-hooks/exhaustive-deps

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

  useEffect(() => {
    if (ready && queue.length && !exhausted && queue.length - index <= 5) load('append');
  }, [index, queue.length, exhausted, ready, load]);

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
      const prevIdx = live.current.index;
      leaveCard(prevIdx);
      // Scrolling BACK UP to a card you already passed is a strong curiosity signal
      if (i < prevIdx) {
        const target = live.current.queue[i];
        if (target && !live.current.lists.has(target.movie.id)) {
          act(target.movie, 'revisit', { dwellMs: 0, source: 'scroll_back' });
        }
      }
      enteredAt.current = performance.now();
      setIndex(i);
    }
  }, [leaveCard, act]);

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
    undoTimer.current = window.setTimeout(() => setUndoVisible(false), 4000);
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
      scrollNext(i);
    },
    [act, showUndo, scrollNext],
  );

  const onToggleLove = useCallback(
    (c: Candidate) => {
      const state = live.current.lists.get(c.movie.id);
      if (state === 'loved' || state === 'liked') {
        removeFromLists(c.movie.id);
        return;
      }
      act(c.movie, 'love', { dwellMs: performance.now() - enteredAt.current, source: c.bucket });
      showUndo();
    },
    [act, removeFromLists, showUndo],
  );

  const onToggleWatched = useCallback(
    (c: Candidate) => {
      const state = live.current.lists.get(c.movie.id);
      if (state === 'watched') {
        removeFromLists(c.movie.id);
        showToast('Unmarked watched');
        return;
      }
      act(c.movie, 'watched', { dwellMs: performance.now() - enteredAt.current, source: c.bucket });
      showToast('Marked as watched');
    },
    [act, removeFromLists, showToast],
  );

  const onToggleBookmark = useCallback(
    (c: Candidate) => {
      const state = live.current.lists.get(c.movie.id);
      if (state === 'watch') {
        removeFromLists(c.movie.id);
        showToast('Removed from Watchlist');
        return;
      }
      act(c.movie, 'save', { dwellMs: performance.now() - enteredAt.current, source: c.bucket });
      showToast('Saved to Watchlist');
    },
    [act, removeFromLists, showToast],
  );

  const onUnmuteSignal = useCallback(
    (c: Candidate) => {
      act(c.movie, 'unmute_clip', { dwellMs: performance.now() - enteredAt.current, source: 'audio' });
    },
    [act],
  );

  const onHesitateSignal = useCallback(
    (c: Candidate) => {
      act(c.movie, 'hesitate', { dwellMs: performance.now() - enteredAt.current, source: 'hesitate' });
    },
    [act],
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
      } else if (e.key === 'ArrowRight' || e.key === 'l') {
        e.preventDefault();
        onSwipeCommit(cur, L.index, 'love');
      } else if (e.key === 'ArrowLeft' || e.key === 'h') {
        e.preventDefault();
        onSwipeCommit(cur, L.index, 'hate');
      } else if (e.key === 's' || e.key === 'b') {
        e.preventDefault();
        onToggleBookmark(cur);
      } else if (e.key === 'i') {
        e.preventDefault();
        onDetails(cur);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, details, canUndo, onSwipeCommit, onToggleBookmark, onDetails, onUndo]);

  /* ----------------------------- render ----------------------------- */

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#0a0a0a]">
      {/* Exact Instagram Reels floating top bar: For You | Genre + Search */}
      <header
        className="pointer-events-none absolute inset-x-0 top-0 z-20 px-4"
        style={{ paddingTop: 'max(8px, env(safe-area-inset-top, 0px))' }}
      >
        <div className="grid h-10 grid-cols-[1fr_auto_1fr] items-center">
          <div className="flex items-center">
            {(aiBusy || loading) && queue.length > 0 && (
              <span className="blink rounded-full bg-black/55 px-2.5 py-1 text-[11px] font-medium text-white/80">
                {aiBusy ? 'AI vibe' : 'Loading'}
              </span>
            )}
          </div>

          <div
            className="pointer-events-auto flex items-center gap-5"
            role="tablist"
            aria-label="Feed division"
          >
            <button
              type="button"
              id="mode-foryou"
              role="tab"
              aria-selected={feedTab === 'foryou'}
              onClick={() => setFeedTab('foryou')}
              className={`reels-icon-shadow relative py-1.5 text-[16px] tracking-[-0.015em] transition-colors ${
                feedTab === 'foryou' ? 'font-semibold text-white' : 'font-medium text-white/60 hover:text-white'
              }`}
            >
              For You
              {feedTab === 'foryou' && (
                <span className="absolute bottom-0 left-1/2 h-[2px] w-5 -translate-x-1/2 rounded-full bg-white" />
              )}
            </button>
            <button
              type="button"
              id="mode-genre"
              role="tab"
              aria-selected={feedTab === 'genre'}
              onClick={() => setFeedTab('genre')}
              className={`reels-icon-shadow relative py-1.5 text-[16px] tracking-[-0.015em] transition-colors ${
                feedTab === 'genre' ? 'font-semibold text-white' : 'font-medium text-white/60 hover:text-white'
              }`}
            >
              Genre
              {feedTab === 'genre' && (
                <span className="absolute bottom-0 left-1/2 h-[2px] w-5 -translate-x-1/2 rounded-full bg-white" />
              )}
            </button>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              id="search-button"
              onClick={onSearch}
              aria-label="Search movies"
              className="reels-icon-shadow pointer-events-auto -mr-1 flex h-10 w-10 items-center justify-center rounded-full text-white transition-transform active:scale-90"
            >
              <IconSearch width={21} height={21} strokeWidth={1.9} />
            </button>
          </div>
        </div>

        {activeTheme ? (
          <div className="pointer-events-auto mt-2 flex justify-center">
            <button
              type="button"
              id="active-theme-pill"
              onClick={() => setActiveTheme(null)}
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white px-3.5 text-[12px] font-semibold text-[#111111] active:scale-95"
            >
              <span>{activeTheme.label}</span>
              <IconClose width={13} height={13} />
            </button>
          </div>
        ) : (
          feedTab === 'genre' && (
            <div className="pointer-events-auto mt-2">
              <GenrePicker value={settings.filter} onChange={(filter) => updateSettings({ filter })} overlay />
            </div>
          )
        )}
      </header>

      <div
        ref={scroller}
        onScroll={onScroll}
        className="snap-feed h-full w-full"
        style={{ overflowY: scrollLocked ? 'hidden' : 'scroll' }}
        id="feed-scroller"
      >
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
            !!activeTheme || (c.bucket === 'filter' && !settings.filter.ids.every((g) => c.movie.genres.includes(g)));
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
              onSwipeAction={(action) => onSwipeCommit(card, i, action)}
              onToggleLove={() => onToggleLove(card)}
              onToggleWatched={() => onToggleWatched(card)}
              onToggleBookmark={() => onToggleBookmark(card)}
              onUnmuteSignal={() => onUnmuteSignal(card)}
              onHesitateSignal={() => onHesitateSignal(card)}
              onScrollLock={setScrollLocked}
              onDetails={() => onDetails(card)}
            />
          );
        })}

        {!queue.length && !exhausted && (
          <div className="snap-card flex h-full flex-col items-center justify-center gap-3">
            <span className="blink text-[13px] font-medium text-white/60">Loading feed…</span>
          </div>
        )}

        {exhausted && (
          <div className="snap-card flex h-full flex-col items-center justify-center gap-4 px-10 text-center">
            <p className="text-[20px] font-semibold tracking-[-0.02em] text-white">
              {activeTheme
                ? `No more ${activeTheme.label} films`
                : feedTab === 'genre'
                  ? `No more ${filterLabel(settings.filter)} films`
                  : 'You’re all caught up'}
            </p>
            <p className="text-[14px] text-white/65">
              {activeTheme
                ? 'Tap below to return to your personal feed.'
                : 'Try another genre or widen your watch preferences in Settings.'}
            </p>
            <button
              type="button"
              className="rounded-full bg-white px-5 py-2.5 text-[13px] font-medium text-[#111111]"
              onClick={() => (activeTheme ? setActiveTheme(null) : onOpenMeSetup('stream'))}
            >
              {activeTheme ? 'Back to For You' : 'Open Settings'}
            </button>
          </div>
        )}
      </div>

      {undoVisible && canUndo && (
        <div
          className="rise absolute inset-x-0 z-30 flex justify-center"
          style={{ top: feedTab === 'genre' || activeTheme ? '106px' : '60px' }}
        >
          <button
            type="button"
            id="feed-undo"
            onClick={onUndo}
            className="flex h-9 items-center gap-1.5 rounded-full bg-white px-4 text-[12px] font-medium text-[#111111] active:scale-95"
          >
            <IconUndo width={14} height={14} /> Undo
          </button>
        </div>
      )}

      {toast && (
        <div
          className="rise pointer-events-none absolute inset-x-0 z-30 flex justify-center"
          style={{
            top:
              undoVisible && canUndo
                ? feedTab === 'genre' || activeTheme
                  ? '148px'
                  : '102px'
                : feedTab === 'genre' || activeTheme
                  ? '106px'
                  : '60px',
          }}
        >
          <span className="rounded-full bg-black/75 px-4 py-1.5 text-[12px] font-medium text-white">
            {toast}
          </span>
        </div>
      )}

      <DetailsSheet
        movie={details?.movie ?? null}
        why={details ? details.aiReason ?? details.why : undefined}
        onExploreTheme={(t) => {
          setActiveTheme(t);
          showToast(`Exploring · ${t.label}`);
        }}
        onClose={() => setDetails(null)}
      />
    </div>
  );
}
