import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { Candidate } from '../types';
import type { AvailabilityBadge } from '../engine/availability';
import { Poster } from './Poster';
import { metaLine } from './format';
import { IconInfo } from './Icons';

export type SwipeDirection = 'left' | 'right' | 'up';

export interface SwipeLabels {
  left: string;
  right: string;
  up?: string;
}

export interface SwipeDeckHandle {
  fly: (dir: SwipeDirection, customLabel?: string) => void;
}

export interface DeckItem {
  candidate: Candidate;
  avail?: AvailabilityBadge;
}

interface SwipeDeckProps {
  current: DeckItem;
  next?: DeckItem | null;
  labels: SwipeLabels;
  allowUp?: boolean;
  modeBanner?: string | null;
  onSwipe: (dir: SwipeDirection) => void;
  onDetails: (c: Candidate) => void;
}

const COMMIT_X = 78;
const COMMIT_UP = 88;
const FLICK_VX = 0.48;
const FLICK_VY = -0.5;
const FLY_MS = 190;

interface DragState {
  movieId: number;
  dx: number;
  dy: number;
}

interface FlyState {
  movieId: number;
  dir: SwipeDirection;
  label: string;
  fromX: number;
  fromY: number;
}

function previewGesture(
  dx: number,
  dy: number,
  allowUp: boolean,
): { dir: SwipeDirection | null; progress: number; committed: boolean } {
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);

  if (allowUp && dy < -20 && absY > absX * 1.18) {
    const progress = Math.min(1, Math.max(0, (-dy - 18) / (COMMIT_UP - 18)));
    return { dir: 'up', progress, committed: dy <= -COMMIT_UP };
  }
  if (absX > 16) {
    const dir: SwipeDirection = dx > 0 ? 'right' : 'left';
    const progress = Math.min(1, Math.max(0, (absX - 16) / (COMMIT_X - 16)));
    return { dir, progress, committed: absX >= COMMIT_X };
  }
  return { dir: null, progress: 0, committed: false };
}

