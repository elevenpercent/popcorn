import { memo, useEffect, useRef, useState } from 'react';
import type { Candidate, ExplicitAction, ListName } from '../types';
import type { AvailabilityBadge } from '../engine/availability';
import { backdropUrl, posterUrl } from '../api/tmdb';
import { loadYouTubeApi, type YTPlayer } from '../api/youtubePlayer';
import { fmtRuntime } from './format';
import { IconBookmark, IconEye, IconHeart, IconTrash } from './Icons';

interface FeedCardProps {
  c: Candidate;
  index: number;
  isCurrent: boolean;
  feedActive: boolean;
  detailsOpen: boolean;
  listState?: ListName;
  avail?: AvailabilityBadge;
  onSwipeAction: (action: ExplicitAction) => void;
  onToggleLove: () => void;
  onToggleWatched: () => void;
  onToggleBookmark: () => void;
  onUnmuteSignal: () => void;
  onHesitateSignal: () => void;
  onScrollLock: (locked: boolean) => void;
  onDetails: () => void;
}

type PickerSide = 'left' | 'right';
type PickerPick = 'hate' | 'meh' | 'love' | 'like';

interface PickerState {
  side: PickerSide;
  pick: PickerPick;
}

const ENGAGE_X = 30; // horizontal distance where the split-color side zone appears
const COMMIT_X = 60; // release threshold (or quick flick)
const FLICK_VX = 0.45;

