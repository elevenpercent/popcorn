import { memo, useEffect, useRef, useState } from 'react';
import type { Candidate, ListName } from '../types';
import type { AvailabilityBadge } from '../engine/availability';
import { posterUrl } from '../api/tmdb';
import { metaLine } from './format';
import { IconHeart, IconInfo, IconVolume, IconVolumeOff } from './Icons';

export type HeartIntent = 'like' | 'love' | 'clear';

interface FeedCardProps {
  c: Candidate;
  index: number;
  isCurrent: boolean;
  feedActive: boolean;
  detailsOpen: boolean;
  listState?: ListName;
  avail?: AvailabilityBadge;
  onSwipeHate: () => void;
  onSwipeSeeLater: () => void;
  onHeart: (intent: HeartIntent) => void;
  onDetails: () => void;
}

const COMMIT_X = 74;
const FLICK_VX = 0.48;
const FLY_MS = 180;
const CLIP_DWELL_MS = 1000;

function FeedCardBase({
  c,
  index,
  isCurrent,
  feedActive,
  detailsOpen,
  listState,
  avail,
  onSwipeHate,
  onSwipeSeeLater,
  onHeart,
  onDetails,
}: FeedCardProps) {
  const m = c.movie;
  const why = c.aiReason ?? c.why;
  const highlightPill = avail?.status === 'home' || avail?.status === 'vpn';
  const posterSrc = posterUrl(m.posterPath, 'w780');
  const videoKey = m.clipKey ?? m.trailerKey ?? null;
  const startSec = m.clipKind === 'clip' ? 0 : 12;

  const [dx, setDx] = useState(0);
  const [flyDir, setFlyDir] = useState<'left' | 'right' | null>(null);
  const [flashStamp, setFlashStamp] = useState<string | null>(null);
  const [posterFailed, setPosterFailed] = useState(false);
  const [posterLoaded, setPosterLoaded] = useState(false);

  const [clipMounted, setClipMounted] = useState(false);
  const [clipReady, setClipReady] = useState(false);
  const [muted, setMuted] = useState(true);
  const iframeRef = useRef<HTMLIFrameElement>(null);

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
  const lastTapRef = useRef<number>(0);
  const flashTimer = useRef<number | null>(null);
  const flyTimer = useRef<number | null>(null);

  useEffect(() => {
    setDx(0);
    setFlyDir(null);
    setFlashStamp(null);
    setPosterFailed(false);
    setPosterLoaded(false);
    setClipMounted(false);
    setClipReady(false);
    setMuted(true);
    return () => {
      if (flashTimer.current) window.clearTimeout(flashTimer.current);
      if (flyTimer.current) window.clearTimeout(flyTimer.current);
    };
  }, [m.id]);

  // Reset horizontal offset if an action was undone back to neutral
  useEffect(() => {
    if (listState !== 'hated' && listState !== 'watch') {
      setFlyDir(null);
      setDx(0);
    }
  }, [listState]);

  // 1-second dwell auto-play clip on the active visible card
  const canPlayClip = isCurrent && feedActive && !detailsOpen && !flyDir && !!videoKey;
  useEffect(() => {
    if (!canPlayClip) {
      setClipMounted(false);
      setClipReady(false);
      setMuted(true);
      return;
    }
    const reduced = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;

    const timer = window.setTimeout(() => {
      setClipMounted(true);
    }, CLIP_DWELL_MS);
    return () => window.clearTimeout(timer);
  }, [canPlayClip, videoKey]);

  const toggleMute = () => {
    const nextMuted = !muted;
    setMuted(nextMuted);
    try {
      iframeRef.current?.contentWindow?.postMessage(
        JSON.stringify({ event: 'command', func: nextMuted ? 'mute' : 'unMute', args: '' }),
        '*',
      );
    } catch {
      // ignore cross-origin postMessage errors
    }
  };

  const showFlash = (text: string) => {
    setFlashStamp(text);
    if (flashTimer.current) window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setFlashStamp(null), 820);
  };

  const commitHorizontal = (dir: 'left' | 'right') => {
    setClipMounted(false);
    setClipReady(false);
    const reduced = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const fire = () => {
      setFlyDir(null);
      setDx(0);
      if (dir === 'right') onSwipeSeeLater();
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
          // synthetic pointer event fallback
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

    // Double-tap on full-bleed banner → Love (+3)
    if (p.axis === 'pending' && dist < 8 && elapsed < 360) {
      const now = performance.now();
      if (now - lastTapRef.current < 290) {
        lastTapRef.current = 0;
        onHeart('love');
        showFlash('Loved');
      } else {
        lastTapRef.current = now;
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

  const isLiked = listState === 'liked';
  const isLoved = listState === 'loved';

  const handleHeartClick = () => {
    if (!isLiked && !isLoved) {
      onHeart('like');
      showFlash('Liked');
    } else if (isLiked) {
      onHeart('love');
      showFlash('Loved');
    } else {
      onHeart('clear');
      setFlashStamp(null);
    }
  };

  const absX = Math.abs(dx);
  const swipeDir: 'left' | 'right' | null = flyDir ?? (absX > 16 ? (dx > 0 ? 'right' : 'left') : null);
  const swipeOpacity = flyDir ? 1 : Math.min(1, Math.max(0, (absX - 16) / (COMMIT_X - 16)));
  const cardTransform = flyDir
    ? `translate3d(${flyDir === 'right' ? '115%' : '-115%'}, 0px, 0px) rotate(${flyDir === 'right' ? '10deg' : '-10deg'})`
    : dx !== 0
      ? `translate3d(${dx}px, 0px, 0px) rotate(${Math.max(-10, Math.min(10, dx * 0.035)).toFixed(2)}deg)`
      : 'translate3d(0px, 0px, 0px) rotate(0deg)';
  const cardTransition =
    dx !== 0 && !flyDir ? 'none' : `transform ${FLY_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`;

  const restingBadge = listState === 'watch' ? 'See Later' : listState === 'hated' ? 'Hated' : null;
  const clipSrc =
    clipMounted && videoKey
      ? `https://www.youtube-nocookie.com/embed/${videoKey}?autoplay=1&mute=1&controls=0&rel=0&modestbranding=1&playsinline=1&loop=1&playlist=${videoKey}&start=${startSec}&enablejsapi=1`
      : null;

  return (
    <section
      className="snap-card relative h-full w-full select-none overflow-hidden bg-ink"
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
        style={{ transform: cardTransform, transition: cardTransition, containerType: 'size' }}
        className="relative h-full w-full overflow-hidden bg-ink"
      >
        {/* Full-bleed edge-to-edge poster backdrop (sole color on screen) */}
        <div className="absolute inset-0 overflow-hidden bg-ink">
          {(!posterSrc || posterFailed || !posterLoaded) && (
            <div className="grain absolute inset-0 flex flex-col justify-center px-8 text-center">
              <span className="font-mono text-[12px] tracking-[0.18em] text-mute">{m.year || '—'}</span>
              <span className="mt-2 text-balance text-[30px] font-semibold leading-tight tracking-[-0.02em] text-paper">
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
                posterLoaded ? 'opacity-100' : 'opacity-0'
              }`}
            />
          )}

          {/* Auto-playing movie clip after 1s dwell — cover-scaled over full vertical frame */}
          {clipSrc && (
            <iframe
              ref={iframeRef}
              src={clipSrc}
              title={`${m.title} clip`}
              allow="autoplay; encrypted-media; picture-in-picture"
              tabIndex={-1}
              aria-hidden="true"
              onLoad={() => setClipReady(true)}
              style={{
                width: 'max(100cqw, calc(100cqh * 16 / 9))',
                height: 'max(100cqh, calc(100cqw * 9 / 16))',
              }}
              className={`pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 border-0 transition-opacity duration-500 ${
                clipReady ? 'opacity-100' : 'opacity-0'
              }`}
            />
          )}
        </div>

        {/* Horizontal swipe stamp */}
        {swipeDir && swipeOpacity > 0.04 && (
          <div
            style={{ opacity: swipeOpacity }}
            className={`pointer-events-none absolute top-28 z-30 ${
              swipeDir === 'right' ? 'left-4 -rotate-6' : 'right-4 rotate-6'
            }`}
          >
            <span
              className={`inline-block border-2 border-paper px-4 py-1.5 font-mono text-[13px] font-semibold uppercase tracking-[0.2em] ${
                swipeDir === 'right' ? 'bg-paper text-ink' : 'bg-ink text-paper'
              }`}
            >
              {swipeDir === 'right' ? 'See Later →' : '← Hate'}
            </span>
          </div>
        )}

        {/* Transient center stamp (Liked / Loved / See Later / Hated) */}
        {!swipeDir && (flashStamp || restingBadge) && (
          <div className="fade pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-ink/45">
            <span className="stamp border border-paper bg-ink px-5 py-2 font-mono text-[13px] uppercase tracking-[0.24em] text-paper">
              {flashStamp ?? restingBadge}
            </span>
          </div>
        )}

        {/* Floating Reels-style Bottom-Left Movie Info Overlay (flat matte black plate, zero gradients) */}
        <div className="absolute bottom-3.5 left-3 right-[72px] z-20">
          <div className="rounded-[12px] border hairline bg-ink/85 px-3.5 py-2.5">
            {avail?.pill && (
              <button
                type="button"
                onClick={onDetails}
                className={`mb-1.5 inline-block max-w-full truncate border px-2.5 py-0.5 font-mono text-[11px] uppercase tracking-[0.06em] transition-colors ${
                  highlightPill
                    ? 'border-paper bg-paper text-ink'
                    : avail.status === 'addon_trap'
                      ? 'border-paper text-paper'
                      : 'hairline text-mute hover:border-paper hover:text-paper'
                }`}
              >
                {avail.pill}
              </button>
            )}
            <h2 className="truncate text-[19px] font-semibold leading-tight tracking-[-0.02em] text-paper">
              {m.title}
            </h2>
            <p className="mt-0.5 font-mono text-[12px] uppercase tracking-[0.08em] text-paper">
              {metaLine(m.year, m.runtime, c.score)}
            </p>
            <p className="mt-0.5 truncate font-mono text-[12px] text-mute">
              <span className="text-paper">{c.aiReason ? 'AI ↳ ' : '↳ '}</span>
              {why}
            </p>
            <div className="mt-1.5 flex items-center justify-between gap-2 font-mono text-[11px] uppercase tracking-[0.08em] text-mute">
              <span className="truncate">← Hate · Scroll · See Later →</span>
              {clipMounted && (
                <span className="shrink-0 text-paper">● {m.clipKind === 'clip' ? 'Clip' : 'Preview'}</span>
              )}
            </div>
          </div>
        </div>

        {/* Floating Reels-style Right Rail: Sound (when clip active) + Heart + Info */}
        <div className="absolute bottom-4 right-2.5 z-20 flex flex-col items-center gap-3">
          {clipMounted && (
            <button
              type="button"
              id={isCurrent ? 'btn-sound' : undefined}
              onClick={toggleMute}
              aria-label={muted ? 'Unmute clip' : 'Mute clip'}
              className="group flex flex-col items-center gap-1"
            >
              <span
                className={`flex h-11 w-11 items-center justify-center rounded-full border transition-colors group-active:scale-95 ${
                  muted ? 'hairline bg-ink/85 text-paper group-hover:border-paper' : 'border-paper bg-paper text-ink'
                }`}
              >
                {muted ? <IconVolumeOff width={18} height={18} /> : <IconVolume width={18} height={18} />}
              </span>
              <span className="rounded-full bg-ink/85 px-2 py-0.5 font-mono text-[11px] uppercase tracking-[0.06em] text-paper">
                {muted ? 'Muted' : 'Sound'}
              </span>
            </button>
          )}

          <button
            type="button"
            id={isCurrent ? 'btn-heart' : undefined}
            onClick={handleHeartClick}
            aria-label={isLoved ? 'Loved (tap to clear)' : isLiked ? 'Liked (tap again for Love)' : 'Like'}
            className="group flex flex-col items-center gap-1"
          >
            <span
              className={`flex h-11 w-11 items-center justify-center rounded-full border transition-colors group-active:scale-95 ${
                isLoved
                  ? 'border-paper bg-paper text-ink'
                  : isLiked
                    ? 'border-paper bg-ink/90 text-paper'
                    : 'hairline bg-ink/85 text-paper group-hover:border-paper'
              }`}
            >
              <IconHeart filled={isLiked || isLoved} width={19} height={19} />
            </span>
            <span className="rounded-full bg-ink/85 px-2 py-0.5 font-mono text-[11px] uppercase tracking-[0.06em] text-paper">
              {isLoved ? 'Loved' : isLiked ? 'Liked' : 'Like'}
            </span>
          </button>

          <button
            type="button"
            id={isCurrent ? 'btn-info' : undefined}
            onClick={onDetails}
            aria-label="Movie info"
            className="group flex flex-col items-center gap-1"
          >
            <span className="flex h-11 w-11 items-center justify-center rounded-full border hairline bg-ink/85 text-paper transition-colors group-hover:border-paper group-active:scale-95">
              <IconInfo width={19} height={19} />
            </span>
            <span className="rounded-full bg-ink/85 px-2 py-0.5 font-mono text-[11px] uppercase tracking-[0.06em] text-paper">
              Info
            </span>
          </button>
        </div>
      </div>
    </section>
  );
}

export const FeedCard = memo(FeedCardBase);
