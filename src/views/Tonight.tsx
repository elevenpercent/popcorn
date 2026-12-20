import { useCallback, useMemo, useRef, useState } from 'react';
import type { Candidate, Movie, TasteProfile, ThemeFilter } from '../types';
import { useApp } from '../state/AppContext';
import { buildBatch } from '../engine/sourcing';
import { scoreMovie } from '../engine/algo';
import { resolveAvailability } from '../engine/availability';
import { SwipeDeck, type DeckItem, type SwipeDeckHandle, type SwipeDirection } from '../components/SwipeDeck';
import { DetailsSheet } from '../components/DetailsSheet';
import { Poster } from '../components/Poster';
import { fmtRuntime } from '../components/format';
import { IconClose, IconHeart, IconUnicorn } from '../components/Icons';

interface MoodOption {
  id: string;
  label: string;
  subtitle: string;
  genres: number[];
}

const MOODS: MoodOption[] = [
  { id: 'thrill', label: 'Edge of my seat', subtitle: 'Thrillers & tension', genres: [53, 28, 9648] },
  { id: 'laugh', label: 'Laugh hard', subtitle: 'Sharp comedies', genres: [35] },
  { id: 'mind', label: 'Mind-bender', subtitle: 'Twists & sci-fi', genres: [878, 9648, 53] },
  { id: 'comfort', label: 'Comfort watch', subtitle: 'Warm & easygoing', genres: [35, 10749, 16, 12] },
  { id: 'dark', label: 'Dark & gritty', subtitle: 'Crime, noir & dread', genres: [80, 27, 53] },
  { id: 'drama', label: 'Deep drama', subtitle: 'Story & character', genres: [18, 36] },
];

const STACK_SIZE = 10;
const TARGET_YES = 3;

function tiltProfileForMood(profile: TasteProfile, mood: MoodOption | null): TasteProfile {
  if (!mood) return profile;
  const genres = { ...profile.genres };
  for (const gid of mood.genres) {
    genres[String(gid)] = (genres[String(gid)] ?? 0) + 4.5;
  }
  return { ...profile, genres };
}

