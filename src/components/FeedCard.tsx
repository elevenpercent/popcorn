import { memo, useEffect, useState } from 'react';
import type { Candidate, ExplicitAction } from '../types';
import type { AvailabilityBadge } from '../engine/availability';
import { Poster } from './Poster';
import { metaLine } from './format';
import { IconBack, IconBookmark, IconEye, IconEyeOff, IconHeart, IconInfo, IconSkip, IconThumb } from './Icons';

const STAMP: Record<ExplicitAction, string> = {
  love: 'Loved',
  like: 'Liked',
  hate: 'Hated',
  save: 'Saved',
  skip: 'Skipped',
};

interface Props {
  c: Candidate;
  index: number;
  isCurrent: boolean;
  acted?: ExplicitAction;
  avail?: AvailabilityBadge;
  onAct: (a: ExplicitAction) => void;
  onDetails: () => void;
}

function FeedCardBase({ c, index, isCurrent, acted, avail, onAct, onDetails }: Props) {
  const m = c.movie;
  const why = c.aiReason ?? c.why;
  const highlightPill = avail?.status === 'home' || avail?.status === 'vpn';

  return (
    <section
      className="snap-card relative flex h-full flex-col"
      aria-label={`${m.title}, ${c.score}% match`}
      data-index={index}
    >
      {/* Poster — the only colour on screen */}
      <div className="relative flex min-h-0 flex-1 items-center justify-center px-4 pt-3" style={{ containerType: 'size' }}>
        <div className="relative" style={{ width: 'min(100cqw, calc(100cqh * 2 / 3))' }}>
          <Poster movie={m} eager={index < 3} className="w-full rounded-[6px]" />
          {acted && (
            <div className="fade absolute inset-0 flex items-center justify-center rounded-[6px] bg-ink/55">
              <span className="stamp border border-paper px-5 py-2 font-mono text-[13px] uppercase tracking-[0.26em] text-paper">
                {STAMP[acted]}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Metadata + right rail */}
      <div className="flex items-end gap-3 px-5 pt-3">
        <div className="min-w-0 flex-1">
          {avail?.pill && (
            <button
              type="button"
              onClick={onDetails}
              className={`mb-1.5 inline-block max-w-full truncate border px-2.5 py-1 font-mono text-[11px] uppercase tracking-[0.06em] transition-colors ${
                highlightPill
                  ? 'border-paper bg-paper text-ink'
                  : avail.status === 'addon_trap'
                    ? 'border-paper text-paper'
                    : 'hairline text-mute hover:border-mute hover:text-paper'
              }`}
            >
              {avail.pill}
            </button>
          )}
          <h2 className="truncate text-[21px] font-semibold leading-tight tracking-[-0.02em]">{m.title}</h2>
          <p className="mt-1 font-mono text-[12px] uppercase tracking-[0.08em] text-paper/90">{metaLine(m.year, m.runtime, c.score)}</p>
          <p className="mt-0.5 truncate font-mono text-[12px] text-mute">
            <span className="text-paper/60">{c.aiReason ? 'AI ↳ ' : '↳ '}</span>
            {why}
          </p>
        </div>
        <button
          onClick={onDetails}
          aria-label="Details"
          className="mb-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-full border hairline text-paper transition-colors hover:border-paper active:scale-95"
        >
          <IconInfo width={19} height={19} />
        </button>
      </div>

      <ActionDock acted={acted} isCurrent={isCurrent} onAct={onAct} resetKey={m.id} />
    </section>
  );
}

export const FeedCard = memo(FeedCardBase);

/** Two-step thumb-zone dock: Haven't Seen → Save/Skip · Seen It → Hate/Like/Love */
export function ActionDock({
  acted,
  isCurrent,
  onAct,
  resetKey,
}: {
  acted?: ExplicitAction;
  isCurrent: boolean;
  onAct: (a: ExplicitAction) => void;
  resetKey: number;
}) {
  const [stage, setStage] = useState<'root' | 'unseen' | 'seen'>('root');
  useEffect(() => setStage('root'), [resetKey]);

  return (
    <div className="px-4 pb-3 pt-3">
      {acted ? (
        <div className="flex h-12 items-center justify-center gap-2 font-mono text-[11px] uppercase tracking-[0.16em] text-mute">
          <span className="h-px w-6 bg-line" /> {STAMP[acted]} · scroll for next <span className="h-px w-6 bg-line" />
        </div>
      ) : stage === 'root' ? (
        <div key="root" className="rise grid grid-cols-2 gap-2">
          <button className="btn" onClick={() => setStage('unseen')} id={isCurrent ? 'btn-unseen' : undefined}>
            <IconEyeOff width={16} height={16} /> Haven&rsquo;t seen
          </button>
          <button className="btn btn-solid" onClick={() => setStage('seen')} id={isCurrent ? 'btn-seen' : undefined}>
            <IconEye width={16} height={16} /> Seen it
          </button>
        </div>
      ) : stage === 'unseen' ? (
        <div key="unseen" className="rise flex gap-2">
          <BackBtn onClick={() => setStage('root')} />
          <button className="btn flex-1" onClick={() => onAct('skip')} id={isCurrent ? 'btn-skip' : undefined}>
            <IconSkip width={16} height={16} /> Skip
          </button>
          <button className="btn btn-solid flex-1" onClick={() => onAct('save')} id={isCurrent ? 'btn-save' : undefined}>
            <IconBookmark width={16} height={16} /> Save
          </button>
        </div>
      ) : (
        <div key="seen" className="rise flex gap-2">
          <BackBtn onClick={() => setStage('root')} />
          <button className="btn flex-1" onClick={() => onAct('hate')} id={isCurrent ? 'btn-hate' : undefined}>
            <IconThumb down width={16} height={16} /> Hate
          </button>
          <button className="btn flex-1" onClick={() => onAct('like')} id={isCurrent ? 'btn-like' : undefined}>
            <IconThumb width={16} height={16} /> Like
          </button>
          <button className="btn btn-solid flex-1" onClick={() => onAct('love')} id={isCurrent ? 'btn-love' : undefined}>
            <IconHeart filled width={16} height={16} /> Love
          </button>
        </div>
      )}
    </div>
  );
}

const BackBtn = ({ onClick }: { onClick: () => void }) => (
  <button className="btn w-12 shrink-0 px-0" onClick={onClick} aria-label="Back">
    <IconBack width={18} height={18} />
  </button>
);
