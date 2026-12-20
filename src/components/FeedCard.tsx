import { memo, useEffect, useRef, useState } from 'react';
import type { Candidate, ListName } from '../types';
import type { AvailabilityBadge } from '../engine/availability';
import { backdropUrl, posterUrl } from '../api/tmdb';
import { loadYouTubeApi, type YTPlayer } from '../api/youtubePlayer';
import { fmtRuntime } from './format';
import { IconBookmark, IconHeart, IconInfo, IconVolume, IconVolumeOff } from './Icons';

interface FeedCardProps {
  c: Candidate;
  index: number;
  isCurrent: boolean;
  feedActive: boolean;
  detailsOpen: boolean;
  listState?: ListName;
  avail?: AvailabilityBadge;
  onSwipeLove: () => void;
  onSwipeHate: () => void;
  onToggleLove: () => void;
  onToggleBookmark: () => void;
  onDetails: () => void;
}

const COMMIT_X = 72;
const FLICK_VX = 0.45;
const FLY_MS = 200;

function FeedCardBase({
  c,
  index,
  isCurrent,
  feedActive,
  detailsOpen,
  listState,
  avail,
  onSwipeLove,
  onSwipeHate,
  onToggleLove,
  onToggleBookmark,
  onDetails,
}: FeedCardProps) {
  const m = c.movie;
  const why = c.aiReason ?? c.why;
  const posterSrc = posterUrl(m.posterPath, 'w780');
  const stillSrc = backdropUrl(m.backdropPath, 'w1280') ?? posterSrc;
  const videoKey = m.clipKey ?? m.trailerKey ?? null;
  const startSec = m.clipKind === 'clip' ? 0 : 14;

  const [dx, setDx] = useState(0);
  const [flyDir, setFlyDir] = useState<'left' | 'right' | null>(null);
  const [posterFailed, setPosterFailed] = useState(false);
  const [posterLoaded, setPosterLoaded] = useState(false);

  // Instagram-style center heart burst & right-rail pop animation keys
  const [heartBurstKey, setHeartBurstKey] = useState(0);
  const [heartBump, setHeartBump] = useState(0);
  const [bmBump, setBmBump] = useState(0);
  const [soundToast, setSoundToast] = useState<string | null>(null);

  // Official YouTube IFrame API controller (zero playlist= Next button, zero Play button flash)
  const [clipVisible, setClipVisible] = useState(false);
  const [muted, setMuted] = useState(true);
  const mountRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<YTPlayer | null>(null);
  const revealTimer = useRef<number | null>(null);

  const ptr = useRef<{
    id: number;
    startX: number;
    startY: number;
    startT: number;
    lastX: number;
    lastT: number;
    vx: number;
    axis: 'pending' | 'x' | 'y';
    crossed: boolean;
  } | null>(null);
  const lastTapRef = useRef(0);
  const tapTimerRef = useRef<number | null>(null);
  const flyTimer = useRef<number | null>(null);
  const soundTimer = useRef<number | null>(null);

  useEffect(() => {
    setDx(0);
    setFlyDir(null);
    setPosterFailed(false);
    setPosterLoaded(false);
    setClipVisible(false);
    setMuted(true);
    setSoundToast(null);
    return () => {
      if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
      if (flyTimer.current) window.clearTimeout(flyTimer.current);
      if (soundTimer.current) window.clearTimeout(soundTimer.current);
      if (revealTimer.current) window.clearTimeout(revealTimer.current);
    };
  }, [m.id]);

  // Reset horizontal offset if an action was undone
  useEffect(() => {
    if (listState !== 'hated' && listState !== 'loved') {
      setFlyDir(null);
      setDx(0);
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
              // Wait 320ms so YouTube's transient center icon fully clears before revealing video
              revealTimer.current = window.setTimeout(() => {
                if (alive) setClipVisible(true);
              }, 320);
            } else if (e.data === YT.PlayerState.ENDED) {
              // Loop cleanly in JS without `playlist=` (which causes YouTube's Next button)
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
    // If mobile autoplay was blocked, a tap unlocks playback first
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

  const commitHorizontal = (dir: 'left' | 'right') => {
    setClipVisible(false);
    if (dir === 'right') triggerHeartBurst();
    const reduced = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const fire = () => {
      setFlyDir(null);
      setDx(0);
      if (dir === 'right') onSwipeLove();
      else onSwipeHate();
    };
    if (reduced) {
      fire();
      return;
    }
    setFlyDir(dir);
    if (flyTimer.current) window.clearTimeout(flyTimer.current);
    flyTimer.current = window.setTimeout(fire, FLY_MS);
  };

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
      startT: now,
      lastX: e.clientX,
      lastT: now,
      vx: 0,
      axis: 'pending',
      crossed: false,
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
      if (absX > 10 && absX > absY * 1.15) {
        p.axis = 'x';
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

    const committed = absX >= COMMIT_X;
    if (committed && !p.crossed) {
      p.crossed = true;
      if (navigator.vibrate) navigator.vibrate(6);
    } else if (!committed && p.crossed) {
      p.crossed = false;
    }

    setDx(deltaX);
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
      setDx(0);
      return;
    }

    const deltaX = e.clientX - p.startX;
    const deltaY = e.clientY - p.startY;
    const dist = Math.hypot(deltaX, deltaY);
    const elapsed = performance.now() - p.startT;

    // Single tap toggles clip sound (or starts clip if iOS paused it); double-tap = Instagram Love heart burst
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
      setDx(0);
      return;
    }

    if (p.axis === 'x') {
      const absX = Math.abs(deltaX);
      if (absX >= COMMIT_X || (absX >= 34 && Math.abs(p.vx) >= FLICK_VX && Math.sign(p.vx) === Math.sign(deltaX))) {
        commitHorizontal(deltaX > 0 ? 'right' : 'left');
        return;
      }
    }

    setDx(0);
  };

  const isLoved = listState === 'loved' || listState === 'liked';
  const isSaved = listState === 'watch';

  const absX = Math.abs(dx);
  const swipeDir: 'left' | 'right' | null = flyDir ?? (absX > 14 ? (dx > 0 ? 'right' : 'left') : null);
  const swipeOpacity = flyDir ? 1 : Math.min(1, Math.max(0, (absX - 14) / (COMMIT_X - 14)));
  const cardTransform = flyDir
    ? `translate3d(${flyDir === 'right' ? '115%' : '-115%'}, 0px, 0px) rotate(${flyDir === 'right' ? '9deg' : '-9deg'})`
    : dx !== 0
      ? `translate3d(${dx}px, 0px, 0px) rotate(${Math.max(-9, Math.min(9, dx * 0.032)).toFixed(2)}deg)`
      : 'translate3d(0px, 0px, 0px) rotate(0deg)';
  const cardTransition =
    dx !== 0 && !flyDir ? 'none' : `transform ${FLY_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`;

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
        style={{ transform: cardTransform, transition: cardTransition }}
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

        {/* Centered 16:10 Cinema Clip Stage — widescreen film still dissolves straight into playing video with zero YouTube UI */}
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

        {/* Horizontal swipe indicator (Right = Loved Heart, Left = Hate) */}
        {swipeDir && swipeOpacity > 0.05 && (
          <div
            style={{ opacity: swipeOpacity }}
            className={`pointer-events-none absolute top-24 z-30 ${
              swipeDir === 'right' ? 'left-5 -rotate-6' : 'right-5 rotate-6'
            }`}
          >
            {swipeDir === 'right' ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-heart px-4 py-1.5 text-[14px] font-semibold tracking-[-0.01em] text-white">
                <IconHeart filled width={16} height={16} /> Loved
              </span>
            ) : (
              <span className="inline-flex items-center rounded-full bg-black/80 px-4 py-1.5 text-[14px] font-semibold tracking-[-0.01em] text-white">
                Hate
              </span>
            )}
          </div>
        )}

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

        {/* Compact Instagram Reels Bottom-Left Caption */}
        <div className="absolute bottom-4 left-4 right-[68px] z-20">
          <div className="flex items-center gap-2">
            <h2 className="truncate text-[18px] font-semibold leading-tight tracking-[-0.02em] text-white">
              {m.title}
            </h2>
            {avail?.pill && (avail.status === 'home' || avail.status === 'vpn') && (
              <button
                type="button"
                onClick={onDetails}
                className="shrink-0 rounded-full bg-white/95 px-2.5 py-0.5 text-[11px] font-medium text-[#111111]"
              >
                {avail.pill.replace(/^[●⇄]\s*/, '')}
              </button>
            )}
          </div>
          <p className="mt-1 truncate text-[13px] font-medium tabular-nums text-white/85">
            {metaBits}
          </p>
          <p className="mt-0.5 truncate text-[13px] text-white/70">{why}</p>
        </div>

        {/* Exact Instagram Reels Right Rail: Sound (when clip playing) · Heart (Loved) · Bookmark (Watch Later) · Info */}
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

          <button
            type="button"
            id={isCurrent ? 'btn-info' : undefined}
            onClick={onDetails}
            aria-label="Movie info"
            className="reels-icon-shadow flex h-11 w-11 items-center justify-center text-white transition-transform active:scale-90"
          >
            <IconInfo width={24} height={24} strokeWidth={1.8} />
          </button>
        </div>
      </div>
    </section>
  );
}

export const FeedCard = memo(FeedCardBase);
