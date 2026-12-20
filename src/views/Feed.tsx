import { useCallback, useEffect, useRef, useState } from 'react';
import type { Candidate, ExplicitAction, Movie } from '../types';
import { COLD_START_SWIPES } from '../types';
import { useApp } from '../state/AppContext';
import { buildBatch, filterLabel } from '../engine/sourcing';
import { DWELL_LONG_MS, DWELL_SHORT_MS, scoreMovie } from '../engine/algo';
import { resolveAvailability } from '../engine/availability';
import { rerankByVibe } from '../engine/aiReranker';
import { posterUrl } from '../api/tmdb';
import { ActionDock } from '../components/FeedCard';
import { SwipeDeck, type DeckItem, type SwipeDeckHandle, type SwipeDirection } from '../components/SwipeDeck';
import { GenrePicker } from '../components/GenrePicker';
import { DetailsSheet } from '../components/DetailsSheet';
import { IconUndo } from '../components/Icons';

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
  const [index, setIndex] = useState(0);
  const [seenMode, setSeenMode] = useState(false);
  const [loading, setLoading] = useState(false);
  const [exhausted, setExhausted] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [details, setDetails] = useState<Candidate | null>(null);
  const [toast, setToast] = useState('');
  const [undoVisible, setUndoVisible] = useState(false);

  const deckRef = useRef<SwipeDeckHandle>(null);
  const pendingAction = useRef<{ movieId: number; action: ExplicitAction } | null>(null);
  const live = useRef({ queue, index, seenMode, lists, profile, settings, mode });
  live.current = { queue, index, seenMode, lists, profile, settings, mode };
  const gen = useRef(0);
  const busy = useRef(false);
  const round = useRef(0);
  const enteredAt = useRef(performance.now());
  const detailsOpened = useRef(new Set<number>());
  const dwellLongFired = useRef(new Set<number>());
  const prevInteractions = useRef(0);
  const undoTimer = useRef<number | null>(null);

  const currentRaw = queue[index];
  const nextRaw = queue[index + 1];

  // Reset Seen It toggle whenever the active card changes
  useEffect(() => {
    setSeenMode(false);
  }, [currentRaw?.movie.id]);

  /* -------------------------- batch loading ------------------------- */

  const seedsAndTaste = useCallback(() => {
    const loved = moviesIn('loved').reverse();
    const seeds: Movie[] = loved.length ? loved : [...moviesIn('liked'), ...moviesIn('watch')].reverse();
    return { loved, hated: moviesIn('hated').reverse(), seeds };
  }, [moviesIn]);

  const leaveUnactedCard = useCallback(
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
      const keep = reset ? L.queue.slice(0, L.index) : L.queue;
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
        const base = reset ? q.slice(0, live.current.index) : q;
        const have = new Set(base.map((c) => c.movie.id));
        return [...base, ...batch.filter((c) => !have.has(c.movie.id))];
      });
      if (reset) {
        enteredAt.current = performance.now();
        setSeenMode(false);
      }
      if (!batch.length) setExhausted(true);
      busy.current = false;
      setLoading(false);

      // Algo 4: optional AI vibe rerank — never reorders the top or peeking card.
      if (L.settings.geminiKey && L.mode === 'foryou' && batch.length > 2) {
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

  // initial load
  useEffect(() => {
    if (ready && !live.current.queue.length) load(true);
  }, [ready, load]);

  // filter / mode / key / streaming change → swap active stack immediately while preserving undo history
  const st = settings.streaming;
  const streamingKey = `${st.mode}|${st.country}|${st.vpnEnabled ? `${st.vpnMode}:${st.vpnCountries.join(',')}` : 'novpn'}|${st.services.join(',')}|${st.matchChannelEquivalents}|${st.customProviders.map((c) => c.id).join(',')}`;
  const filterKey = `${settings.filter.kind}:${settings.filter.ids.join(',')}|${mode}|${!!settings.tmdbKey}|${streamingKey}`;
  const firstFilter = useRef(true);
  useEffect(() => {
    if (firstFilter.current) {
      firstFilter.current = false;
      return;
    }
    if (ready) {
      if (live.current.queue.length > live.current.index) leaveUnactedCard(live.current.index);
      load(true);
    }
  }, [filterKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // unlock toast
  const wasUnlocked = useRef(unlocked);
  useEffect(() => {
    if (unlocked && !wasUnlocked.current) {
      setToast('For You unlocked — your deck is now personal');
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

  // Reset deck cleanly if taste profile was wiped
  useEffect(() => {
    if (ready && prevInteractions.current > 0 && interactionTotal === 0) {
      gen.current++;
      busy.current = false;
      dwellLongFired.current.clear();
      detailsOpened.current.clear();
      pendingAction.current = null;
      live.current.queue = [];
      live.current.index = 0;
      setIndex(0);
      setSeenMode(false);
      setQueue([]);
      setExhausted(false);
      enteredAt.current = performance.now();
      load(true);
    }
    prevInteractions.current = interactionTotal;
  }, [ready, interactionTotal, load]);

  useEffect(() => {
    if (active) enteredAt.current = performance.now();
  }, [active]);

  /* ---------------------------- actions ----------------------------- */

  const decorate = useCallback(
    (c: Candidate): DeckItem => {
      const liveScore = scoreMovie(profile, c.movie, {
        bucket: c.bucket,
        seedTitle: c.seedTitle,
        filterLabel: filterLabel(settings.filter),
      });
      const keepOldWhy = c.bucket === 'cold' && !settings.filter.ids.every((g) => c.movie.genres.includes(g));
      const candidate: Candidate = {
        ...c,
        score: liveScore.score,
        why: keepOldWhy ? c.why : liveScore.why,
      };
      return {
        candidate,
        avail: resolveAvailability(candidate.movie, settings.streaming),
      };
    },
    [profile, settings.filter, settings.streaming],
  );

  const commitAction = useCallback(
    (c: Candidate, action: ExplicitAction) => {
      const dwell = performance.now() - enteredAt.current;
      act(c.movie, action, { dwellMs: dwell, source: c.bucket });
      setUndoVisible(true);
      if (undoTimer.current) window.clearTimeout(undoTimer.current);
      undoTimer.current = window.setTimeout(() => setUndoVisible(false), 4500);
      if (navigator.vibrate) navigator.vibrate(action === 'love' || action === 'hate' ? 18 : 8);
      enteredAt.current = performance.now();
      setSeenMode(false);
      setIndex((i) => i + 1);
    },
    [act],
  );

  const onDeckSwipe = useCallback(
    (dir: SwipeDirection) => {
      const L = live.current;
      const cur = L.queue[L.index];
      if (!cur) return;

      const pending = pendingAction.current;
      pendingAction.current = null;
      let action: ExplicitAction;
      if (pending && pending.movieId === cur.movie.id) {
        action = pending.action;
      } else if (L.seenMode) {
        action = dir === 'left' ? 'hate' : dir === 'up' ? 'like' : 'love';
      } else {
        action = dir === 'left' ? 'skip' : dir === 'up' ? 'love' : 'save';
      }
      commitAction(cur, action);
    },
    [commitAction],
  );

  const triggerAction = useCallback((action: ExplicitAction) => {
    const L = live.current;
    const cur = L.queue[L.index];
    if (!cur) return;
    pendingAction.current = { movieId: cur.movie.id, action };
    if (action === 'skip') deckRef.current?.fly('left', '← SKIP');
    else if (action === 'hate') deckRef.current?.fly('left', '← HATE');
    else if (action === 'save') deckRef.current?.fly('right', 'SAVE →');
    else if (action === 'like') deckRef.current?.fly('up', '↑ LIKED');
    else if (action === 'love') {
      if (L.seenMode) deckRef.current?.fly('right', 'LOVE →');
      else deckRef.current?.fly('up', '↑ LOVED');
    }
  }, []);

  const onUndo = useCallback(async () => {
    if (undoTimer.current) window.clearTimeout(undoTimer.current);
    pendingAction.current = null;
    setUndoVisible(false);
    const movieId = await undoLastAct();
    if (movieId === null) return;
    const idx = live.current.queue.findIndex((c) => c.movie.id === movieId);
    if (idx >= 0) {
      enteredAt.current = performance.now();
      setSeenMode(false);
      setIndex(idx);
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

  // Keyboard swipe shortcuts (disabled while typing or a modal sheet is open)
  useEffect(() => {
    if (!active || details) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const L = live.current;
      const cur = L.queue[L.index];

      if (e.key === 'z' && canUndo) {
        e.preventDefault();
        onUndo();
        return;
      }
      if (!cur) return;

      if (e.key === 'ArrowLeft' || e.key === 'x') {
        e.preventDefault();
        triggerAction(L.seenMode ? 'hate' : 'skip');
      } else if (e.key === 'ArrowRight' || e.key === 's') {
        e.preventDefault();
        triggerAction(L.seenMode ? 'love' : 'save');
      } else if (e.key === 'ArrowUp' || e.key === 'l') {
        e.preventDefault();
        triggerAction(L.seenMode ? 'like' : 'love');
      } else if (e.key === 'h') {
        e.preventDefault();
        triggerAction('hate');
      } else if (e.key === 'k') {
        e.preventDefault();
        triggerAction('like');
      } else if (e.key === 'e') {
        e.preventDefault();
        setSeenMode((v) => !v);
      } else if (e.key === 'i') {
        e.preventDefault();
        onDetails(cur);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, details, canUndo, triggerAction, onDetails, onUndo]);

  /* ----------------------------- render ----------------------------- */

  const progress = Math.min(profile.explicitCount, COLD_START_SWIPES);
  const currentItem = currentRaw ? decorate(currentRaw) : null;
  const nextItem = nextRaw ? decorate(nextRaw) : null;
  const swipeLabels = seenMode
    ? { left: '← HATE', right: 'LOVE →', up: '↑ LIKED' }
    : { left: '← SKIP', right: 'SAVE →', up: '↑ LOVED' };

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
              title={unlocked ? 'Personal feed' : `Unlocks after ${COLD_START_SWIPES} swipes`}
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
        <span className="blink pointer-events-none absolute right-5 top-[58px] z-30 border hairline bg-ink px-2 py-0.5 font-mono text-[11px] uppercase tracking-[0.1em] text-mute">
          {aiBusy ? 'AI vibe check' : 'Curating'}
        </span>
      )}

      {currentItem ? (
        <div className="flex min-h-0 flex-1 flex-col" id="feed-scroller">
          <SwipeDeck
            ref={deckRef}
            current={currentItem}
            next={nextItem}
            labels={swipeLabels}
            allowUp
            modeBanner={seenMode ? 'Seen it · Swipe to rate' : null}
            onSwipe={onDeckSwipe}
            onDetails={onDetails}
          />
          <ActionDock seenMode={seenMode} onToggleSeen={setSeenMode} onTrigger={triggerAction} />
        </div>
      ) : exhausted && queue.length > 0 ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-5 px-10 text-center">
          <p className="font-mono text-[12px] uppercase tracking-[0.2em] text-mute">End of stack</p>
          <p className="text-balance text-[22px] font-semibold leading-tight tracking-[-0.02em]">
            {settings.tmdbKey ? `Nothing new in ${filterLabel(settings.filter)} right now.` : 'You’ve swiped the whole offline catalog.'}
          </p>
          <p className="text-[14px] text-mute">
            {settings.tmdbKey ? 'Try another genre, combo, or enable VPN / more providers.' : 'Add a free TMDB key for an unlimited, live catalog.'}
          </p>
          <button className="btn btn-solid px-6" onClick={settings.tmdbKey ? onStream : onKeys}>
            {settings.tmdbKey ? 'Adjust providers' : 'Add TMDB key'}
          </button>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3">
          <span className="blink font-mono text-[11px] uppercase tracking-[0.22em] text-mute">Curating your stack</span>
        </div>
      )}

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
