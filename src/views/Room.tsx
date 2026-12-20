import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Candidate, TasteProfile } from '../types';
import { useApp } from '../state/AppContext';
import { emptyProfile, liteProfile, mergeProfiles, topTags } from '../engine/algo';
import { hasActiveProviderFilter, resolveAvailability } from '../engine/availability';
import { genreName } from '../data/genres';
import { posterUrl } from '../api/tmdb';
import { Poster } from '../components/Poster';
import { DetailsSheet } from '../components/DetailsSheet';
import { metaLine } from '../components/format';
import { IconCheck, IconClose, IconInfo } from '../components/Icons';
import { buildGroupStack, type StackPlayer } from '../room/groupStack';
import { makePlayerId, makeRoomCode, SupabaseRoom, type Player, type Votes } from '../room/roomSync';

type Mode = 'local' | 'live';
type Phase = 'setup' | 'lobby' | 'handoff' | 'swiping' | 'done';

const ROOM_GENRES = [27, 35, 878, 53, 18, 80, 28, 9648, 10749, 16];
const FLIGHT = 5;

interface GuestDraft {
  id: string;
  name: string;
  moods: number[];
  vetoes: number[];
  importedProfile: TasteProfile | null;
  importedSeen: number[];
  inputMode: 'mood' | 'veto';
}

interface ActivePlayer {
  id: string;
  name: string;
  taste: TasteProfile;
  seen: number[];
}

const makeGuest = (n: number): GuestDraft => ({
  id: makePlayerId(),
  name: `Player ${n}`,
  moods: [],
  vetoes: [],
  importedProfile: null,
  importedSeen: [],
  inputMode: 'mood',
});

function guestTaste(g: GuestDraft): TasteProfile {
  const base = g.importedProfile
    ? {
        ...emptyProfile(),
        ...g.importedProfile,
        genres: { ...g.importedProfile.genres },
        keywords: { ...g.importedProfile.keywords },
        kwIds: { ...g.importedProfile.kwIds },
        directors: { ...g.importedProfile.directors },
        cast: { ...g.importedProfile.cast },
        decades: { ...g.importedProfile.decades },
        ratings: { ...g.importedProfile.ratings },
      }
    : emptyProfile();
  for (const id of g.moods) base.genres[String(id)] = Math.max(base.genres[String(id)] ?? 0, 3.0);
  for (const id of g.vetoes) base.genres[String(id)] = -6.0;
  return base;
}

const formatCode = (code: string) => code.split('').join(' ');

interface RoomProps {
  onKeys: () => void;
  onStream: () => void;
  streamLabel: string;
}