export function Tonight({ onExploreTheme }: { onExploreTheme?: (theme: ThemeFilter) => void }) {
  const { profile, lists, moviesIn, settings, hydrate } = useApp();
  const [phase, setPhase] = useState<'mood' | 'loading' | 'swipe' | 'result'>('mood');
  const [chosenMood, setChosenMood] = useState<MoodOption | null>(null);
  const [stack, setStack] = useState<Candidate[]>([]);
  const [cursor, setCursor] = useState(0);
  const [yesPicks, setYesPicks] = useState<Candidate[]>([]);
  const [resultIdx, setResultIdx] = useState(0);
  const [details, setDetails] = useState<Movie | null>(null);
  const deckRef = useRef<SwipeDeckHandle>(null);

  const startSession = useCallback(
    async (mood: MoodOption | null) => {
      setChosenMood(mood);
      setPhase('loading');
      setCursor(0);
      setYesPicks([]);
      setResultIdx(0);

      // Exclude already watched/rated movies, but keep Watchlist ('watch') eligible!
      const exclude = new Set<number>();
      lists.forEach((list, id) => {
        if (list !== 'watch') exclude.add(id);
      });

      const tilted = tiltProfileForMood(profile, mood);
      const loved = moviesIn('loved').reverse();
      const seeds = loved.length ? loved : [...moviesIn('liked'), ...moviesIn('watch')].reverse();

      const genreFilter =
        mood && mood.genres.length >= 2
          ? { kind: 'combo' as const, ids: [mood.genres[0], mood.genres[1]] }
          : mood && mood.genres.length === 1
            ? { kind: 'single' as const, ids: [mood.genres[0]] }
            : { kind: 'single' as const, ids: [] as number[] };

      // Pull fresh personalized candidates
      const fresh = await buildBatch({
        profile: tilted,
        exclude,
        seeds,
        hydrate,
        filter: genreFilter,
        mode: mood ? 'cold' : 'foryou',
        tmdbKey: settings.tmdbKey,
        streaming: settings.streaming,
        size: 16,
      });

      // Blend in eligible Watchlist movies so saved films surface when they fit tonight
      const watchlist = moviesIn('watch');
      const byId = new Map<number, Candidate>();
      for (const c of fresh) byId.set(c.movie.id, c);

      for (const m of watchlist) {
        if (exclude.has(m.id) || byId.has(m.id)) continue;
        const matchesMood = !mood || m.genres.some((g) => mood.genres.includes(g));
        if (!matchesMood && mood) continue;
        const s = scoreMovie(tilted, m);
        byId.set(m.id, {
          movie: m,
          score: Math.min(99, s.score + 7),
          why: mood ? `On your Watchlist · fits ${mood.label.toLowerCase()}` : 'High-match pick from your Watchlist',
          bucket: 'personal',
        });
      }

      // Rank candidates: Taste + Mood + Watchlist + Streaming availability
      const ranked = Array.from(byId.values())
        .map((c) => {
          const avail = resolveAvailability(c.movie, settings.streaming);
          const streamBonus = avail.status === 'home' ? 6 : avail.status === 'vpn' ? 3 : 0;
          const watchBonus = lists.get(c.movie.id) === 'watch' ? 4 : 0;
          return { c, rank: c.score + streamBonus + watchBonus };
        })
        .sort((a, b) => b.rank - a.rank)
        .slice(0, STACK_SIZE)
        .map((x) => x.c);

      setStack(ranked);
      setPhase(ranked.length ? 'swipe' : 'result');
    },
    [hydrate, lists, moviesIn, profile, settings.streaming, settings.tmdbKey],
  );

  const handleSwipe = useCallback(
    (dir: SwipeDirection) => {
      const cur = stack[cursor];
      if (!cur) return;
      const nextYes = dir === 'right' ? [...yesPicks, cur] : yesPicks;
      const nextCursor = cursor + 1;
      setYesPicks(nextYes);

      if (nextYes.length >= TARGET_YES || nextCursor >= stack.length) {
        setResultIdx(0);
        setPhase('result');
      } else {
        setCursor(nextCursor);
      }
    },
    [cursor, stack, yesPicks],
  );

  const winners = useMemo(() => {
    const pool = yesPicks.length ? yesPicks : stack.slice(0, 3);
    return [...pool].sort((a, b) => {
      const avA = resolveAvailability(a.movie, settings.streaming);
      const avB = resolveAvailability(b.movie, settings.streaming);
      const bA = avA.status === 'home' ? 5 : avA.status === 'vpn' ? 2 : 0;
      const bB = avB.status === 'home' ? 5 : avB.status === 'vpn' ? 2 : 0;
      return b.score + bB - (a.score + bA);
    });
  }, [yesPicks, stack, settings.streaming]);

  const currentItem: DeckItem | null = useMemo(() => {
    const c = stack[cursor];
    if (!c) return null;
    return { candidate: c, avail: resolveAvailability(c.movie, settings.streaming) };
  }, [stack, cursor, settings.streaming]);

  const nextItem: DeckItem | null = useMemo(() => {
    const c = stack[cursor + 1];
    if (!c) return null;
    return { candidate: c, avail: resolveAvailability(c.movie, settings.streaming) };
  }, [stack, cursor, settings.streaming]);

  const activeWinner = winners[resultIdx] ?? winners[0] ?? null;
  const activeWinnerAvail = useMemo(
    () => (activeWinner ? resolveAvailability(activeWinner.movie, settings.streaming) : null),
    [activeWinner, settings.streaming],
  );

  /* -------------------------- Phase 1: Mood -------------------------- */
  if (phase === 'mood') {
    return (
      <div className="no-scrollbar flex h-full flex-col overflow-y-auto px-5 pb-6 pt-3">
        <div className="mb-4">
          <div className="flex items-center gap-1.5 text-[12px] font-medium text-mute">
            <IconUnicorn width={14} height={14} />
            <span>Personalized for tonight</span>
          </div>
          <h2 className="mt-1 text-[22px] font-semibold tracking-[-0.025em] text-paper">
            What mood are you in tonight?
          </h2>
          <p className="mt-1 text-[13px] text-mute">
            Pick a vibe or skip straight to swiping — we already factor in your taste, watchlist, and subscriptions.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          {MOODS.map((m) => (
            <button
              key={m.id}
              type="button"
              id={`tonight-mood-${m.id}`}
              onClick={() => startSession(m)}
              className="flex flex-col items-start rounded-[18px] bg-surface p-4 text-left transition-transform hover:bg-surface/80 active:scale-[0.98]"
            >
              <span className="text-[15px] font-semibold tracking-[-0.015em] text-paper">{m.label}</span>
              <span className="mt-1 text-[12px] text-mute">{m.subtitle}</span>
            </button>
          ))}
        </div>

        <button
          type="button"
          id="tonight-skip-mood"
          onClick={() => startSession(null)}
          className="btn btn-solid mt-4 h-12 w-full text-[14px]"
        >
          Skip — use my taste
        </button>
      </div>
    );
  }

  /* -------------------------- Phase 1.5: Loading -------------------------- */
  if (phase === 'loading') {
    return (
      <div className="flex h-full flex-col items-center justify-center px-8 text-center">
        <IconUnicorn width={28} height={28} className="text-paper" />
        <p className="mt-3 text-[16px] font-semibold tracking-[-0.015em] text-paper">Curating tonight’s shortlist…</p>
        <p className="mt-1 text-[13px] text-mute">
          {chosenMood ? `Matching ${chosenMood.label.toLowerCase()} with your Taste DNA` : 'Ranking by your Taste DNA'}
        </p>
      </div>
    );
  }

  /* -------------------------- Phase 2: Swipe -------------------------- */
  if (phase === 'swipe' && currentItem) {
    return (
      <div className="flex h-full flex-col pb-3">
        <div className="flex shrink-0 items-center justify-between px-5 py-2">
          <div className="flex items-center gap-2 text-[12px] font-medium text-mute">
            <span className="tabular-nums text-paper">
              {cursor + 1} / {stack.length}
            </span>
            <span>·</span>
            <span>{chosenMood ? chosenMood.label : 'Your taste'}</span>
            <span>·</span>
            <span className="tabular-nums">
              {yesPicks.length}/{TARGET_YES} picks
            </span>
          </div>
          {yesPicks.length > 0 && (
            <button
              type="button"
              id="tonight-pick-now"
              onClick={() => setPhase('result')}
              className="rounded-full bg-paper px-3 py-1 text-[12px] font-semibold text-surface transition-transform active:scale-95"
            >
              Pick now
            </button>
          )}
        </div>

        <SwipeDeck
          ref={deckRef}
          current={currentItem}
          next={nextItem}
          labels={{ left: 'NOPE', right: 'TONIGHT' }}
          allowUp={false}
          onSwipe={handleSwipe}
          onDetails={(c) => setDetails(c.movie)}
        />

        {/* Crisp Left / Right thumb controls */}
        <div className="flex shrink-0 items-center justify-center gap-5 px-5 pt-2">
          <button
            type="button"
            id="tonight-swipe-no"
            aria-label="Not tonight"
            onClick={() => deckRef.current?.fly('left')}
            className="flex h-13 w-13 items-center justify-center rounded-full bg-surface text-paper transition-transform active:scale-90"
          >
            <IconClose width={22} height={22} />
          </button>
          <button
            type="button"
            id="tonight-swipe-yes"
            aria-label="Watch tonight"
            onClick={() => deckRef.current?.fly('right')}
            className="flex h-13 w-13 items-center justify-center rounded-full bg-paper text-surface transition-transform active:scale-90"
          >
            <IconHeart filled width={22} height={22} />
          </button>
        </div>

        <DetailsSheet
          movie={details}
          onClose={() => setDetails(null)}
          onExploreTheme={onExploreTheme}
        />
      </div>
    );
  }

  /* -------------------------- Phase 3: Voilà Result -------------------------- */
  return (
    <div className="no-scrollbar flex h-full flex-col overflow-y-auto px-5 pb-6 pt-3">
      {activeWinner ? (
        <div className="rise flex flex-1 flex-col items-center text-center">
          <span className="rounded-full bg-paper px-3.5 py-1 text-[12px] font-semibold text-surface">
            {yesPicks.length
              ? resultIdx === 0
                ? 'Tonight’s pick'
                : `Runner-up #${resultIdx + 1}`
              : 'Best match for tonight'}
          </span>

          <div className="mt-4 w-48 shrink-0">
            <Poster movie={activeWinner.movie} size="w342" eager className="w-full rounded-[14px]" />
          </div>

          <h2 className="mt-4 text-[22px] font-semibold leading-tight tracking-[-0.025em] text-paper">
            {activeWinner.movie.title}
          </h2>
          <p className="mt-1 text-[13px] tabular-nums text-mute">
            {[
              activeWinner.movie.year ? String(activeWinner.movie.year) : '',
              fmtRuntime(activeWinner.movie.runtime),
              `${activeWinner.score}% match`,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>

          {activeWinnerAvail?.pill && (
            <div className="mt-2.5 inline-flex items-center gap-1.5 rounded-full bg-surface px-3 py-1.5 text-[12px] font-medium text-paper">
              {activeWinnerAvail.logoUrl && (
                <img
                  src={activeWinnerAvail.logoUrl}
                  alt=""
                  className="h-4 w-4 shrink-0 rounded-[4px] object-cover"
                />
              )}
              <span>{activeWinnerAvail.pill.replace(/^[●⇄]\s*/, '')}</span>
            </div>
          )}

          <p className="mt-3 max-w-[30ch] text-[13px] leading-relaxed text-mute">
            {activeWinner.aiReason ?? activeWinner.why}
          </p>

          <div className="mt-5 flex w-full flex-col gap-2">
            <button
              type="button"
              id="tonight-open-details"
              onClick={() => setDetails(activeWinner.movie)}
              className="btn btn-solid h-12 w-full text-[14px]"
            >
              Details, streaming &amp; reviews
            </button>
            <div className="grid grid-cols-2 gap-2">
              {winners.length > 1 && (
                <button
                  type="button"
                  id="tonight-next-pick"
                  onClick={() => setResultIdx((i) => (i + 1) % winners.length)}
                  className="btn h-11 text-[13px]"
                >
                  Next pick ({((resultIdx + 1) % winners.length) + 1}/{winners.length})
                </button>
              )}
              <button
                type="button"
                id="tonight-restart"
                onClick={() => setPhase('mood')}
                className={`btn h-11 text-[13px] ${winners.length <= 1 ? 'col-span-2' : ''}`}
              >
                Start over
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center text-center">
          <p className="text-[15px] font-medium text-paper">No movies left to pick from.</p>
          <button type="button" onClick={() => setPhase('mood')} className="btn btn-solid mt-4 h-11 px-6">
            Try another mood
          </button>
        </div>
      )}

      <DetailsSheet
        movie={details}
        onClose={() => setDetails(null)}
        onExploreTheme={onExploreTheme}
      />
    </div>
  );
}
