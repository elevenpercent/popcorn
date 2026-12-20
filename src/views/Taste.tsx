import { useMemo, useState } from 'react';
import type { ExplicitAction, ListName, Movie, TasteProfile, ThemeFilter } from '../types';
import { useApp } from '../state/AppContext';
import { predictFavoriteCombos, scoreMovie, topTags } from '../engine/algo';
import { hasActiveProviderFilter, hasSelectedServices, resolveAvailability } from '../engine/availability';
import { genreName } from '../data/genres';
import { EXACT_PROVIDERS, countryName } from '../data/providers';
import { Poster } from '../components/Poster';
import { DetailsSheet } from '../components/DetailsSheet';
import { fmtRuntime } from '../components/format';
import { IconClose, IconGlobe, IconHeart, IconRoom, IconSettings, IconThumb, IconUnicorn } from '../components/Icons';

type SectionTab = 'watch' | 'taste' | 'rated';
const PROVIDER_BY_ID = new Map(EXACT_PROVIDERS.map((p) => [p.id, p]));

/** Compute a concise psychological cinema archetype from the user's live TasteProfile. */
function computeArchetype(profile: TasteProfile): { name: string; subtitle: string } | null {
  if (profile.explicitCount < 2) return null;
  const topG = topTags(profile.genres, 2).map(([k]) => Number(k));
  const topDec = topTags(profile.decades, 1)[0]?.[0];
  const primary = topG[0];
  const secondary = topG[1];

  const has = (id: number) => primary === id || secondary === id;
  let name = 'Curious Cinephile';
  if (has(80) && has(53)) name = 'Nocturnal Neo-Noir';
  else if (has(878) && has(53)) name = 'High-Tension Cerebral';
  else if (has(27) && (has(9648) || has(53))) name = 'Atmospheric Dread';
  else if (has(35) && has(18)) name = 'Bittersweet Humanist';
  else if (has(80) && has(18)) name = 'Prestige Crime Drama';
  else if (has(28) && has(878)) name = 'Kinetic Sci-Fi';
  else if (has(35) && has(10749)) name = 'Sharp Modern Rom-Com';
  else if (primary === 27) name = 'Midnight Horror Purist';
  else if (primary === 878) name = 'Speculative Futurist';
  else if (primary === 53) name = 'Slow-Burn Tension Seeker';
  else if (primary === 35) name = 'Wit & Chaos Seeker';
  else if (primary === 18) name = 'Character-Driven Auteur';
  else if (primary === 80) name = 'Underworld Realist';
  else if (primary === 28) name = 'Pure Adrenaline';

  const sessTop = topTags(profile.session?.genres, 1)[0];
  const sessFresh = profile.session ? Date.now() - profile.session.updatedAt < 45 * 60 * 1000 : false;
  const moodBit = sessFresh && sessTop ? `Tonight’s pull: ${genreName(Number(sessTop[0]))}` : null;
  const eraBit = topDec && topDec !== 'unknown' ? `Drawn to ${topDec} cinema` : null;
  const subtitle = [moodBit, eraBit].filter(Boolean).join(' · ') || 'Calibrating from your live behavior';
  return { name, subtitle };
}

