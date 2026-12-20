import { memo, useEffect, useRef, useState } from 'react';
import type { Candidate, ExplicitAction, ListName } from '../types';
import type { AvailabilityBadge } from '../engine/availability';
import { backdropUrl, posterUrl } from '../api/tmdb';
import { loadYouTubeApi, type YTPlayer } from '../api/youtubePlayer';
import { fmtRuntime } from './format';
import {
  IconBookmark,
  IconEye,
  IconHeart,
  IconIosNeutral,
  IconIosSmile,
  IconTrash,
  IconVolume,
  IconVolumeOff,
} from './Icons';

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
  onDetails: () => void;
}

type PickerSide = 'left' | 'right';
type PickerPick = 'hate' | 'meh' | 'love' | 'like';

interface PickerState {
  side: PickerSide;
  pick: PickerPick;
  committed: boolean;
}

const ENGAGE_X = 36; // horizontal distance where the iOS radial picker pops out
const COMMIT_X = 68; // release threshold (or quick flick)
const TILT_Y = 24; // vertical thumb tilt while holding to choose up vs down option
const FLICK_VX = 0.45;
const FLY_MS = 190;

const haptic = (ms: number | number[]) => {
  try {
    if (navigator.vibrate) navigator.vibrate(ms);
  } catch {
    // ignore
  }
};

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
  onDetails,
}: FeedCardProps) {
  const m = c.movie;
  const why = c.aiReason ?? c.why;
  const posterSrc = posterUrl(m.posterPath, 'w780');
  const stillSrc = backdropUrl(m.backdropPath, 'w1280') ?? posterSrc;
  const videoKey = m.clipKey ?? m.trailerKey ?? null;
  const startSec = m.clipKind === 'clip' ? 0 : 14;

  const cardRef = useRef<HTMLDivElement>(null);
  const [picker, setPicker] = useState<PickerState | null>(null);
  const [flyDir, setFlyDir] = useState<'left' | 'right' | null>(null);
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
    anchorY: number;
    startT: number;
    lastX: number;
    lastT: number;
    vx: number;
    axis: 'pending' | 'x' | 'y';
    engaged: boolean;
    lastPick: PickerPick | null;
    lastCommitted: boolean;
  } | null>(null);
  const lastTapRef = useRef(0);
  const tapTimerRef = useRef<number | null>(null);
  const flyTimer = useRef<number | null>(null);
  const soundTimer = useRef<number | null>(null);

  const resetTransform = (animate = true) => {
    const el = cardRef.current;
    if (!el) return;
    el.style.transition = animate ? `transform ${FLY_MS}ms cubic-bezier(0.22, 1, 0.36, 1)` : 'none';
    el.style.transform = 'translate3d(0px, 0px, 0px) rotate(0deg)';
  };

  useEffect(() => {
    resetTransform(false);
    setPicker(null);
    setFlyDir(null);
    setPosterFailed(false);
    setPosterLoaded(false);
    setClipVisible(false);
    setMuted(true);
    setSoundToast(null);
    unmuteLoggedRef.current = false;
    return () => {
      if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
      if (flyTimer.current) window.clearTimeout(flyTimer.current);
      if (soundTimer.current) window.clearTimeout(soundTimer.current);
      if (revealTimer.current) window.clearTimeout(revealTimer.current);
    };
  }, [m.id]);

  // Reset card cleanly if an action was undone
  useEffect(() => {
    if (!listState) {
      setFlyDir(null);
      setPicker(null);
      resetTransform(true);
    }
  }, [listState]);

  const clipActive = isCurrent && feedActive && !detailsOpen && !flyDir && !!videoKey;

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

  const commitSwipe = (dir: 'left' | 'right', action: ExplicitAction) => {
    setClipVisible(false);
    setPicker(null);
    if (action === 'love') {
      triggerHeartBurst();
      haptic([10, 30, 14]);
    } else if (action === 'hate') {
      haptic(18);
    } else {
      haptic(10);
    }

    const reduced = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const fire = () => {
      setFlyDir(null);
      resetTransform(false);
      onSwipeAction(action);
    };
    if (reduced) {
      fire();
      return;
    }

    setFlyDir(dir);
    const el = cardRef.current;
    if (el) {
      el.style.transition = `transform ${FLY_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`;
      el.style.transform = `translate3d(${dir === 'right' ? '115%' : '-115%'}, 0px, 0px) rotate(${dir === 'right' ? '9deg' : '-9deg'})`;
    }
    if (flyTimer.current) window.clearTimeout(flyTimer.current);
    flyTimer.current = window.setTimeout(fire, FLY_MS);
  };

  /* -------- 120fps direct-DOM pointer drag + hold radial picker -------- */

  const onPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (flyDir) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a')) return;

    const now = performance.now();
    ptr.current = {
      id: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      anchorY: e.clientY,
      startT: now,
      lastX: e.clientX,
      lastT: now,
      vx: 0,
      axis: 'pending',
      engaged: false,
      lastPick: null,
      lastCommitted: false,
    };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const p = ptr.current;
    if (!p || p.id !== e.pointerId || flyDir) return;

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
        p.anchorY = e.clientY;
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

    // Direct DOM transform at 120fps — zero React state churn per pixel
    const el = cardRef.current;
    if (el) {
      const dampedX = Math.sign(deltaX) * Math.min(145, absX * 0.86);
      const rot = Math.max(-8, Math.min(8, dampedX * 0.032));
      el.style.transition = 'none';
      el.style.transform = `translate3d(${dampedX.toFixed(1)}px, 0px, 0px) rotate(${rot.toFixed(2)}deg)`;
    }

    if (absX >= ENGAGE_X) {
      const side: PickerSide = deltaX > 0 ? 'right' : 'left';
      const relY = e.clientY - p.anchorY;
      // Default top option (Heart / Trash) unless user slides thumb down while holding
      let pick: PickerPick;
      if (side === 'right') {
        pick = relY >= TILT_Y ? 'like' : 'love';
      } else {
        pick = relY >= TILT_Y ? 'meh' : 'hate';
      }
      const committed = absX >= COMMIT_X;

      if (!p.engaged) {
        p.engaged = true;
        p.anchorY = e.clientY;
        haptic(8);
      }
      if (pick !== p.lastPick || committed !== p.lastCommitted) {
        if (p.lastPick && pick !== p.lastPick) haptic(7);
        else if (committed && !p.lastCommitted) haptic(10);
        p.lastPick = pick;
        p.lastCommitted = committed;
        setPicker({ side, pick, committed });
      }
    } else if (p.lastPick !== null) {
      p.lastPick = null;
      p.lastCommitted = false;
      setPicker(null);
    }
  };

  const finishPointer = (e: React.PointerEvent<HTMLElement>, cancelled: boolean) => {
    const p = ptr.current;
    if (!p || p.id !== e.pointerId) return;
    ptr.current = null;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }

    if (cancelled || flyDir) {
      setPicker(null);
      resetTransform(true);
      return;
    }

    const deltaX = e.clientX - p.startX;
    const deltaY = e.clientY - p.startY;
    const dist = Math.hypot(deltaX, deltaY);
    const elapsed = performance.now() - p.startT;

    // Single tap toggles sound / starts clip; double-tap = Instagram Love heart burst
    if (p.axis === 'pending' && dist < 8 && elapsed < 360) {
      const now = performance.now();
      if (now - lastTapRef.current < 270) {
        if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
        lastTapRef.current = 0;
        triggerHeartBurst();
        haptic([10, 28, 14]);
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
      resetTransform(false);
      return;
    }

    if (p.axis === 'x') {
      const absX = Math.abs(deltaX);
      const isFlick = absX >= 34 && Math.abs(p.vx) >= FLICK_VX && Math.sign(p.vx) === Math.sign(deltaX);
      if (absX >= COMMIT_X || isFlick) {
        const dir: PickerSide = deltaX > 0 ? 'right' : 'left';
        const chosen: ExplicitAction =
          p.lastPick ?? (dir === 'right' ? 'love' : 'hate');
        commitSwipe(dir, chosen);
        return;
      }
      if (p.engaged) {
        // User engaged the picker and pulled back — subtle psychological hesitation signal
        onHesitateSignal();
      }
    }

    setPicker(null);
    resetTransform(true);
  };

  const isLoved = listState === 'loved' || listState === 'liked';
  const isWatched = listState === 'watched' || listState === 'loved' || listState === 'liked' || listState === 'meh' || listState === 'hated';
  const isSaved = listState === 'watch';

  const metaBits = [`${c.score}%`, m.year ? String(m.year) : '', fmtRuntime(m.runtime)].filter(Boolean).join(' · ');

  return (
    <section
      className="snap-card relative h-full w-full select-none overflow-hidden bg-[#0a0a0a]"
      style={{ touchAction: 'pan-y' }}
      aria-label={`${m.title}, ${c.score}% match`}
      data-index={index}
      data-card-id={m.id}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => finishPointer(e, false)}
      onPointerCancel={(e) => finishPointer(e, true)}
    >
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
        <div aria-hidden="true" className="reels-top-scrim pointer-events-none absolute inset-x-0 top-0 z-10 h-28" />
        <div aria-hidden="true" className="reels-bottom-scrim pointer-events-none absolute inset-x-0 bottom-0 z-10 h-44" />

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

        {/* Clickable Bottom-Left Movie Title & Caption (replaces the old Info button) */}
        <div className="absolute bottom-4 left-4 right-[68px] z-20">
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
                <span className="shrink-0 rounded-full bg-white/95 px-2.5 py-0.5 text-[11px] font-medium text-[#111111]">
                  {avail.pill.replace(/^[●⇄]\s*/, '')}
                </span>
              )}
            </div>
            <p className="mt-1 truncate text-[13px] font-medium tabular-nums text-white/85">{metaBits}</p>
            <p className="mt-0.5 truncate text-[13px] text-white/70">{why}</p>
          </button>
        </div>

        {/* Right Rail: Sound (when playing) · Heart (Loved) · Eye (Watched) · Bookmark (Watch Later) */}
        <div className="absolute bottom-4 right-2.5 z-20 flex flex-col items-center gap-4">
          {clipVisible && (
            <button
              type="button"
              id={isCurrent ? 'btn-sound' : undefined}
              onClick={toggleMute}
              aria-label={muted ? 'Unmute clip' : 'Mute clip'}
              className="reels-icon-shadow flex h-11 w-11 items-center justify-center rounded-full text-white transition-transform active:scale-90"
            >
              {muted ? <IconVolumeOff width={23} height={23} strokeWidth={1.8} /> : <IconVolume width={23} height={23} strokeWidth={1.8} />}
            </button>
          )}

          <button
            type="button"
            id={isCurrent ? 'btn-heart' : undefined}
            onClick={() => {
              if (!isLoved) {
                triggerHeartBurst();
                haptic([10, 28, 14]);
              } else {
                setHeartBump((k) => k + 1);
                haptic(6);
              }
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
            id={isCurrent ? 'btn-watched' : undefined}
            onClick={() => {
              setEyeBump((k) => k + 1);
              haptic(8);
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
            id={isCurrent ? 'btn-bookmark' : undefined}
            onClick={() => {
              setBmBump((k) => k + 1);
              haptic(8);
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

      {/* Floating iOS-smooth Swipe-and-Hold 2-Option Emotion Picker (anchored to viewport so it never tilts away) */}
      {picker && (
        <div
          data-emotion-picker={picker.side}
          className={`pointer-events-none absolute top-1/2 z-40 -translate-y-1/2 ${
            picker.side === 'right' ? 'left-4' : 'right-4'
          }`}
        >
          <div className="rise flex flex-col items-center gap-2 rounded-full bg-white/95 p-1.5 text-[#111111]">
            {picker.side === 'right' ? (
              <>
                <div
                  className={`flex h-12 w-12 items-center justify-center rounded-full transition-transform duration-150 ${
                    picker.pick === 'love'
                      ? 'scale-110 bg-heart text-white'
                      : 'scale-90 bg-black/5 text-[#111111]/45'
                  }`}
                >
                  <IconHeart filled width={23} height={23} />
                </div>
                <div
                  className={`flex h-12 w-12 items-center justify-center rounded-full transition-transform duration-150 ${
                    picker.pick === 'like' ? 'scale-110 bg-[#111111]/10' : 'scale-90 opacity-45'
                  }`}
                >
                  <IconIosSmile width={28} height={28} />
                </div>
              </>
            ) : (
              <>
                <div
                  className={`flex h-12 w-12 items-center justify-center rounded-full transition-transform duration-150 ${
                    picker.pick === 'hate'
                      ? 'scale-110 bg-[#111111] text-white'
                      : 'scale-90 bg-black/5 text-[#111111]/45'
                  }`}
                >
                  <IconTrash width={22} height={22} />
                </div>
                <div
                  className={`flex h-12 w-12 items-center justify-center rounded-full transition-transform duration-150 ${
                    picker.pick === 'meh' ? 'scale-110 bg-[#111111]/10' : 'scale-90 opacity-45'
                  }`}
                >
                  <IconIosNeutral width={28} height={28} />
                </div>
              </>
            )}
          </div>
          <div className="mt-1.5 text-center">
            <span className="rounded-full bg-black/75 px-2.5 py-0.5 text-[11px] font-semibold text-white">
              {picker.pick === 'love'
                ? 'Loved'
                : picker.pick === 'like'
                  ? 'Liked'
                  : picker.pick === 'hate'
                    ? 'Hate'
                    : 'Meh'}
            </span>
          </div>
        </div>
      )}
    </section>
  );
}

export const FeedCard = memo(FeedCardBase);
