import { useCallback, useEffect, useRef, useState } from 'react';
import type { Candidate, ExplicitAction, Movie } from '../types';
import { COLD_START_SWIPES } from '../types';
import { useApp } from '../state/AppContext';
import { buildBatch, filterLabel } from '../engine/sourcing';
import { DWELL_LONG_MS, DWELL_SHORT_MS, scoreMovie } from '../engine/algo';
import { resolveAvailability } from '../engine/availability';
import { rerankByVibe } from '../engine/aiReranker';
import { posterUrl } from '../api/tmdb';
import { FeedCard } from '../components/FeedCard';
import { GenrePicker } from '../components/GenrePicker';
import { DetailsSheet } from '../components/DetailsSheet';
import { IconUndo } from '../components/Icons';

const RENDER_WINDOW = 4;

interface FeedProps {
  active: boolean;
  onKeys: () => void;
  onStream: () => void;
}

export function Feed({ active, onKeys, onStream }: FeedProps) {
  const {
    ready,
    settings,
    updateSettings,
    profile,
    lists,
    act,
    canUndo,
    undoLastAct,
    hydrate,
    moviesIn,
    interactionTotal,
  } = useApp();
  const unlocked = profile.explicitCount >= COLD_START_SWIPES;
  const [modePref, setModePref] = useState<'foryou' | 'genre'>('foryou');
  const mode: 'foryou' | 'cold' = unlocked && modePref === 'foryou' ? 'foryou' : 'cold';

  const [queue, setQueue] = useState<Candidate[]>([]);
  const [acted, setActed] = useState<Record<number, ExplicitAction>>({});
  const [index, setIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const [exhausted, setExhausted] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [details, setDetails] = useState<Candidate | null>(null);
  const [toast, setToast] = useState('');
  const [undoVisible, setUndoVisible] = useState(false);

  const scroller = useRef<HTMLDivElement>(null);
  const live = useRef({ queue, index, acted, lists, profile, settings, mode });
  live.current = { queue, index, acted, lists, profile, settings, mode };
  const gen = useRef(0);
  const busy = useRef(false);
  const round = useRef(0);
  const enteredAt = useRef(performance.now());
  const detailsOpened = useRef(new Set<number>());
  const dwellLongFired = useRef(new Set<number>());
  const prevInteractions = useRef(0);
  const undoTimer = useRef<number | null>(null);
  const advanceTimer = useRef<number | null>(null);

  /* -------------------------- batch loading ------------------------- */

  const seedsAndTaste = useCallback(() => {
    const loved = moviesIn('loved').reverse();
    const seeds: Movie[] = loved.length ? loved : [...moviesIn('liked'), ...moviesIn('watch')].reverse();
    return { loved, hated: moviesIn('hated').reverse(), seeds };
  }, [moviesIn]);

  const load = useCallback(
    async (reset: boolean) => {
      if (busy.current && !reset) return;
      const myGen = reset ? ++gen.current : gen.current;
      busy.current = true;
      setLoading(true);
      if (reset) {
        setExhausted(false);
        round.current = 0;
      }
      const L = live.current;
      const keep = reset ? L.queue.slice(0, L.index + 1) : L.queue;
      const exclude = new Set<number>([...L.lists.keys(), ...keep.map((c) => c.movie.id)]);
      const { loved, hated, seeds } = seedsAndTaste();

      const batch = await buildBatch({
        tmdbKey: L.settings.tmdbKey,
        profile: L.profile,
        mode: L.mode,
        filter: L.settings.filter,
        exclude,
        seeds,
        hydrate,
        streaming: L.settings.streaming,
        round: round.current++,
      });
      if (myGen !== gen.current) return;

      setQueue((q) => {
        const base = reset ? q.slice(0, live.current.index + 1) : q;
        const have = new Set(base.map((c) => c.movie.id));
        return [...base, ...batch.filter((c) => !have.has(c.movie.id))];
      });
      if (!batch.length) setExhausted(true);
      busy.current = false;
      setLoading(false);

      // Algo 4: optional AI vibe rerank — never blocks the feed.
      if (L.settings.geminiKey && L.mode === 'foryou' && batch.length > 2) {
        setAiBusy(true);
        rerankByVibe({ apiKey: L.settings.geminiKey, model: L.settings.geminiModel, loved, hated, candidates: batch })
          .then((ranked) => {
            if (!ranked || myGen !== gen.current) return;
            const pos = new Map(ranked.map((c, i) => [c.movie.id, i]));
            const byId = new Map(ranked.map((c) => [c.movie.id, c]));
            setQueue((q) => {
              const cut = live.current.index + 2; // never reorder what's on screen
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

  // initial load
  useEffect(() => {
    if (ready && !live.current.queue.length) load(true);
  }, [ready, load]);

  // filter / mode / key / streaming change → refresh everything after the current card
  const st = settings.streaming;
  const streamingKey = `${st.mode}|${st.country}|${st.vpnEnabled ? `${st.vpnMode}:${st.vpnCountries.join(',')}` : 'novpn'}|${st.services.join(',')}|${st.matchChannelEquivalents}|${st.customProviders.map((c) => c.id).join(',')}`;
  const filterKey = `${settings.filter.kind}:${settings.filter.ids.join(',')}|${mode}|${!!settings.tmdbKey}|${streamingKey}`;
  const firstFilter = useRef(true);
  useEffect(() => {
    if (firstFilter.current) {
      firstFilter.current = false;
      return;
    }
    if (ready) load(true);
  }, [filterKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // unlock toast
  const wasUnlocked = useRef(unlocked);
  useEffect(() => {
    if (unlocked && !wasUnlocked.current) {
      setToast('For You unlocked — your feed is now personal');
      setTimeout(() => setToast(''), 3200);
    }
    wasUnlocked.current = unlocked;
  }, [unlocked]);

  // prefetch next batch when ≤5 cards remain
  useEffect(() => {
    if (ready && queue.length && !exhausted && queue.length - index <= 5) load(false);
  }, [index, queue.length, exhausted, ready, load]);

  // preload the next 3 posters into the HTTP/SW cache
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
        live.current.acted[c.movie.id] ||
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
    if (!c || acted[c.movie.id] || dwellLongFired.current.has(c.movie.id)) return;
    const timer = window.setTimeout(() => {
      if (live.current.index !== index) return;
      if (live.current.acted[c.movie.id] || dwellLongFired.current.has(c.movie.id)) return;
      dwellLongFired.current.add(c.movie.id);
      act(c.movie, 'dwell_long', { dwellMs: DWELL_LONG_MS, source: 'dwell' });
    }, DWELL_LONG_MS);
    return () => window.clearTimeout(timer);
  }, [active, ready, queue, index, acted, act]);

  // Reset feed cleanly if taste profile was wiped
  useEffect(() => {
    if (ready && prevInteractions.current > 0 && interactionTotal === 0) {
      gen.current++;
      busy.current = false;
      dwellLongFired.current.clear();
      detailsOpened.current.clear();
      live.current.queue = [];
      live.current.index = 0;
      live.current.acted = {};
      setActed({});
      setIndex(0);
      setQueue([]);
      setExhausted(false);
      if (scroller.current) scroller.current.scrollTop = 0;
      enteredAt.current = performance.now();
      load(true);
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

  // Pause dwell while another tab is active and restore snap offset on return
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

  const onAct = useCallback(
    (c: Candidate, i: number, action: ExplicitAction) => {
      const dwell = performance.now() - enteredAt.current;
      setActed((a) => ({ ...a, [c.movie.id]: action }));
      act(c.movie, action, { dwellMs: dwell, source: c.bucket });
      setUndoVisible(true);
      if (undoTimer.current) window.clearTimeout(undoTimer.current);
      undoTimer.current = window.setTimeout(() => setUndoVisible(false), 4500);
      if (navigator.vibrate) navigator.vibrate(action === 'love' || action === 'hate' ? 18 : 8);
      if (advanceTimer.current) window.clearTimeout(advanceTimer.current);
      advanceTimer.current = window.setTimeout(() => {
        const el = scroller.current;
        if (el && live.current.index === i) el.scrollTo({ top: (i + 1) * el.clientHeight, behavior: 'smooth' });
      }, 520);
    },
    [act],
  );

  const onUndo = useCallback(async () => {
    if (undoTimer.current) window.clearTimeout(undoTimer.current);
    if (advanceTimer.current) window.clearTimeout(advanceTimer.current);
    setUndoVisible(false);
    const movieId = await undoLastAct();
    if (movieId === null) return;
    setActed((prev) => {
      const next = { ...prev };
      delete next[movieId];
      return next;
    });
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
      } else if (e.key === 's' && !L.acted[cur.movie.id]) {
        e.preventDefault();
        onAct(cur, L.index, 'save');
      } else if (e.key === 'l' && !L.acted[cur.movie.id]) {
        e.preventDefault();
        onAct(cur, L.index, 'love');
      } else if (e.key === 'x' && !L.acted[cur.movie.id]) {
        e.preventDefault();
        onAct(cur, L.index, 'skip');
      } else if (e.key === 'i') {
        e.preventDefault();
        onDetails(cur);
      } else if (e.key === 'z' && canUndo) {
        e.preventDefault();
        onUndo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, details, canUndo, onAct, onDetails, onUndo]);

  /* ----------------------------- render ----------------------------- */

  const progress = Math.min(profile.explicitCount, COLD_START_SWIPES);

  return (
    <div className="relative flex h-full flex-col">
      <div className="relative z-20 shrink-0 border-b hairline bg-ink">
        <div className="flex h-[50px] items-center gap-2 px-4">
          <div className="flex shrink-0 items-center rounded-full border hairline p-0.5" role="tablist" aria-label="Feed mode">
            <button
              id="mode-foryou"
              role="tab"
              aria-selected={mode === 'foryou'}
              disabled={!unlocked}
              onClick={() => setModePref('foryou')}
              className={`relative h-8 rounded-full px-3 font-mono text-[11px] uppercase tracking-[0.06em] transition-colors ${
                mode === 'foryou' ? 'bg-paper text-ink' : 'text-mute'
              } ${unlocked ? 'hover:text-paper' : ''}`}
              title={unlocked ? 'Personal feed' : `Unlocks after ${COLD_START_SWIPES} ratings`}
            >
              {unlocked ? 'For You' : `${progress}/${COLD_START_SWIPES}`}
            </button>
            <button
              id="mode-genre"
              role="tab"
              aria-selected={mode === 'cold'}
              onClick={() => setModePref('genre')}
              className={`h-8 rounded-full px-3 font-mono text-[11px] uppercase tracking-[0.06em] transition-colors ${
                mode === 'cold' ? 'bg-paper text-ink' : 'text-mute hover:text-paper'
              }`}
            >
              Genre
            </button>
          </div>
          <div className="min-w-0 flex-1 overflow-hidden">
            <GenrePicker value={settings.filter} onChange={(filter) => updateSettings({ filter })} />
          </div>
        </div>
        {!unlocked && (
          <div className="absolute inset-x-0 bottom-0 h-px bg-line">
            <div className="h-px bg-paper transition-[width] duration-500" style={{ width: `${(progress / COLD_START_SWIPES) * 100}%` }} />
          </div>
        )}
      </div>

      {(aiBusy || loading) && unlocked && (
        <span className="blink pointer-events-none absolute right-4 top-[58px] z-20 border hairline bg-ink px-2 py-0.5 font-mono text-[11px] uppercase tracking-[0.1em] text-mute">
          {aiBusy ? 'AI vibe check' : 'Curating'}
        </span>
      )}

      <div ref={scroller} onScroll={onScroll} className="snap-feed min-h-0 flex-1" id="feed-scroller">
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
            c.bucket === 'cold' && !settings.filter.ids.every((g) => c.movie.genres.includes(g));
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
              acted={acted[c.movie.id]}
              avail={avail}
              onAct={(a) => onAct(card, i, a)}
              onDetails={() => onDetails(card)}
            />
          );
        })}

        {!queue.length && (
          <div className="snap-card flex h-full flex-col items-center justify-center gap-3">
            <span className="blink font-mono text-[11px] uppercase tracking-[0.22em] text-mute">Curating your stack</span>
          </div>
        )}

        {exhausted && queue.length > 0 && (
          <div className="snap-card flex h-full flex-col items-center justify-center gap-5 px-10 text-center">
            <p className="font-mono text-[12px] uppercase tracking-[0.2em] text-mute">End of stack</p>
            <p className="text-balance text-[22px] font-semibold leading-tight tracking-[-0.02em]">
              {settings.tmdbKey ? `Nothing new in ${filterLabel(settings.filter)} right now.` : 'You’ve triaged the whole offline catalog.'}
            </p>
            <p className="text-[14px] text-mute">
              {settings.tmdbKey ? 'Try another genre, combo, or enable VPN / more providers.' : 'Add a free TMDB key for an unlimited, live catalog.'}
            </p>
            <button className="btn btn-solid px-6" onClick={settings.tmdbKey ? onStream : onKeys}>
              {settings.tmdbKey ? 'Adjust providers' : 'Add TMDB key'}
            </button>
          </div>
        )}
      </div>

      {undoVisible && canUndo && (
        <div className="rise absolute inset-x-0 top-[60px] z-30 flex justify-center">
          <button
            id="feed-undo"
            onClick={onUndo}
            className="flex h-9 items-center gap-1.5 rounded-full border border-paper bg-ink px-4 font-mono text-[11px] uppercase tracking-[0.12em] text-paper active:scale-95"
          >
            <IconUndo width={13} height={13} /> Undo
          </button>
        </div>
      )}

      {toast && (
        <div
          className="rise pointer-events-none absolute inset-x-0 z-30 flex justify-center"
          style={{ top: undoVisible && canUndo ? '104px' : '60px' }}
        >
          <span className="rounded-full border border-paper bg-ink px-4 py-2 font-mono text-[11px] uppercase tracking-[0.1em]">{toast}</span>
        </div>
      )}

      <DetailsSheet movie={details?.movie ?? null} why={details ? details.aiReason ?? details.why : undefined} onClose={() => setDetails(null)} />
    </div>
  );
}