export function Room({ onKeys, onStream, streamLabel }: RoomProps) {
  const { settings, updateSettings, profile, lists, act, hydrate, moviesIn } = useApp();
  const supabaseReady = !!(settings.supabaseUrl && settings.supabaseAnonKey);

  const [mode, setMode] = useState<Mode>(() => (supabaseReady ? 'live' : 'local'));
  const [phase, setPhase] = useState<Phase>('setup');
  const [respectStreaming, setRespectStreaming] = useState(true);
  const [code, setCode] = useState(makeRoomCode);
  const [joinInput, setJoinInput] = useState('');
  const [guests, setGuests] = useState<GuestDraft[]>(() => [makeGuest(2)]);
  const [building, setBuilding] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [copied, setCopied] = useState(false);

  // Active session state
  const [sessionPlayers, setSessionPlayers] = useState<ActivePlayer[]>([]);
  const [liveStatus, setLiveStatus] = useState<'connecting' | 'live' | 'error'>('connecting');
  const [stack, setStack] = useState<Candidate[]>([]);
  const [votes, setVotes] = useState<Record<string, Votes>>({});
  const [round, setRound] = useState(1);

  // Pass-the-phone flight cursor
  const [flightStart, setFlightStart] = useState(0);
  const [flightEnd, setFlightEnd] = useState(FLIGHT);
  const [turnIdx, setTurnIdx] = useState(0);
  const [cursor, setCursor] = useState(0);

  // Match overlay + UI helpers
  const [matched, setMatched] = useState<Candidate | null>(null);
  const [dismissedMatches, setDismissedMatches] = useState<Set<number>>(new Set());
  const [savedMatches, setSavedMatches] = useState<Set<number>>(new Set());
  const [details, setDetails] = useState<Candidate | null>(null);

  const roomRef = useRef<SupabaseRoom | null>(null);
  const myIdRef = useRef(makePlayerId());
  const importRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const liveRefs = useRef({ stack, sessionPlayers, dismissedMatches, phase, mode });
  liveRefs.current = { stack, sessionPlayers, dismissedMatches, phase, mode };

  // Seen IDs: loved/liked/hated only (do NOT exclude To Watch!)
  const seenIds = useMemo(() => {
    const out: number[] = [];
    lists.forEach((l, id) => {
      if (l === 'loved' || l === 'liked' || l === 'hated') out.push(id);
    });
    return out;
  }, [lists]);

  const myPlayerName = settings.displayName.trim() || 'Player 1';

  const localPlayers = useMemo<ActivePlayer[]>(() => {
    const me: ActivePlayer = {
      id: myIdRef.current,
      name: myPlayerName,
      taste: liteProfile(profile),
      seen: seenIds,
    };
    const rest: ActivePlayer[] = guests.map((g, i) => ({
      id: g.id,
      name: g.name.trim() || `Player ${i + 2}`,
      taste: liteProfile(guestTaste(g)),
      seen: g.importedSeen,
    }));
    return [me, ...rest];
  }, [myPlayerName, profile, seenIds, guests]);

  const mergedPreview = useMemo(
    () => mergeProfiles((phase === 'setup' && mode === 'local' ? localPlayers : sessionPlayers).map((p) => p.taste)),
    [phase, mode, localPlayers, sessionPlayers],
  );

  const previewSeenCount = useMemo(() => {
    const pool = phase === 'setup' && mode === 'local' ? localPlayers : sessionPlayers;
    return new Set(pool.flatMap((p) => p.seen)).size;
  }, [phase, mode, localPlayers, sessionPlayers]);

  // Preload next 3 posters during active swiping
  useEffect(() => {
    if (phase !== 'swiping') return;
    for (let i = 1; i <= 3; i++) {
      const c = stack[cursor + i];
      const url = c && posterUrl(c.movie.posterPath, 'w780');
      if (url) {
        const img = new Image();
        img.decoding = 'async';
        img.src = url;
      }
    }
  }, [phase, stack, cursor]);

  // Cleanup live Supabase channel on unmount
  useEffect(() => {
    return () => {
      roomRef.current?.leave();
      roomRef.current = null;
    };
  }, []);

  const checkMatch = useCallback((nextVotes: Record<string, Votes>, players: ActivePlayer[], cards: Candidate[], dismissed: Set<number>) => {
    if (players.length < 2) return null;
    for (const c of cards) {
      if (dismissed.has(c.movie.id)) continue;
      if (players.every((p) => nextVotes[p.id]?.[c.movie.id] === true)) return c;
    }
    return null;
  }, []);

  const resetToSetup = useCallback(async () => {
    if (roomRef.current) {
      await roomRef.current.leave();
      roomRef.current = null;
    }
    setPhase('setup');
    setStack([]);
    setVotes({});
    setSessionPlayers([]);
    setMatched(null);
    setDismissedMatches(new Set());
    setSavedMatches(new Set());
    setFlightStart(0);
    setFlightEnd(FLIGHT);
    setTurnIdx(0);
    setCursor(0);
    setRound(1);
    setErrorMsg('');
  }, []);

  /* ------------------------- Local Pass-the-Phone ------------------------- */

  const startLocalStack = useCallback(
    async (nextRound = 1, extraExclude: number[] = []) => {
      setBuilding(true);
      setErrorMsg('');
      try {
        const playersWithExtra: StackPlayer[] = localPlayers.map((p, i) => ({
          name: p.name,
          taste: p.taste,
          seen: i === 0 ? [...p.seen, ...extraExclude] : p.seen,
        }));
        const nextStack = await buildGroupStack({
          players: playersWithExtra,
          settings,
          hydrate,
          hostLoved: moviesIn('loved'),
          hostHated: moviesIn('hated'),
          respectStreaming,
          size: 25,
        });
        if (!nextStack.length) {
          setErrorMsg('No films left after everyone’s seen/hate vetoes.');
          setBuilding(false);
          return;
        }
        setSessionPlayers(localPlayers);
        setStack(nextStack);
        setVotes({});
        setMatched(null);
        setDismissedMatches(new Set());
        setRound(nextRound);
        setFlightStart(0);
        setFlightEnd(Math.min(FLIGHT, nextStack.length));
        setTurnIdx(0);
        setCursor(0);
        setPhase('handoff');
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Could not build stack.');
      } finally {
        setBuilding(false);
      }
    },
    [localPlayers, settings, hydrate, moviesIn, respectStreaming],
  );

  /* ------------------------- Live Supabase Rooms ------------------------- */

  const joinLiveRoom = useCallback(
    async (targetCode: string) => {
      const clean = targetCode.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
      if (clean.length !== 4) {
        setErrorMsg('Enter a 4-letter room code.');
        return;
      }
      setErrorMsg('');
      setCode(clean);
      setMatched(null);
      setDismissedMatches(new Set());
      setVotes({});
      setStack([]);
      setCursor(0);
      setRound(1);

      const me: Player = {
        id: myIdRef.current,
        name: myPlayerName,
        taste: liteProfile(profile),
        seen: seenIds,
        joinedAt: Date.now(),
      };
      setSessionPlayers([me]);
      setPhase('lobby');

      const room = new SupabaseRoom(settings.supabaseUrl, settings.supabaseAnonKey, clean, me, {
        onStatus: setLiveStatus,
        onPlayers: (players) => {
          setSessionPlayers(players);
        },
        onStack: (incoming, incomingRound) => {
          setStack(incoming);
          setRound(incomingRound);
          setCursor(0);
          setMatched(null);
          setDismissedMatches(new Set());
          if (incoming.length) setPhase('swiping');
        },
        onVotes: (playerId, playerVotes) => {
          setVotes((prev) => {
            const next = { ...prev, [playerId]: { ...(prev[playerId] ?? {}), ...playerVotes } };
            const hit = checkMatch(next, liveRefs.current.sessionPlayers, liveRefs.current.stack, liveRefs.current.dismissedMatches);
            if (hit) setMatched(hit);
            return next;
          });
        },
      });
      roomRef.current = room;
      try {
        await room.join();
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to connect to room.');
      }
    },
    [myPlayerName, profile, seenIds, settings.supabaseUrl, settings.supabaseAnonKey, checkMatch],
  );

  const dealLiveStack = useCallback(
    async (nextRound = 1, extraExclude: number[] = []) => {
      if (sessionPlayers.length < 2) return;
      setBuilding(true);
      setErrorMsg('');
      try {
        const playersWithExtra: StackPlayer[] = sessionPlayers.map((p, i) => ({
          name: p.name,
          taste: p.taste,
          seen: i === 0 ? [...p.seen, ...extraExclude] : p.seen,
        }));
        const nextStack = await buildGroupStack({
          players: playersWithExtra,
          settings,
          hydrate,
          hostLoved: moviesIn('loved'),
          hostHated: moviesIn('hated'),
          respectStreaming,
          size: 25,
        });
        if (!nextStack.length) {
          setErrorMsg('No films left after everyone’s vetoes.');
          return;
        }
        setStack(nextStack);
        setVotes({});
        setMatched(null);
        setDismissedMatches(new Set());
        setRound(nextRound);
        setCursor(0);
        setPhase('swiping');
        roomRef.current?.sendStack(nextStack, nextRound);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Could not deal stack.');
      } finally {
        setBuilding(false);
      }
    },
    [sessionPlayers, settings, hydrate, moviesIn, respectStreaming],
  );

  /* ------------------------------- Voting ------------------------------- */

  const advanceLocalAfterVote = useCallback(
    (nextCursor: number, end: number) => {
      if (nextCursor < end) {
        setCursor(nextCursor);
        return;
      }
      if (turnIdx + 1 < sessionPlayers.length) {
        setTurnIdx(turnIdx + 1);
        setCursor(flightStart);
        setPhase('handoff');
      } else if (end < stack.length) {
        setFlightStart(end);
        setFlightEnd(Math.min(end + FLIGHT, stack.length));
        setTurnIdx(0);
        setCursor(end);
        setPhase('handoff');
      } else {
        setPhase('done');
      }
    },
    [turnIdx, sessionPlayers.length, flightStart, stack.length],
  );

  const castVote = useCallback(
    (yes: boolean) => {
      const card = stack[cursor];
      if (!card) return;
      const voter = mode === 'live' ? myIdRef.current : sessionPlayers[turnIdx]?.id;
      if (!voter) return;

      const nextVotes: Record<string, Votes> = {
        ...votes,
        [voter]: { ...(votes[voter] ?? {}), [card.movie.id]: yes },
      };
      setVotes(nextVotes);
      if (navigator.vibrate) navigator.vibrate(yes ? 14 : 8);

      if (mode === 'live') {
        roomRef.current?.vote(card.movie.id, yes);
        const hit = checkMatch(nextVotes, sessionPlayers, stack, dismissedMatches);
        if (hit) setMatched(hit);
        if (cursor + 1 < stack.length) setCursor(cursor + 1);
        else setPhase('done');
        return;
      }

      const hit = checkMatch(nextVotes, sessionPlayers, stack, dismissedMatches);
      if (hit) setMatched(hit);
      advanceLocalAfterVote(cursor + 1, flightEnd);
    },
    [stack, cursor, mode, sessionPlayers, turnIdx, votes, checkMatch, dismissedMatches, advanceLocalAfterVote, flightEnd],
  );

  const passEarly = useCallback(() => {
    if (cursor <= flightStart) return;
    setFlightEnd(cursor);
    setTurnIdx(1);
    setCursor(flightStart);
    setPhase('handoff');
  }, [cursor, flightStart]);

  const handleGuestImport = async (guestId: string, file: File) => {
    try {
      const parsed = JSON.parse(await file.text());
      if (parsed?.app !== 'popcorn') throw new Error('Not a Popcorn backup file');
      const importedProfile = (parsed.kv?.profile as TasteProfile | undefined) ?? null;
      const importedSeen = Array.isArray(parsed.lists)
        ? (parsed.lists as { movieId: number; list: string }[])
            .filter((e) => e.list === 'loved' || e.list === 'liked' || e.list === 'hated')
            .map((e) => e.movieId)
        : [];
      setGuests((gs) => gs.map((g) => (g.id === guestId ? { ...g, importedProfile, importedSeen } : g)));
      setErrorMsg('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not import guest backup.');
    }
  };

  const toggleGuestGenre = (guestId: string, genreId: number, kind: 'mood' | 'veto') => {
    setGuests((gs) =>
      gs.map((g) => {
        if (g.id !== guestId) return g;
        if (kind === 'mood') {
          const has = g.moods.includes(genreId);
          return {
            ...g,
            moods: has ? g.moods.filter((x) => x !== genreId) : [...g.moods, genreId],
            vetoes: g.vetoes.filter((x) => x !== genreId),
          };
        }
        const has = g.vetoes.includes(genreId);
        return {
          ...g,
          vetoes: has ? g.vetoes.filter((x) => x !== genreId) : [...g.vetoes, genreId],
          moods: g.moods.filter((x) => x !== genreId),
        };
      }),
    );
  };

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be restricted in sandboxed browsers
    }
  };

  const isLiveHost = sessionPlayers[0]?.id === myIdRef.current;
  const currentCard = stack[cursor];
  const activeVoter = mode === 'local' ? sessionPlayers[turnIdx] : sessionPlayers.find((p) => p.id === myIdRef.current);
  const sharedTopGenres = topTags(mergedPreview.profile.genres, 3).map(([g]) => genreName(Number(g)));

  const rankedResults = useMemo(() => {
    return stack
      .map((c) => {
        const yesCount = sessionPlayers.filter((p) => votes[p.id]?.[c.movie.id] === true).length;
        const voteCount = sessionPlayers.filter((p) => votes[p.id]?.[c.movie.id] !== undefined).length;
        return { c, yesCount, voteCount };
      })
      .filter((r) => r.voteCount > 0)
      .sort((a, b) => b.yesCount - a.yesCount || b.c.score - a.c.score);
  }, [stack, sessionPlayers, votes]);

  return (
    <div className="relative flex h-full flex-col bg-ink">
      {phase !== 'setup' && (
        <div className="flex h-[42px] shrink-0 items-center justify-between border-b hairline px-4">
          <div className="flex items-center gap-2.5">
            <span className="rounded-full border hairline px-2.5 py-0.5 font-mono text-[11px] tracking-[0.14em] text-paper">
              {code}
            </span>
            <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-mute">
              {sessionPlayers.length} players
            </span>
          </div>
          <button
            onClick={resetToSetup}
            className="h-8 px-2 font-mono text-[11px] uppercase tracking-[0.1em] text-mute transition-colors hover:text-paper"
          >
            Leave
          </button>
        </div>
      )}

      {/* ------------------------- SETUP ------------------------- */}
      {phase === 'setup' && (
        <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-8 pt-4">
          <div className="mb-5 grid grid-cols-2 rounded-full border hairline p-0.5" role="tablist" aria-label="Room mode">
            <button
              id="room-mode-local"
              role="tab"
              aria-selected={mode === 'local'}
              onClick={() => {
                setMode('local');
                setErrorMsg('');
              }}
              className={`h-9 rounded-full font-mono text-[11px] uppercase tracking-[0.08em] transition-colors ${mode === 'local' ? 'bg-paper text-ink' : 'text-mute hover:text-paper'}`}
            >
              Pass the Phone
            </button>
            <button
              id="room-mode-live"
              role="tab"
              aria-selected={mode === 'live'}
              onClick={() => {
                setMode('live');
                setErrorMsg('');
              }}
              className={`h-9 rounded-full font-mono text-[11px] uppercase tracking-[0.08em] transition-colors ${mode === 'live' ? 'bg-paper text-ink' : 'text-mute hover:text-paper'}`}
            >
              Live Room
            </button>
          </div>

          {mode === 'local' ? (
            <div className="rise space-y-5">
              {/* 4-letter Room Code */}
              <div className="flex items-center justify-between border hairline p-4">
                <div>
                  <div className="label">Room code</div>
                  <p className="mt-1 font-mono text-[26px] font-medium tracking-[0.22em] text-paper">{formatCode(code)}</p>
                </div>
                <button className="btn h-9 px-4" onClick={() => setCode(makeRoomCode())}>
                  New Code
                </button>
              </div>

              {/* Player 1 (Host / You) */}
              <section className="space-y-2.5 border hairline p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="label !text-paper">Player 1 · You</span>
                  <span className="font-mono text-[11px] text-mute">
                    {profile.explicitCount} ratings · {seenIds.length} vetoed
                  </span>
                </div>
                <input
                  id="room-host-name"
                  className="field"
                  maxLength={18}
                  value={settings.displayName}
                  placeholder="Player 1"
                  onChange={(e) => updateSettings({ displayName: e.target.value })}
                />
              </section>

              {/* Guests (Player 2..N) */}
              {guests.map((g, idx) => (
                <section key={g.id} className="space-y-3 border hairline p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="label !text-paper">Player {idx + 2}</span>
                    <div className="flex items-center gap-2">
                      <button
                        className="h-8 font-mono text-[11px] uppercase tracking-[0.08em] text-mute underline-offset-4 hover:text-paper hover:underline"
                        onClick={() => importRefs.current[g.id]?.click()}
                      >
                        {g.importedProfile ? 'JSON loaded' : 'Import JSON'}
                      </button>
                      <input
                        ref={(el) => {
                          importRefs.current[g.id] = el;
                        }}
                        type="file"
                        accept="application/json,.json"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleGuestImport(g.id, f);
                          e.target.value = '';
                        }}
                      />
                      {guests.length > 1 && (
                        <button
                          aria-label={`Remove player ${idx + 2}`}
                          onClick={() => setGuests((gs) => gs.filter((x) => x.id !== g.id))}
                          className="flex h-9 w-9 items-center justify-center rounded-full border hairline text-mute hover:border-paper hover:text-paper"
                        >
                          <IconClose width={14} height={14} />
                        </button>
                      )}
                    </div>
                  </div>
                  <input
                    className="field"
                    maxLength={18}
                    value={g.name}
                    placeholder={`Player ${idx + 2}`}
                    onChange={(e) => setGuests((gs) => gs.map((x) => (x.id === g.id ? { ...x, name: e.target.value } : x)))}
                  />
                  <div className="flex items-center justify-between gap-2">
                    <span className="label">Tap genres</span>
                    <div className="flex rounded-full border hairline p-0.5">
                      <button
                        className={`h-8 rounded-full px-3 font-mono text-[11px] uppercase tracking-[0.06em] ${g.inputMode === 'mood' ? 'bg-paper text-ink' : 'text-mute'}`}
                        onClick={() => setGuests((gs) => gs.map((x) => (x.id === g.id ? { ...x, inputMode: 'mood' } : x)))}
                      >
                        Mood +
                      </button>
                      <button
                        className={`h-8 rounded-full px-3 font-mono text-[11px] uppercase tracking-[0.06em] ${g.inputMode === 'veto' ? 'bg-paper text-ink' : 'text-mute'}`}
                        onClick={() => setGuests((gs) => gs.map((x) => (x.id === g.id ? { ...x, inputMode: 'veto' } : x)))}
                      >
                        Veto −
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {ROOM_GENRES.map((gid) => {
                      const isMood = g.moods.includes(gid);
                      const isVeto = g.vetoes.includes(gid);
                      return (
                        <button
                          key={gid}
                          onClick={() => toggleGuestGenre(g.id, gid, g.inputMode)}
                          className={`h-9 rounded-full border px-3 font-mono text-[11px] uppercase tracking-[0.06em] transition-colors ${
                            isMood
                              ? 'border-paper bg-paper text-ink'
                              : isVeto
                                ? 'border-paper text-paper line-through'
                                : 'hairline text-mute hover:border-mute hover:text-paper'
                          }`}
                        >
                          {isMood ? '+ ' : isVeto ? '− ' : ''}
                          {genreName(gid)}
                        </button>
                      );
                    })}
                  </div>
                </section>
              ))}

              <button id="room-add-player" className="btn w-full" onClick={() => setGuests((gs) => [...gs, makeGuest(gs.length + 2)])}>
                + Add Player
              </button>

              {/* Merged DNA readout */}
              <div className="border-y hairline py-3 font-mono text-[11px] uppercase tracking-[0.08em] text-mute">
                <div className="flex justify-between">
                  <span>{localPlayers.length} Players</span>
                  <span>
                    {previewSeenCount} seen · {mergedPreview.vetoGenres.size} genres vetoed
                  </span>
                </div>
                <p className="mt-1 text-[12px] text-paper">{sharedTopGenres.length ? `Overlap · ${sharedTopGenres.join(' / ')}` : 'Overlap · balanced mix'}</p>
              </div>

              {hasActiveProviderFilter(settings.streaming) ? (
                <button
                  id="room-toggle-streaming"
                  onClick={() => setRespectStreaming((v) => !v)}
                  className="flex w-full items-center justify-between gap-3 border hairline px-3.5 py-3 text-left"
                >
                  <div>
                    <span className="block font-mono text-[11px] uppercase tracking-[0.08em] text-paper">Respect my streaming &amp; VPN filters</span>
                    <span className="mt-0.5 block font-mono text-[11px] text-mute">{streamLabel}</span>
                  </div>
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-[4px] border ${
                      respectStreaming ? 'border-paper bg-paper text-ink' : 'hairline text-ink'
                    }`}
                  >
                    {respectStreaming && <IconCheck width={12} height={12} />}
                  </span>
                </button>
              ) : (
                <button onClick={onStream} className="h-10 w-full text-center font-mono text-[11px] uppercase tracking-[0.08em] text-mute underline-offset-4 hover:text-paper hover:underline">
                  Filter by country, VPN &amp; exact apps →
                </button>
              )}

              {errorMsg && <p className="text-center font-mono text-[12px] text-paper">{errorMsg}</p>}

              <button id="room-start-local" className="btn btn-solid w-full" disabled={building} onClick={() => startLocalStack(1)}>
                {building ? <span className="blink">Curating shared stack…</span> : `Start Group Stack (${localPlayers.length} Players)`}
              </button>
            </div>
          ) : !supabaseReady ? (
            <div className="rise space-y-5 border hairline p-5">
              <div className="label !text-paper">Multi-device sync</div>
              <p className="text-[15px] leading-relaxed text-mute">
                Add a Supabase project URL and anon public key in Keys to sync 2–N phones over Realtime Broadcast &amp; Presence.
              </p>
              <button className="btn btn-solid w-full" onClick={onKeys}>
                Configure Supabase in Keys
              </button>
              <button className="btn w-full" onClick={() => setMode('local')}>
                Use Pass the Phone instead
              </button>
            </div>
          ) : (
            <div className="rise space-y-5">
              <section className="space-y-2.5 border hairline p-4">
                <label htmlFor="live-name" className="label">
                  Your display name
                </label>
                <input
                  id="live-name"
                  className="field"
                  maxLength={18}
                  value={settings.displayName}
                  placeholder="Player 1"
                  onChange={(e) => updateSettings({ displayName: e.target.value })}
                />
              </section>

              <button id="room-create-live" className="btn btn-solid w-full" onClick={() => joinLiveRoom(makeRoomCode())}>
                Create 4-Letter Room
              </button>

              <div className="flex items-center gap-3">
                <span className="h-px flex-1 bg-line" />
                <span className="label">Or join</span>
                <span className="h-px flex-1 bg-line" />
              </div>

              <div className="flex gap-2">
                <input
                  id="room-join-code"
                  className="field flex-1 text-center uppercase tracking-[0.28em]"
                  maxLength={4}
                  value={joinInput}
                  placeholder="ABCD"
                  onChange={(e) => setJoinInput(e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4))}
                />
                <button id="room-join-live" className="btn px-6" disabled={joinInput.length !== 4} onClick={() => joinLiveRoom(joinInput)}>
                  Join Room
                </button>
              </div>
              {errorMsg && <p className="text-center font-mono text-[12px] text-paper">{errorMsg}</p>}
            </div>
          )}
        </div>
      )}

      {/* ------------------------- LIVE LOBBY ------------------------- */}
      {phase === 'lobby' && (
        <div className="no-scrollbar flex min-h-0 flex-1 flex-col justify-between overflow-y-auto px-5 pb-6 pt-8">
          <div className="rise space-y-6">
            <div className="text-center">
              <div className="label">
                {liveStatus === 'live' ? '● Live' : liveStatus === 'error' ? '○ Connection error' : <span className="blink">◌ Connecting</span>}
              </div>
              <p className="mt-3 font-mono text-[44px] font-medium leading-none tracking-[0.24em] text-paper">{formatCode(code)}</p>
              <button onClick={copyCode} className="btn mt-4 h-9 px-5">
                {copied ? (
                  <>
                    <IconCheck width={14} height={14} /> Copied
                  </>
                ) : (
                  'Copy Code'
                )}
              </button>
            </div>

            <div className="border-t hairline pt-4">
              <div className="mb-3 flex justify-between">
                <span className="label">Players ({sessionPlayers.length})</span>
                <span className="font-mono text-[11px] text-mute">{previewSeenCount} seen vetoed</span>
              </div>
              <ul className="divide-y divide-line border-y hairline">
                {sessionPlayers.map((p, i) => (
                  <li key={p.id} className="flex items-center justify-between py-3">
                    <span className="text-[15px] font-medium">{p.name}</span>
                    <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-mute">
                      {i === 0 ? 'Host · ' : ''}
                      {p.id === myIdRef.current ? 'You' : `${p.seen.length} seen`}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 font-mono text-[12px] text-mute">
                {sharedTopGenres.length ? `Overlap · ${sharedTopGenres.join(' / ')}` : 'Share the 4-letter code so others can join'}
              </p>
            </div>
            {errorMsg && <p className="text-center font-mono text-[12px] text-paper">{errorMsg}</p>}
          </div>

          <div className="pt-6">
            {isLiveHost ? (
              <button
                id="room-deal-live"
                className="btn btn-solid w-full"
                disabled={building || sessionPlayers.length < 2}
                onClick={() => dealLiveStack(1)}
              >
                {building
                  ? 'Curating shared stack…'
                  : sessionPlayers.length < 2
                    ? 'Waiting for 1 more player'
                    : `Deal Shared Stack (${sessionPlayers.length} Players)`}
              </button>
            ) : (
              <p className="blink text-center font-mono text-[12px] uppercase tracking-[0.14em] text-mute">Waiting for host to deal…</p>
            )}
          </div>
        </div>
      )}

      {/* ------------------------- HANDOFF ------------------------- */}
      {phase === 'handoff' && activeVoter && (
        <div className="rise flex min-h-0 flex-1 flex-col items-center justify-center gap-6 px-8 text-center">
          <div className="label">
            Room {code} · Cards {flightStart + 1}–{flightEnd} · {turnIdx + 1}/{sessionPlayers.length}
          </div>
          <div className="border-y hairline py-8">
            <div className="font-mono text-[11px] uppercase tracking-[0.22em] text-mute">Pass phone to</div>
            <h2 className="mt-2 text-[34px] font-semibold tracking-[-0.03em] text-paper">{activeVoter.name}</h2>
          </div>
          <p className="max-w-[280px] text-[14px] text-mute">Previous votes stay hidden until everyone hits Yes on the same film.</p>
          <button id="room-handoff-ready" className="btn btn-solid w-full max-w-xs" onClick={() => setPhase('swiping')}>
            I&rsquo;m {activeVoter.name} · Ready
          </button>
        </div>
      )}

      {/* ------------------------- SWIPING ------------------------- */}
      {phase === 'swiping' && currentCard && (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex shrink-0 items-center justify-between px-4 pb-2 pt-2.5 font-mono text-[11px] uppercase tracking-[0.1em] text-mute">
            <span className="text-paper">
              {mode === 'local' ? `${activeVoter?.name ?? ''} · ` : ''}
              {cursor + 1}/{mode === 'local' ? flightEnd : stack.length}
            </span>
            {mode === 'local' && turnIdx === 0 && cursor > flightStart ? (
              <button id="room-pass-early" onClick={passEarly} className="h-8 text-paper underline-offset-4 hover:underline">
                Pass early →
              </button>
            ) : (
              <span>{sessionPlayers.length} players</span>
            )}
          </div>

          {/* Crisp 2:3 Poster — sole color on screen */}
          <div className="relative flex min-h-0 flex-1 items-center justify-center px-4" style={{ containerType: 'size' }}>
            <div className="relative" style={{ width: 'min(100cqw, calc(100cqh * 2 / 3))' }}>
              <Poster movie={currentCard.movie} eager className="w-full rounded-[6px]" />
            </div>
          </div>

          <div className="flex items-end gap-3 px-5 pt-3">
            <div className="min-w-0 flex-1">
              {(() => {
                const avail = resolveAvailability(currentCard.movie, settings.streaming);
                if (!avail.pill) return null;
                const hi = avail.status === 'home' || avail.status === 'vpn';
                return (
                  <button
                    type="button"
                    onClick={() => setDetails(currentCard)}
                    className={`mb-1.5 inline-block max-w-full truncate border px-2.5 py-1 font-mono text-[11px] uppercase tracking-[0.06em] ${
                      hi ? 'border-paper bg-paper text-ink' : avail.status === 'addon_trap' ? 'border-paper text-paper' : 'hairline text-mute'
                    }`}
                  >
                    {avail.pill}
                  </button>
                );
              })()}
              <h2 className="truncate text-[21px] font-semibold leading-tight tracking-[-0.02em]">{currentCard.movie.title}</h2>
              <p className="mt-1 font-mono text-[12px] uppercase tracking-[0.08em] text-paper/90">
                {metaLine(currentCard.movie.year, currentCard.movie.runtime, currentCard.score)}
              </p>
              <p className="mt-0.5 truncate font-mono text-[12px] text-mute">
                <span className="text-paper/60">{currentCard.aiReason ? 'AI ↳ ' : '↳ '}</span>
                {currentCard.aiReason ?? currentCard.why}
              </p>
            </div>
            <button
              onClick={() => setDetails(currentCard)}
              aria-label="Details"
              className="mb-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-full border hairline text-paper transition-colors hover:border-paper active:scale-95"
            >
              <IconInfo width={19} height={19} />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2 px-4 pb-3 pt-3.5">
            <button id="room-vote-no" className="btn" onClick={() => castVote(false)}>
              No
            </button>
            <button id="room-vote-yes" className="btn btn-solid" onClick={() => castVote(true)}>
              Yes
            </button>
          </div>
        </div>
      )}

      {/* ------------------------- END OF STACK ------------------------- */}
      {phase === 'done' && (
        <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-4 pb-6 pt-5">
          <div className="label">Stack finished · Round {round}</div>
          <h2 className="mt-1 text-[24px] font-semibold tracking-[-0.02em]">Top group picks</h2>
          <ul className="mt-4 divide-y divide-line border-y hairline">
            {rankedResults.slice(0, 12).map(({ c, yesCount }) => (
              <li key={c.movie.id} className="flex items-center gap-3 py-3">
                <button onClick={() => setDetails(c)} className="w-11 shrink-0" aria-label={`Open ${c.movie.title}`}>
                  <Poster movie={c.movie} size="w185" className="w-11 rounded-[3px]" />
                </button>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] font-medium">{c.movie.title}</p>
                  <p className="mt-0.5 font-mono text-[12px] uppercase tracking-[0.06em] text-mute">{metaLine(c.movie.year, c.movie.runtime, c.score)}</p>
                </div>
                <span className={`shrink-0 font-mono text-[11px] uppercase tracking-[0.08em] ${yesCount === sessionPlayers.length ? 'text-paper' : 'text-mute'}`}>
                  {yesCount}/{sessionPlayers.length} Yes
                </span>
              </li>
            ))}
          </ul>
          <div className="mt-5 grid grid-cols-2 gap-2">
            <button className="btn" onClick={resetToSetup}>
              Leave Room
            </button>
            <button
              className="btn btn-solid"
              disabled={building || (mode === 'live' && !isLiveHost)}
              onClick={() => {
                const seenSoFar = stack.map((c) => c.movie.id);
                if (mode === 'live') dealLiveStack(round + 1, seenSoFar);
                else startLocalStack(round + 1, seenSoFar);
              }}
            >
              Deal Next Batch
            </button>
          </div>
        </div>
      )}

      {/* ------------------------- 100% MATCH OVERLAY ------------------------- */}
      {matched && (
        <div
          id="room-match-screen"
          role="dialog"
          aria-modal="true"
          aria-label="100% Match"
          className="fade absolute inset-0 z-40 flex flex-col items-center justify-between bg-ink px-6 pb-5 pt-6 text-center"
          style={{ paddingTop: '20px', paddingBottom: 'calc(var(--sab) + 16px)' }}
        >
          <div className="space-y-3">
            <div className="font-mono text-[11px] uppercase tracking-[0.18em] text-mute">
              Room {code} · {sessionPlayers.length}/{sessionPlayers.length} Unanimous
            </div>
            <div className="stamp inline-block border border-paper px-5 py-2 font-mono text-[15px] font-medium uppercase tracking-[0.28em] text-paper">
              100% Match
            </div>
          </div>

          <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 py-4">
            <div className="relative" style={{ width: 'min(54vw, 210px)' }}>
              <Poster movie={matched.movie} eager className="w-full rounded-[6px]" />
            </div>
            {(() => {
              const avail = resolveAvailability(matched.movie, settings.streaming);
              if (!avail.pill) return null;
              const hi = avail.status === 'home' || avail.status === 'vpn';
              return (
                <button
                  type="button"
                  onClick={() => setDetails(matched)}
                  className={`border px-2.5 py-1 font-mono text-[11px] uppercase tracking-[0.06em] ${
                    hi ? 'border-paper bg-paper text-ink' : 'hairline text-paper'
                  }`}
                >
                  {avail.pill}
                </button>
              );
            })()}
            <h2 className="max-w-xs text-[24px] font-semibold leading-tight tracking-[-0.02em]">{matched.movie.title}</h2>
            <p className="font-mono text-[12px] uppercase tracking-[0.08em] text-paper/90">
              {metaLine(matched.movie.year, matched.movie.runtime, matched.score)}
            </p>
            <p className="font-mono text-[12px] uppercase tracking-[0.08em] text-mute">
              {sessionPlayers.map((p) => p.name).join(' · ')}
            </p>
            <p className="max-w-xs truncate font-mono text-[12px] text-mute">↳ {matched.aiReason ?? matched.why}</p>
          </div>

          <div className="w-full max-w-sm space-y-2">
            <button
              id="match-save"
              className="btn btn-solid w-full"
              disabled={savedMatches.has(matched.movie.id)}
              onClick={async () => {
                await act(matched.movie, 'save', { source: 'room' });
                setSavedMatches((s) => new Set(s).add(matched.movie.id));
              }}
            >
              {savedMatches.has(matched.movie.id) ? (
                <>
                  <IconCheck width={15} height={15} /> Saved to Watchlist
                </>
              ) : (
                'Save to Watchlist'
              )}
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button
                id="match-keep-swiping"
                className="btn"
                onClick={() => {
                  const id = matched.movie.id;
                  setDismissedMatches((s) => new Set(s).add(id));
                  setMatched(null);
                }}
              >
                Keep Swiping
              </button>
              <button id="match-leave" className="btn" onClick={resetToSetup}>
                Leave Room
              </button>
            </div>
          </div>
        </div>
      )}

      <DetailsSheet movie={details?.movie ?? null} why={details ? details.aiReason ?? details.why : undefined} onClose={() => setDetails(null)} />
    </div>
  );
}
