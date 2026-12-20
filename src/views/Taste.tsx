import { useMemo, useState } from 'react';
import type { ExplicitAction, ListName, Movie, TasteProfile } from '../types';
import { useApp } from '../state/AppContext';
import { predictFavoriteCombos, scoreMovie, topTags } from '../engine/algo';
import { hasActiveProviderFilter, hasSelectedServices, resolveAvailability } from '../engine/availability';
import { genreName } from '../data/genres';
import { EXACT_PROVIDERS, countryName } from '../data/providers';
import { Poster } from '../components/Poster';
import { DetailsSheet } from '../components/DetailsSheet';
import { fmtRuntime } from '../components/format';
import { IconClose, IconGlobe, IconHeart, IconKey, IconRoom, IconThumb, IconUnicorn } from '../components/Icons';

type SectionTab = 'watch' | 'taste' | 'rated';
const PROVIDER_BY_ID = new Map(EXACT_PROVIDERS.map((p) => [p.id, p]));

export function Taste({
  onStream,
  onKeys,
  onOpenRoom,
}: {
  streamLabel: string;
  onStream: () => void;
  onKeys: () => void;
  onOpenRoom: () => void;
}) {
  const { lists, moviesIn, profile, settings } = useApp();
  const [section, setSection] = useState<SectionTab>('watch');
  const [ratedSub, setRatedSub] = useState<'loved' | 'watched' | 'hated'>('loved');
  const [details, setDetails] = useState<Movie | null>(null);

  const watchCount = useMemo(() => {
    let n = 0;
    lists.forEach((l) => {
      if (l === 'watch') n++;
    });
    return n;
  }, [lists]);

  const lovedMovies = useMemo(() => [...moviesIn('loved'), ...moviesIn('liked')], [moviesIn]);
  const watchedMovies = useMemo(() => [...moviesIn('watched'), ...moviesIn('meh')], [moviesIn]);
  const hatedMovies = useMemo(() => moviesIn('hated'), [moviesIn]);

  return (
    <div className="flex h-full flex-col bg-ink text-paper">
      {/* Minimal header */}
      <header className="flex h-[52px] shrink-0 items-center justify-between px-5">
        <h1 className="text-[19px] font-semibold tracking-[-0.02em] text-paper">
          {settings.displayName || 'Me'}
        </h1>
        <button
          type="button"
          id="keys-button"
          onClick={onKeys}
          aria-label="Keys and backup"
          className="-mr-2 flex h-10 w-10 items-center justify-center rounded-full text-paper transition-colors hover:bg-surface active:scale-95"
        >
          <IconKey width={19} height={19} />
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
            onStream={onStream}
            onOpenRoom={onOpenRoom}
          />
        )}

        {section === 'rated' && (
          <div className="space-y-3">
            <div className="flex gap-2">
              <button
                type="button"
                id="rated-loved"
                onClick={() => setRatedSub('loved')}
                className={`h-9 rounded-full px-3.5 text-[12px] font-medium transition-colors ${
                  ratedSub === 'loved' ? 'bg-paper text-surface' : 'bg-surface text-mute hover:text-paper'
                }`}
              >
                Loved ({lovedMovies.length})
              </button>
              <button
                type="button"
                id="rated-watched"
                onClick={() => setRatedSub('watched')}
                className={`h-9 rounded-full px-3.5 text-[12px] font-medium transition-colors ${
                  ratedSub === 'watched' ? 'bg-paper text-surface' : 'bg-surface text-mute hover:text-paper'
                }`}
              >
                Watched ({watchedMovies.length})
              </button>
              <button
                type="button"
                id="rated-hated"
                onClick={() => setRatedSub('hated')}
                className={`h-9 rounded-full px-3.5 text-[12px] font-medium transition-colors ${
                  ratedSub === 'hated' ? 'bg-paper text-surface' : 'bg-surface text-mute hover:text-paper'
                }`}
              >
                Hated ({hatedMovies.length})
              </button>
            </div>
            <ListPane
              list={ratedSub}
              movies={ratedSub === 'loved' ? lovedMovies : ratedSub === 'watched' ? watchedMovies : hatedMovies}
              profile={profile}
              onOpen={setDetails}
            />
          </div>
        )}
      </div>

      <DetailsSheet movie={details} onClose={() => setDetails(null)} />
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
          {list === 'watch' ? 'Nothing saved yet' : list === 'hated' ? 'No hated movies' : 'No loved movies yet'}
        </p>
        <p className="mt-1 text-[13px] text-mute">
          {list === 'watch'
            ? 'Tap the bookmark on any movie in Home to save it here.'
            : list === 'hated'
              ? 'Swipe left on movies you dislike.'
              : 'Swipe right or double-tap any movie you love.'}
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
  onStream,
  onOpenRoom,
}: {
  profile: TasteProfile;
  onStream: () => void;
  onOpenRoom: () => void;
}) {
  const { settings, moviesIn } = useApp();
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
  const topCombo = useMemo(() => predictFavoriteCombos(profile, positiveMovies, 1)[0], [profile, positiveMovies]);
  const topGenres = useMemo(() => topTags(profile.genres, 5).map(([k]) => genreName(Number(k))), [profile.genres]);
  const topVibes = useMemo(() => topTags(profile.keywords, 6).map(([k]) => k), [profile.keywords]);
  const topDirectors = useMemo(() => topTags(profile.directors, 3).map(([k]) => k), [profile.directors]);

  return (
    <div className="rise space-y-3">
      {/* Subscriptions & Region — single clean card */}
      <button
        type="button"
        id="me-edit-subs"
        onClick={onStream}
        className="flex w-full items-center justify-between gap-3 rounded-[18px] bg-surface p-4 text-left transition-transform active:scale-[0.99]"
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-[12px] font-medium text-mute">
            <IconGlobe width={14} height={14} />
            <span>
              {countryName(s.country)}
              {s.vpnEnabled ? ' · VPN on' : ''}
            </span>
          </div>
          <p className="mt-1 truncate text-[15px] font-medium text-paper">
            {subLabels.length && s.mode !== 'any' ? subLabels.join(', ') : 'All streaming services'}
          </p>
        </div>
        <span className="shrink-0 rounded-full bg-ink px-3 py-1.5 text-[12px] font-medium text-paper">Edit</span>
      </button>

      {/* Unicorn Predicted Combo — single clean card */}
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

      {/* Taste DNA pills — airy, zero clutter */}
      <div className="space-y-3.5 rounded-[18px] bg-surface p-4">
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

      {/* Group Room — clean single action button */}
      <button
        type="button"
        id="me-open-room"
        onClick={onOpenRoom}
        className="btn btn-solid h-12 w-full text-[14px]"
      >
        <IconRoom width={17} height={17} /> Watch with Friends
      </button>
    </div>
  );
}