function FeedCardBase({
  c,
  index,
  isCurrent,
  feedActive,
  detailsOpen,
  listState,
  avail,
  onSwipeAction,
  onToggleLove,
  onToggleWatched,
  onToggleBookmark,
  onUnmuteSignal,
  onHesitateSignal,
  onScrollLock,
  onDetails,
}: FeedCardProps) {
  const m = c.movie;
  const why = c.aiReason ?? c.why;
  const posterSrc = posterUrl(m.posterPath, 'w780');
  const stillSrc = backdropUrl(m.backdropPath, 'w1280') ?? posterSrc;
  const videoKey = m.clipKey ?? m.trailerKey ?? null;
  const startSec = m.clipKind === 'clip' ? 0 : 14;

  const sectionRef = useRef<HTMLElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const [picker, setPicker] = useState<PickerState | null>(null);
  const [posterFailed, setPosterFailed] = useState(false);
  const [posterLoaded, setPosterLoaded] = useState(false);

  // Instagram-style center heart burst & right-rail pop animations
  const [heartBurstKey, setHeartBurstKey] = useState(0);
  const [heartBump, setHeartBump] = useState(0);
  const [eyeBump, setEyeBump] = useState(0);
  const [bmBump, setBmBump] = useState(0);
  const [soundToast, setSoundToast] = useState<string | null>(null);

  // Official YouTube IFrame API controller (zero playlist= Next button, zero Play button flash)
  const [clipVisible, setClipVisible] = useState(false);
  const [muted, setMuted] = useState(true);
  const mountRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<YTPlayer | null>(null);
  const revealTimer = useRef<number | null>(null);
  const unmuteLoggedRef = useRef(false);

  const ptr = useRef<{
    id: number;
    startX: number;
    startY: number;
    midY: number;
    startT: number;
    lastX: number;
    lastT: number;
    vx: number;
    axis: 'pending' | 'x' | 'y';
    engaged: boolean;
    lastPick: PickerPick | null;
  } | null>(null);
  const lastTapRef = useRef(0);
  const tapTimerRef = useRef<number | null>(null);
  const soundTimer = useRef<number | null>(null);

  const resetLean = (animate = true) => {
    const el = cardRef.current;
    if (!el) return;
    el.style.transition = animate ? 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none';
    el.style.transform = 'translate3d(0px, 0px, 0px) rotate(0deg)';
  };

  useEffect(() => {
    resetLean(false);
    setPicker(null);
    setPosterFailed(false);
    setPosterLoaded(false);
    setClipVisible(false);
    setMuted(true);
    setSoundToast(null);
    unmuteLoggedRef.current = false;
    return () => {
      onScrollLock(false);
      if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
      if (soundTimer.current) window.clearTimeout(soundTimer.current);
      if (revealTimer.current) window.clearTimeout(revealTimer.current);
    };
  }, [m.id, onScrollLock]);

  const clipActive = isCurrent && feedActive && !detailsOpen && !!videoKey;

  useEffect(() => {
    if (!clipActive || !videoKey) {
      setClipVisible(false);
      setMuted(true);
      if (revealTimer.current) window.clearTimeout(revealTimer.current);
      if (playerRef.current) {
        try {
          playerRef.current.destroy();
        } catch {
          // ignore
        }
        playerRef.current = null;
      }
      if (mountRef.current) mountRef.current.innerHTML = '';
      return;
    }

    const reduced = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;

    let alive = true;

    loadYouTubeApi().then((YT) => {
      if (!alive || !YT || !mountRef.current) return;
      mountRef.current.innerHTML = '';
      const slot = document.createElement('div');
      mountRef.current.appendChild(slot);

      const player = new YT.Player(slot, {
        host: 'https://www.youtube-nocookie.com',
        videoId: videoKey,
        width: '100%',
        height: '100%',
        playerVars: {
          autoplay: 1,
          mute: 1,
          controls: 0,
          rel: 0,
          modestbranding: 1,
          iv_load_policy: 3,
          fs: 0,
          disablekb: 1,
          playsinline: 1,
          start: startSec,
          origin: window.location.origin,
        },
        events: {
          onReady: (e) => {
            if (!alive) return;
            e.target.mute();
            e.target.playVideo();
          },
          onStateChange: (e) => {
            if (!alive) return;
            if (e.data === YT.PlayerState.PLAYING) {
              if (revealTimer.current) window.clearTimeout(revealTimer.current);
              revealTimer.current = window.setTimeout(() => {
                if (alive) setClipVisible(true);
              }, 320);
            } else if (e.data === YT.PlayerState.ENDED) {
              e.target.seekTo(startSec, true);
              e.target.playVideo();
            } else if (e.data === YT.PlayerState.PAUSED) {
              if (revealTimer.current) window.clearTimeout(revealTimer.current);
              setClipVisible(false);
            }
          },
          onError: () => {
            if (alive) setClipVisible(false);
          },
        },
      });
      playerRef.current = player;
    });

    return () => {
      alive = false;
      if (revealTimer.current) window.clearTimeout(revealTimer.current);
      if (playerRef.current) {
        try {
          playerRef.current.destroy();
        } catch {
          // ignore
        }
        playerRef.current = null;
      }
      if (mountRef.current) mountRef.current.innerHTML = '';
    };
  }, [clipActive, videoKey, startSec]);

  const toggleMute = () => {
    const p = playerRef.current;
    if (!clipActive || !p) return;
    if (!clipVisible) {
      try {
        p.mute();
        p.playVideo();
      } catch {
        // ignore
      }
      return;
    }
    const nextMuted = !muted;
    setMuted(nextMuted);
    setSoundToast(nextMuted ? 'Muted' : 'Sound on');
    if (!nextMuted && !unmuteLoggedRef.current) {
      unmuteLoggedRef.current = true;
      onUnmuteSignal();
    }
    if (soundTimer.current) window.clearTimeout(soundTimer.current);
    soundTimer.current = window.setTimeout(() => setSoundToast(null), 900);
    try {
      if (nextMuted) p.mute();
      else p.unMute();
    } catch {
      // ignore
    }
  };

  const triggerHeartBurst = () => {
    setHeartBurstKey((k) => k + 1);
    setHeartBump((k) => k + 1);
  };

  /* -------- Gentle reel lean + vertical scroll lock + 50/50 split-color side picker -------- */

  const onPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a')) return;

    const rect = sectionRef.current?.getBoundingClientRect();
    const midY = rect ? rect.top + rect.height / 2 : window.innerHeight / 2;
    const now = performance.now();
    ptr.current = {
      id: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      midY,
      startT: now,
      lastX: e.clientX,
      lastT: now,
      vx: 0,
      axis: 'pending',
      engaged: false,
      lastPick: null,
    };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const p = ptr.current;
    if (!p || p.id !== e.pointerId) return;

    const deltaX = e.clientX - p.startX;
    const deltaY = e.clientY - p.startY;
    const absX = Math.abs(deltaX);
    const absY = Math.abs(deltaY);

    if (p.axis === 'pending') {
      if (absY > 10 && absY >= absX * 0.9) {
        p.axis = 'y';
        ptr.current = null;
        return;
      }
      if (absX > 9 && absX > absY * 1.1) {
        p.axis = 'x';
        // Lock vertical feed scrolling so moving thumb up/down chooses cleanly without moving the reel vertically
        onScrollLock(true);
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      } else {
        return;
      }
    }

    if (p.axis !== 'x') return;

    const now = performance.now();
    const dt = Math.max(1, now - p.lastT);
    const instVx = (e.clientX - p.lastX) / dt;
    p.vx = p.vx * 0.45 + instVx * 0.55;
    p.lastX = e.clientX;
    p.lastT = now;

    // Subtle 120fps horizontal lean/tilt (pure X, zero vertical drift)
    const el = cardRef.current;
    if (el) {
      const leanX = Math.sign(deltaX) * Math.min(34, absX * 0.24);
      const leanRot = Math.max(-3.6, Math.min(3.6, leanX * 0.1));
      el.style.transition = 'none';
      el.style.transform = `translate3d(${leanX.toFixed(1)}px, 0px, 0px) rotate(${leanRot.toFixed(2)}deg)`;
    }

    // True 50/50 WYSIWYG split: thumb above the middle divider line = top half, below = bottom half
    if (absX >= ENGAGE_X) {
      const side: PickerSide = deltaX > 0 ? 'right' : 'left';
      p.engaged = true;
      const inBottomHalf = e.clientY >= p.midY;
      const pick: PickerPick =
        side === 'right' ? (inBottomHalf ? 'like' : 'love') : inBottomHalf ? 'meh' : 'hate';

      if (pick !== p.lastPick) {
        p.lastPick = pick;
        setPicker({ side, pick });
      }
    } else if (p.lastPick !== null) {
      p.lastPick = null;
      setPicker(null);
    }
  };

  const finishPointer = (e: React.PointerEvent<HTMLElement>, cancelled: boolean) => {
    const p = ptr.current;
    if (!p || p.id !== e.pointerId) return;
    ptr.current = null;
    onScrollLock(false);
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }

    if (cancelled) {
      setPicker(null);
      resetLean(true);
      return;
    }

    const deltaX = e.clientX - p.startX;
    const deltaY = e.clientY - p.startY;
    const dist = Math.hypot(deltaX, deltaY);
    const elapsed = performance.now() - p.startT;

    // Single tap toggles clip sound; double-tap = Instagram Love heart burst
    if (p.axis === 'pending' && dist < 8 && elapsed < 360) {
      const now = performance.now();
      if (now - lastTapRef.current < 270) {
        if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
        lastTapRef.current = 0;
        triggerHeartBurst();
        if (listState !== 'loved') onToggleLove();
      } else {
        lastTapRef.current = now;
        if (clipActive) {
          if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
          tapTimerRef.current = window.setTimeout(() => {
            toggleMute();
          }, 270);
        }
      }
      resetLean(false);
      return;
    }

    if (p.axis === 'x') {
      const absX = Math.abs(deltaX);
      const isFlick = absX >= 32 && Math.abs(p.vx) >= FLICK_VX && Math.sign(p.vx) === Math.sign(deltaX);
      if (absX >= COMMIT_X || isFlick) {
        const side: PickerSide = deltaX > 0 ? 'right' : 'left';
        const chosen: ExplicitAction =
          p.engaged && p.lastPick ? p.lastPick : side === 'right' ? 'love' : 'hate';
        setPicker(null);
        resetLean(true);
        if (chosen === 'love') triggerHeartBurst();
        onSwipeAction(chosen);
        return;
      }
      if (p.engaged) {
        onHesitateSignal();
      }
    }

    setPicker(null);
    resetLean(true);
  };

  const isLoved = listState === 'loved' || listState === 'liked';
  const isWatched =
    listState === 'watched' ||
    listState === 'loved' ||
    listState === 'liked' ||
    listState === 'meh' ||
    listState === 'hated';
  const isSaved = listState === 'watch';

  const metaBits = [`${c.score}%`, m.year ? String(m.year) : '', fmtRuntime(m.runtime)].filter(Boolean).join(' · ');

  return (
    <section
      ref={sectionRef}
      className="snap-card relative h-full w-full select-none overflow-hidden bg-[#0a0a0a]"
      style={{ touchAction: picker ? 'none' : 'pan-y' }}
      aria-label={`${m.title}, ${c.score}% match`}
      data-index={index}
      data-card-id={m.id}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => finishPointer(e, false)}
      onPointerCancel={(e) => finishPointer(e, true)}
    >
      {/* Reel Canvas (subtly leans horizontally while swiping, locked vertically) */}
      <div
        ref={cardRef}
        style={{ willChange: 'transform' }}
        className="relative h-full w-full overflow-hidden bg-[#0a0a0a]"
      >
        {/* Ambient blurred cinema backdrop */}
        <div className="absolute inset-0 overflow-hidden bg-[#0a0a0a]">
          {(!posterSrc || posterFailed || !posterLoaded) && !videoKey && (
            <div className="absolute inset-0 flex flex-col justify-center bg-[#141414] px-8 text-center">
              <span className="text-[13px] font-medium text-white/50">{m.year || '—'}</span>
              <span className="mt-2 text-balance text-[28px] font-semibold leading-tight tracking-[-0.02em] text-white">
                {m.title}
              </span>
            </div>
          )}
          {posterSrc && !posterFailed && (
            <img
              src={posterSrc}
              alt={`${m.title} poster`}
              loading={index < 3 ? 'eager' : 'lazy'}
              decoding="async"
              draggable={false}
              onLoad={() => setPosterLoaded(true)}
              onError={() => setPosterFailed(true)}
              className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ${
                posterLoaded ? (videoKey ? 'scale-110 opacity-30 blur-2xl' : 'scale-100 opacity-100') : 'opacity-0'
              }`}
            />
          )}
        </div>

        {/* Centered 16:10 Cinema Clip Stage */}
        {videoKey && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
            <div className="relative aspect-[16/10] w-full overflow-hidden bg-black">
              <div
                ref={mountRef}
                style={{
                  position: 'absolute',
                  top: '-74px',
                  left: '-24px',
                  width: 'calc(100% + 48px)',
                  height: 'calc(100% + 148px)',
                }}
                className="pointer-events-none"
              />
              {stillSrc && (
                <img
                  src={stillSrc}
                  alt=""
                  aria-hidden="true"
                  draggable={false}
                  className={`pointer-events-none absolute inset-0 z-10 h-full w-full object-cover transition-opacity duration-300 ${
                    clipVisible ? 'opacity-0' : 'opacity-100'
                  }`}
                />
              )}
            </div>
          </div>
        )}

        {/* Instagram-style soft edge scrims */}
        <div aria-hidden="true" className="reels-top-scrim pointer-events-none absolute inset-x-0 top-0 z-10 h-24" />
        <div aria-hidden="true" className="reels-bottom-scrim pointer-events-none absolute inset-x-0 bottom-0 z-10 h-40" />

        {/* Instagram center-screen Heart Burst */}
        {heartBurstKey > 0 && (
          <div key={heartBurstKey} className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center">
            <div className="heart-pop text-heart reels-icon-shadow">
              <IconHeart filled width={96} height={96} strokeWidth={1.2} />
            </div>
          </div>
        )}

        {/* Subtle sound toast on tap */}
        {soundToast && (
          <div className="fade pointer-events-none absolute inset-x-0 top-20 z-30 flex justify-center">
            <span className="rounded-full bg-black/65 px-3.5 py-1 text-[12px] font-medium text-white">
              {soundToast}
            </span>
          </div>
        )}

        {/* Clickable Bottom-Left Movie Title & Caption */}
        <div className="absolute bottom-3.5 left-4 right-[68px] z-20">
          <button
            type="button"
            id={isCurrent ? 'btn-title-info' : undefined}
            onClick={onDetails}
            aria-label={`Open details for ${m.title}`}
            className="block w-full text-left transition-opacity active:opacity-75"
          >
            <div className="flex items-center gap-2">
              <h2 className="truncate text-[18px] font-semibold leading-tight tracking-[-0.02em] text-white">
                {m.title}
              </h2>
              {avail?.pill && (avail.status === 'home' || avail.status === 'vpn') && (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white/95 py-0.5 pl-1 pr-2 text-[11px] font-medium text-[#111111]">
                  {avail.logoUrl && (
                    <img src={avail.logoUrl} alt="" aria-hidden="true" className="h-4 w-4 rounded-[4px] object-cover" />
                  )}
                  <span>{avail.pill.replace(/^[●⇄]\s*/, '')}</span>
                </span>
              )}
            </div>
            <p className="mt-0.5 truncate text-[13px] font-medium tabular-nums text-white/85">{metaBits}</p>
            <p className="mt-0.5 truncate text-[13px] text-white/70">{why}</p>
          </button>
        </div>

        {/* Right Rail: Watched (top) · Heart (Loved) · Bookmark (Watch Later) — no Mute button */}
        <div className="absolute bottom-4 right-2.5 z-20 flex flex-col items-center gap-4">
          <button
            type="button"
            id={isCurrent ? 'btn-watched' : undefined}
            onClick={() => {
              setEyeBump((k) => k + 1);
              onToggleWatched();
            }}
            aria-label={isWatched ? 'Marked as watched' : 'Mark as watched'}
            className="reels-icon-shadow flex h-11 w-11 items-center justify-center text-white transition-transform active:scale-90"
          >
            <span
              key={eyeBump}
              className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors ${
                eyeBump ? 'icon-bump ' : ''
              }${isWatched ? 'bg-white text-[#111111]' : 'text-white'}`}
            >
              <IconEye width={23} height={23} strokeWidth={1.9} />
            </span>
          </button>

          <button
            type="button"
            id={isCurrent ? 'btn-heart' : undefined}
            onClick={() => {
              if (!isLoved) triggerHeartBurst();
              else setHeartBump((k) => k + 1);
              onToggleLove();
            }}
            aria-label={isLoved ? 'Remove Loved' : 'Love movie'}
            className="reels-icon-shadow flex h-11 w-11 items-center justify-center text-white transition-transform active:scale-90"
          >
            <span key={heartBump} className={heartBump ? 'icon-bump' : undefined}>
              <IconHeart
                filled={isLoved}
                width={28}
                height={28}
                strokeWidth={1.8}
                className={isLoved ? 'text-heart' : 'text-white'}
              />
            </span>
          </button>

          <button
            type="button"
            id={isCurrent ? 'btn-bookmark' : undefined}
            onClick={() => {
              setBmBump((k) => k + 1);
              onToggleBookmark();
            }}
            aria-label={isSaved ? 'Remove from Watch Later' : 'Save to Watch Later'}
            className="reels-icon-shadow flex h-11 w-11 items-center justify-center text-white transition-transform active:scale-90"
          >
            <span key={bmBump} className={bmBump ? 'icon-bump' : undefined}>
              <IconBookmark filled={isSaved} width={26} height={26} strokeWidth={1.8} />
            </span>
          </button>
        </div>
      </div>

      {/* Full-Side Split-Color Hold Zone (Top Half vs Bottom Half — bold color fills the active side, plain minimal glyph inside) */}
      {picker && (
        <div
          data-emotion-picker={picker.side}
          className={`fade pointer-events-none absolute inset-y-0 z-40 flex w-[108px] flex-col ${
            picker.side === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          {picker.side === 'right' ? (
            <>
              <div
                className={`flex flex-1 flex-col items-center justify-center gap-2 transition-all duration-150 ${
                  picker.pick === 'love'
                    ? 'bg-[#FF2D55]/90 text-white'
                    : 'bg-black/50 text-white/50'
                }`}
              >
                <IconHeart
                  filled={picker.pick === 'love'}
                  width={26}
                  height={26}
                  strokeWidth={2}
                  className={picker.pick === 'love' ? 'scale-110 transition-transform' : 'scale-95 transition-transform'}
                />
                <span className="text-[12px] font-semibold tracking-[-0.01em]">Loved</span>
              </div>
              <div className="h-px bg-white/15" />
              <div
                className={`flex flex-1 flex-col items-center justify-center gap-2 transition-all duration-150 ${
                  picker.pick === 'like'
                    ? 'bg-[#10B981]/90 text-white'
                    : 'bg-black/50 text-white/50'
                }`}
              >
                <span
                  className={`text-[24px] font-semibold leading-none tracking-[-0.04em] transition-transform ${
                    picker.pick === 'like' ? 'scale-110' : 'scale-95'
                  }`}
                >
                  :)
                </span>
                <span className="text-[12px] font-semibold tracking-[-0.01em]">Liked</span>
              </div>
            </>
          ) : (
            <>
              <div
                className={`flex flex-1 flex-col items-center justify-center gap-2 transition-all duration-150 ${
                  picker.pick === 'hate'
                    ? 'bg-[#EF4444]/90 text-white'
                    : 'bg-black/50 text-white/50'
                }`}
              >
                <IconTrash
                  width={25}
                  height={25}
                  strokeWidth={2}
                  className={picker.pick === 'hate' ? 'scale-110 transition-transform' : 'scale-95 transition-transform'}
                />
                <span className="text-[12px] font-semibold tracking-[-0.01em]">Hate</span>
              </div>
              <div className="h-px bg-white/15" />
              <div
                className={`flex flex-1 flex-col items-center justify-center gap-2 transition-all duration-150 ${
                  picker.pick === 'meh'
                    ? 'bg-[#52525B]/90 text-white'
                    : 'bg-black/50 text-white/50'
                }`}
              >
                <span
                  className={`text-[24px] font-semibold leading-none tracking-[-0.04em] transition-transform ${
                    picker.pick === 'meh' ? 'scale-110' : 'scale-95'
                  }`}
                >
                  :|
                </span>
                <span className="text-[12px] font-semibold tracking-[-0.01em]">Meh</span>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}

export const FeedCard = memo(FeedCardBase);