export const SwipeDeck = forwardRef<SwipeDeckHandle, SwipeDeckProps>(function SwipeDeck(
  { current, next, labels, allowUp = false, modeBanner = null, onSwipe, onDetails },
  ref,
) {
  const curId = current.candidate.movie.id;
  const [drag, setDrag] = useState<DragState | null>(null);
  const [flying, setFlying] = useState<FlyState | null>(null);

  const ptr = useRef<{
    id: number;
    startX: number;
    startY: number;
    startT: number;
    lastX: number;
    lastY: number;
    lastT: number;
    vx: number;
    vy: number;
    crossed: boolean;
  } | null>(null);
  const flyTimer = useRef<number | null>(null);
  const liveCallbacks = useRef({ onSwipe, onDetails, labels, current });
  liveCallbacks.current = { onSwipe, onDetails, labels, current };

  useEffect(() => {
    return () => {
      if (flyTimer.current) window.clearTimeout(flyTimer.current);
    };
  }, []);

  useEffect(() => {
    setDrag(null);
    setFlying(null);
  }, [curId]);

  const commitFly = useCallback((dir: SwipeDirection, fromX = 0, fromY = 0, customLabel?: string) => {
    const { labels: L, current: cur, onSwipe: fire } = liveCallbacks.current;
    const movieId = cur.candidate.movie.id;
    if (flyTimer.current) window.clearTimeout(flyTimer.current);

    const reduced = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      setDrag(null);
      setFlying(null);
      fire(dir);
      return;
    }

    const label = customLabel ?? (dir === 'right' ? L.right : dir === 'left' ? L.left : (L.up ?? L.right));
    setDrag(null);
    setFlying({ movieId, dir, label, fromX, fromY });
    flyTimer.current = window.setTimeout(() => {
      flyTimer.current = null;
      setFlying(null);
      fire(dir);
    }, FLY_MS);
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      fly: (dir: SwipeDirection, customLabel?: string) => {
        if (flying?.movieId === liveCallbacks.current.current.candidate.movie.id) return;
        commitFly(dir, 0, 0, customLabel);
      },
    }),
    [commitFly, flying],
  );

  const activeDrag = drag?.movieId === curId ? drag : null;
  const activeFly = flying?.movieId === curId ? flying : null;

  const gesture = activeFly
    ? { dir: activeFly.dir, progress: 1, committed: true }
    : activeDrag
      ? previewGesture(activeDrag.dx, activeDrag.dy, allowUp)
      : { dir: null, progress: 0, committed: false };

  const onPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (activeFly) return;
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
      lastY: e.clientY,
      lastT: now,
      vx: 0,
      vy: 0,
      crossed: false,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore synthetic events without active pointer id
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const p = ptr.current;
    if (!p || p.id !== e.pointerId || activeFly) return;

    const now = performance.now();
    const dt = Math.max(1, now - p.lastT);
    const instVx = (e.clientX - p.lastX) / dt;
    const instVy = (e.clientY - p.lastY) / dt;
    p.vx = p.vx * 0.45 + instVx * 0.55;
    p.vy = p.vy * 0.45 + instVy * 0.55;
    p.lastX = e.clientX;
    p.lastY = e.clientY;
    p.lastT = now;

    const dx = e.clientX - p.startX;
    const dy = e.clientY - p.startY;
    const g = previewGesture(dx, dy, allowUp);
    if (g.committed && !p.crossed) {
      p.crossed = true;
    } else if (!g.committed && p.crossed) {
      p.crossed = false;
    }
    setDrag({ movieId: curId, dx, dy });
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
    if (cancelled || activeFly) {
      setDrag(null);
      return;
    }

    const dx = e.clientX - p.startX;
    const dy = e.clientY - p.startY;
    const dist = Math.hypot(dx, dy);
    const elapsed = performance.now() - p.startT;

    // Clean tap on poster or card body → open Details sheet
    if (dist < 8 && elapsed < 420) {
      setDrag(null);
      liveCallbacks.current.onDetails(liveCallbacks.current.current.candidate);
      return;
    }

    const absX = Math.abs(dx);
    const absY = Math.abs(dy);

    if (allowUp && dy < 0 && absY > absX * 1.15 && (dy <= -COMMIT_UP || (dy <= -38 && p.vy <= FLICK_VY))) {
      commitFly('up', dx, dy);
      return;
    }

    if (absX >= COMMIT_X || (absX >= 34 && Math.abs(p.vx) >= FLICK_VX && Math.sign(p.vx) === Math.sign(dx))) {
      commitFly(dx > 0 ? 'right' : 'left', dx, dy);
      return;
    }

    setDrag(null);
  };

  const cleanNext = next && next.candidate.movie.id !== curId ? next : null;
  const cards: Array<{ item: DeckItem; isTop: boolean }> = cleanNext
    ? [
        { item: cleanNext, isTop: false },
        { item: current, isTop: true },
      ]
    : [{ item: current, isTop: true }];

  const underlayProgress = activeFly ? 1 : gesture.progress;

  return (
    <div className="relative mx-4 my-1.5 min-h-0 flex-1 select-none" data-swipe-deck>
      {cards.map(({ item, isTop }) => {
        const c = item.candidate;
        const m = c.movie;
        const avail = item.avail;
        const why = c.aiReason ?? c.why;
        const highlightPill = avail?.status === 'home' || avail?.status === 'vpn';

        let transform = 'translate3d(0px, 0px, 0px) rotate(0deg) scale(1)';
        let transition = 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease, border-color 140ms ease';
        let opacity = 1;

        if (!isTop) {
          const s = 0.955 + 0.045 * underlayProgress;
          const y = Math.round((1 - underlayProgress) * 8);
          transform = `translate3d(0px, ${y}px, 0px) scale(${s.toFixed(4)})`;
          opacity = 0.45 + 0.55 * underlayProgress;
          transition = activeDrag
            ? 'none'
            : 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease';
        } else if (activeFly) {
          if (activeFly.dir === 'right') {
            transform = `translate3d(128%, ${Math.round(activeFly.fromY * 0.35)}px, 0px) rotate(15deg)`;
          } else if (activeFly.dir === 'left') {
            transform = `translate3d(-128%, ${Math.round(activeFly.fromY * 0.35)}px, 0px) rotate(-15deg)`;
          } else {
            transform = `translate3d(${Math.round(activeFly.fromX * 0.25)}px, -125%, 0px) rotate(0deg)`;
          }
          transition = `transform ${FLY_MS}ms cubic-bezier(0.22, 1, 0.36, 1), opacity ${FLY_MS}ms ease`;
        } else if (activeDrag) {
          const rot = Math.max(-16, Math.min(16, activeDrag.dx * 0.045));
          transform = `translate3d(${activeDrag.dx}px, ${activeDrag.dy}px, 0px) rotate(${rot.toFixed(2)}deg)`;
          transition = 'none';
        }

        const stampLabel = isTop
          ? activeFly
            ? activeFly.label
            : gesture.dir === 'right'
              ? labels.right
              : gesture.dir === 'left'
                ? labels.left
                : gesture.dir === 'up'
                  ? (labels.up ?? '')
                  : ''
          : '';
        const stampOpacity = isTop ? (activeFly ? 1 : gesture.progress) : 0;
        const activeBorder = isTop && gesture.committed ? 'border-paper' : 'hairline';

        return (
          <article
            key={m.id}
            data-card-id={m.id}
            data-top={isTop ? 'true' : undefined}
            aria-label={isTop ? `${m.title}, ${c.score}% match` : undefined}
            aria-hidden={!isTop || undefined}
            onPointerDown={isTop ? onPointerDown : undefined}
            onPointerMove={isTop ? onPointerMove : undefined}
            onPointerUp={isTop ? (e) => finishPointer(e, false) : undefined}
            onPointerCancel={isTop ? (e) => finishPointer(e, true) : undefined}
            style={{
              transform,
              transition,
              opacity,
              touchAction: isTop ? 'none' : 'auto',
              willChange: isTop ? 'transform' : undefined,
            }}
            className={`absolute inset-0 flex flex-col overflow-hidden rounded-[20px] border bg-surface ${activeBorder} ${
              isTop ? 'z-10 cursor-grab active:cursor-grabbing' : 'pointer-events-none z-0'
            }`}
          >
            {/* Poster stage — sole color on screen */}
            <div
              className="relative flex min-h-0 flex-1 items-center justify-center px-3 pt-3 pb-2"
              style={{ containerType: 'size' }}
            >
              <div className="relative" style={{ width: 'min(100cqw, calc(100cqh * 2 / 3))' }}>
                <Poster movie={m} eager className="w-full rounded-[12px]" />

                {isTop && modeBanner && stampOpacity < 0.2 && (
                  <div className="pointer-events-none absolute inset-x-2 top-2.5 flex justify-center">
                    <span className="rounded-full bg-paper px-3 py-1 text-[11px] font-semibold tracking-[0.04em] text-surface">
                      {modeBanner}
                    </span>
                  </div>
                )}

                {isTop && stampLabel && stampOpacity > 0.04 && (
                  <div
                    style={{ opacity: stampOpacity }}
                    className={`pointer-events-none absolute z-20 ${
                      gesture.dir === 'right'
                        ? 'left-3 top-3.5 -rotate-6'
                        : gesture.dir === 'left'
                          ? 'right-3 top-3.5 rotate-6'
                          : 'bottom-3.5 left-1/2 -translate-x-1/2'
                    }`}
                  >
                    <span
                      className={`inline-block rounded-full border-2 border-paper px-4 py-1.5 text-[13px] font-semibold tracking-[0.08em] ${
                        gesture.dir === 'left' ? 'bg-surface text-paper' : 'bg-paper text-surface'
                      }`}
                    >
                      {stampLabel}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Crisp card metadata footer */}
            <div className="flex shrink-0 items-end gap-3 border-t hairline px-4 py-3">
              <div className="min-w-0 flex-1">
                {avail?.pill && (
                  <button
                    type="button"
                    tabIndex={isTop ? 0 : -1}
                    onClick={() => onDetails(c)}
                    className={`mb-1.5 inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      highlightPill
                        ? 'bg-paper text-surface'
                        : 'bg-ink text-paper hover:bg-ink/80'
                    }`}
                  >
                    {avail.logoUrl && (
                      <img
                        src={avail.logoUrl}
                        alt=""
                        className="h-3.5 w-3.5 shrink-0 rounded-[3px] object-cover"
                      />
                    )}
                    <span className="truncate">{avail.pill.replace(/^[●⇄]\s*/, '')}</span>
                  </button>
                )}
                <h2 className="truncate text-[19px] font-semibold leading-tight tracking-[-0.02em] text-paper">
                  {m.title}
                </h2>
                <p className="mt-1 text-[12px] font-medium tabular-nums text-mute">
                  {metaLine(m.year, m.runtime, c.score)}
                </p>
                <p className="mt-0.5 truncate text-[12px] text-mute">{why}</p>
              </div>
              <button
                type="button"
                tabIndex={isTop ? 0 : -1}
                onClick={() => onDetails(c)}
                aria-label="Details"
                className="mb-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-ink text-paper transition-colors hover:bg-paper hover:text-surface active:scale-95"
              >
                <IconInfo width={18} height={18} />
              </button>
            </div>
          </article>
        );
      })}
    </div>
  );
});