export function Taste({
  onSettings,
  onOpenTonight,
  onOpenRoom,
  onExploreTheme,
}: {
  streamLabel: string;
  onSettings: () => void;
  onOpenTonight: () => void;
  onOpenRoom: () => void;
  onExploreTheme?: (theme: ThemeFilter) => void;
}) {
  const { lists, moviesIn, profile, settings } = useApp();
  const [section, setSection] = useState<SectionTab>('watch');
  const [ratedSub, setRatedSub] = useState<'loved' | 'liked' | 'watched' | 'hated'>('loved');
  const [details, setDetails] = useState<Movie | null>(null);

  const watchCount = useMemo(() => {
    let n = 0;
    lists.forEach((l) => {
      if (l === 'watch') n++;
    });
    return n;
  }, [lists]);

  // Separate Loved and Liked cleanly
  const lovedMovies = useMemo(() => moviesIn('loved'), [moviesIn]);
  const likedMovies = useMemo(() => moviesIn('liked'), [moviesIn]);
  // If you loved/liked/rated a movie, you watched it
  const watchedMovies = useMemo(() => {
    const seen = new Map<number, Movie>();
    for (const m of [...moviesIn('watched'), ...moviesIn('loved'), ...moviesIn('liked'), ...moviesIn('meh'), ...moviesIn('hated')]) {
      seen.set(m.id, m);
    }
    return Array.from(seen.values());
  }, [moviesIn]);
  const hatedMovies = useMemo(() => moviesIn('hated'), [moviesIn]);

  return (
    <div className="flex h-full flex-col bg-ink text-paper">
      {/* Minimal header with Settings gear icon */}
      <header
        className="flex shrink-0 items-center justify-between px-5 pb-2.5"
        style={{ paddingTop: 'max(10px, env(safe-area-inset-top, 0px))' }}
      >
        <h1 className="text-[19px] font-semibold tracking-[-0.02em] text-paper">
          {settings.displayName || 'Me'}
        </h1>
        <button
          type="button"
          id="settings-button"
          onClick={onSettings}
          aria-label="Settings"
          className="-mr-2 flex h-10 w-10 items-center justify-center rounded-full text-paper transition-colors hover:bg-surface active:scale-95"
        >
          <IconSettings width={20} height={20} />
        </button>
      </header>

      {/* Clean 3-tab segmented control */}
      <div className="shrink-0 px-5 pb-3">
        <div className="grid grid-cols-3 rounded-full bg-surface p-1" role="tablist" aria-label="Me sections">
          {(
            [
              { id: 'watch', label: watchCount ? `Watchlist · ${watchCount}` : 'Watchlist' },
              { id: 'taste', label: 'Taste' },
              { id: 'rated', label: 'Rated' },
            ] as const
          ).map((t) => {
            const active = section === t.id;
            return (
              <button
                key={t.id}
                type="button"
                id={`sub-${t.id}`}
                role="tab"
                aria-selected={active}
                onClick={() => setSection(t.id)}
                className={`h-9 rounded-full text-[13px] font-medium tracking-[-0.01em] transition-colors ${
                  active ? 'bg-paper text-surface' : 'text-mute hover:text-paper'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Content */}
      <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-6">
        {section === 'watch' && (
          <ListPane list="watch" movies={moviesIn('watch')} profile={profile} onOpen={setDetails} />
        )}

        {section === 'taste' && (
          <TasteMinimal
            profile={profile}
            onSettings={onSettings}
            onOpenTonight={onOpenTonight}
            onOpenRoom={onOpenRoom}
          />
        )}

        {section === 'rated' && (
          <div className="space-y-3">
            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  { id: 'loved', label: `Loved (${lovedMovies.length})` },
                  { id: 'liked', label: `Liked (${likedMovies.length})` },
                  { id: 'watched', label: `Watched (${watchedMovies.length})` },
                  { id: 'hated', label: `Hated (${hatedMovies.length})` },
                ] as const
              ).map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  id={`rated-${pill.id}`}
                  onClick={() => setRatedSub(pill.id)}
                  className={`h-9 truncate rounded-full px-1.5 text-[11.5px] font-medium transition-colors ${
                    ratedSub === pill.id ? 'bg-paper text-surface' : 'bg-surface text-mute hover:text-paper'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>
            <ListPane
              list={ratedSub}
              movies={
                ratedSub === 'loved'
                  ? lovedMovies
                  : ratedSub === 'liked'
                    ? likedMovies
                    : ratedSub === 'watched'
                      ? watchedMovies
                      : hatedMovies
              }
              profile={profile}
              onOpen={setDetails}
            />
          </div>
        )}
      </div>

      <DetailsSheet
        movie={details}
        onClose={() => setDetails(null)}
        onExploreTheme={onExploreTheme}
      />
    </div>
  );
}

function ListPane({
  list,
  movies,
  profile,
  onOpen,
}: {
  list: ListName;
  movies: Movie[];
  profile: TasteProfile;
  onOpen: (m: Movie) => void;
}) {
  const { act, removeFromLists, settings } = useApp();
  const [open, setOpen] = useState<number | null>(null);
  const [onlyMine, setOnlyMine] = useState(false);

  const showFilterBar =
    list === 'watch' &&
    movies.length > 0 &&
    (hasActiveProviderFilter(settings.streaming) ||
      hasSelectedServices(settings.streaming) ||
      movies.some((m) => !!m.watchProviders));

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

  if (!allRows.length) {
    return (
      <div className="flex flex-col items-center justify-center rounded-[18px] bg-surface px-8 py-14 text-center">
        <p className="text-[15px] font-medium text-paper">
          {list === 'watch'
            ? 'Nothing saved yet'
            : list === 'hated'
              ? 'No hated movies'
              : list === 'watched'
                ? 'No watched movies yet'
                : list === 'liked'
                  ? 'No liked movies yet'
                  : 'No loved movies yet'}
        </p>
        <p className="mt-1 text-[13px] text-mute">
          {list === 'watch'
            ? 'Tap the bookmark on any movie in Home to save it here.'
            : list === 'hated'
              ? 'Swipe left and hold on movies you dislike.'
              : list === 'liked'
                ? 'Swipe right and slide down to Like a movie.'
                : 'Swipe right or tap the eye on movies you’ve seen.'}
        </p>
      </div>
    );
  }

  const rate = (m: Movie, a: ExplicitAction) => {
    act(m, a, { source: 'lists' });
    setOpen(null);
  };

  return (
    <div className="space-y-3">
      {showFilterBar && (
        <div className="flex items-center gap-2">
          <button
            type="button"
            id="watch-filter-all"
            onClick={() => setOnlyMine(false)}
            className={`h-9 rounded-full px-3.5 text-[12px] font-medium transition-colors ${
              !onlyMine ? 'bg-paper text-surface' : 'bg-surface text-mute hover:text-paper'
            }`}
          >
            All ({allRows.length})
          </button>
          <button
            type="button"
            id="watch-filter-mine"
            onClick={() => setOnlyMine(true)}
            className={`h-9 rounded-full px-3.5 text-[12px] font-medium transition-colors ${
              onlyMine ? 'bg-paper text-surface' : 'bg-surface text-mute hover:text-paper'
            }`}
          >
            {hasSelectedServices(settings.streaming) ? 'On My Subs' : 'Streaming'} ({streamableCount})
          </button>
        </div>
      )}

      {!rows.length ? (
        <p className="rounded-[16px] bg-surface px-6 py-10 text-center text-[13px] text-mute">
          None of your saved films match your current subscriptions.
        </p>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-[18px] bg-surface">
          {rows.map(({ m, score, avail }) => {
            const onMine = avail.status === 'home' || avail.status === 'vpn';
            const meta = [m.year ? String(m.year) : '', fmtRuntime(m.runtime)].filter(Boolean).join(' · ');
            return (
              <li key={m.id} className="px-3.5">
                <div className="flex items-center gap-3 py-3">
                  <button
                    type="button"
                    onClick={() => onOpen(m)}
                    className="w-11 shrink-0"
                    aria-label={`Open ${m.title}`}
                  >
                    <Poster movie={m} size="w185" className="w-11 rounded-[6px]" />
                  </button>
                  <button
                    type="button"
                    className="min-w-0 flex-1 text-left"
                    onClick={() => setOpen(open === m.id ? null : m.id)}
                  >
                    <p className="truncate text-[15px] font-medium tracking-[-0.01em] text-paper">{m.title}</p>
                    <p className="mt-0.5 text-[12px] tabular-nums text-mute">{meta}</p>
                    {list === 'watch' && avail.pill && onMine && (
                      <p className="mt-1 truncate text-[12px] font-medium text-paper">
                        {avail.pill.replace(/^[●⇄]\s*/, '')}
                      </p>
                    )}
                  </button>
                  <span className="shrink-0 text-[13px] font-medium tabular-nums text-mute">{score}%</span>
                </div>
                {open === m.id && (
                  <div className="rise flex gap-2 pb-3">
                    {list !== 'loved' && (
                      <button type="button" className="btn btn-solid h-9 flex-1" onClick={() => rate(m, 'love')}>
                        <IconHeart filled width={14} height={14} /> Loved
                      </button>
                    )}
                    {list !== 'hated' && (
                      <button type="button" className="btn h-9 flex-1" onClick={() => rate(m, 'hate')}>
                        <IconThumb down width={14} height={14} /> Hate
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn h-9 w-9 shrink-0 px-0"
                      aria-label="Remove"
                      onClick={() => removeFromLists(m.id)}
                    >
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

function TasteMinimal({
  profile,
  onSettings,
  onOpenTonight,
  onOpenRoom,
}: {
  profile: TasteProfile;
  onSettings: () => void;
  onOpenTonight: () => void;
  onOpenRoom: () => void;
}) {
  const { settings, moviesIn, interactionTotal } = useApp();
  const s = settings.streaming;

  const subLabels = useMemo(() => {
    const names = s.services.map((id) => PROVIDER_BY_ID.get(id)?.shortLabel ?? PROVIDER_BY_ID.get(id)?.label ?? id);
    const custom = s.customProviders.map((c) => c.name);
    return [...names, ...custom];
  }, [s.services, s.customProviders]);

  const positiveMovies = useMemo(
    () => [...moviesIn('loved'), ...moviesIn('liked'), ...moviesIn('watch')],
    [moviesIn],
  );
  const archetype = useMemo(() => computeArchetype(profile), [profile]);
  const topCombo = useMemo(() => predictFavoriteCombos(profile, positiveMovies, 1)[0], [profile, positiveMovies]);
  const topGenres = useMemo(() => topTags(profile.genres, 5).map(([k]) => genreName(Number(k))), [profile.genres]);
  const topVibes = useMemo(() => topTags(profile.keywords, 6).map(([k]) => k), [profile.keywords]);
  const topDirectors = useMemo(() => topTags(profile.directors, 3).map(([k]) => k), [profile.directors]);

  return (
    <div className="rise space-y-3">
      {/* What to Watch Tonight — solo mood + swipe concierge */}
      <button
        type="button"
        id="me-open-tonight"
        onClick={onOpenTonight}
        className="flex w-full items-center justify-between gap-3 rounded-[18px] bg-paper p-4 text-left text-surface transition-transform active:scale-[0.99]"
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-[12px] font-medium text-surface/70">
            <IconUnicorn width={14} height={14} />
            <span>Personalized picker</span>
          </div>
          <p className="mt-1 text-[17px] font-semibold tracking-[-0.02em]">What to watch tonight</p>
          <p className="mt-0.5 text-[12px] text-surface/70">Pick a mood, swipe a few picks, get your movie</p>
        </div>
        <span className="shrink-0 rounded-full bg-surface px-3.5 py-1.5 text-[12px] font-semibold text-paper">Start</span>
      </button>

      {/* Psychological Taste Archetype — dynamic identity readout */}
      {archetype && (
        <div className="rounded-[18px] bg-surface p-4 text-paper">
          <div className="flex items-center justify-between text-[12px] text-mute">
            <span>Your taste profile</span>
            <span className="tabular-nums">{interactionTotal} signals</span>
          </div>
          <p className="mt-1 text-[20px] font-semibold tracking-[-0.025em]">{archetype.name}</p>
          <p className="mt-0.5 text-[13px] text-mute">{archetype.subtitle}</p>
        </div>
      )}

      {/* Watch setup summary — taps straight into Settings */}
      <button
        type="button"
        id="me-edit-subs"
        onClick={onSettings}
        className="flex w-full items-center justify-between gap-3 rounded-[18px] bg-surface p-4 text-left transition-transform active:scale-[0.99]"
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-[12px] font-medium text-mute">
            <IconGlobe width={14} height={14} />
            <span>
              {s.mode === 'any' && s.setupComplete
                ? 'Poof mode'
                : `${countryName(s.country)}${s.vpnEnabled ? ' · VPN on' : ''}`}
            </span>
          </div>
          <p className="mt-1 truncate text-[15px] font-medium text-paper">
            {s.mode === 'any' && s.setupComplete
              ? 'Finding your own way to watch'
              : subLabels.length
                ? subLabels.join(', ')
                : 'All streaming services'}
          </p>
        </div>
        <span className="shrink-0 rounded-full bg-ink px-3 py-1.5 text-[12px] font-medium text-paper">Settings</span>
      </button>

      {/* Unicorn Predicted Combo */}
      {topCombo && (
        <div className="rounded-[18px] bg-surface p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[12px] font-medium text-mute">
              <IconUnicorn width={15} height={15} />
              <span>Your favorite mix</span>
            </div>
            <span className="text-[13px] font-semibold tabular-nums text-paper">{topCombo.affinity}%</span>
          </div>
          <p className="mt-1 text-[17px] font-semibold tracking-[-0.02em] text-paper">{topCombo.label}</p>
        </div>
      )}

      {/* Taste DNA pills */}
      <div className="space-y-3 rounded-[18px] bg-surface p-4">
        <div className="flex items-baseline justify-between">
          <h2 className="text-[14px] font-semibold text-paper">Taste DNA</h2>
          <span className="text-[12px] tabular-nums text-mute">{profile.explicitCount} rated</span>
        </div>

        {topGenres.length > 0 || topVibes.length > 0 ? (
          <>
            {topGenres.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {topGenres.map((g) => (
                  <span key={g} className="rounded-full bg-paper px-3 py-1 text-[12px] font-medium text-surface">
                    {g}
                  </span>
                ))}
              </div>
            )}
            {topVibes.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {topVibes.map((v) => (
                  <span key={v} className="rounded-full bg-ink px-3 py-1 text-[12px] capitalize text-paper">
                    {v}
                  </span>
                ))}
              </div>
            )}
            {topDirectors.length > 0 && (
              <p className="text-[13px] text-mute">Directors: {topDirectors.join(' · ')}</p>
            )}
          </>
        ) : (
          <p className="text-[13px] text-mute">Swipe a few movies in Home and your Taste DNA will appear here.</p>
        )}
      </div>

      {/* Group Room — Pass the Phone */}
      <button
        type="button"
        id="me-open-room"
        onClick={onOpenRoom}
        className="btn h-12 w-full text-[14px]"
      >
        <IconRoom width={17} height={17} /> Watch with Friends
      </button>
    </div>
  );
}
