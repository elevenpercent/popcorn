import type { ExplicitAction } from '../types';
import { IconBack, IconBookmark, IconClose, IconEye, IconHeart, IconThumb } from './Icons';

/**
 * Single-tap thumb dock paired with the SwipeDeck:
 * - Default (Unseen): [ ✕ Skip ] · [ Seen it ] · [ Save ]  (or swipe ← / ↑ / →)
 * - Seen It mode:     [ ← ] [ Hate ] · [ Like ] · [ Love ] (or swipe ← / ↑ / →)
 */
export function ActionDock({
  seenMode,
  disabled = false,
  onToggleSeen,
  onTrigger,
}: {
  seenMode: boolean;
  disabled?: boolean;
  onToggleSeen: (seen: boolean) => void;
  onTrigger: (a: ExplicitAction) => void;
}) {
  return (
    <div className="shrink-0 px-4 pb-3 pt-1.5">
      <div className="mb-2 flex items-center justify-center font-mono text-[11px] uppercase tracking-[0.13em] text-mute">
        {seenMode ? (
          <span className="text-paper">Seen it · ← Hate · ↑ Like · Love →</span>
        ) : (
          <span>← Skip · ↑ Loved · Save →</span>
        )}
      </div>

      {!seenMode ? (
        <div key="unseen" className="rise flex gap-2">
          <button
            type="button"
            id="btn-skip"
            disabled={disabled}
            className="btn flex-1"
            onClick={() => onTrigger('skip')}
          >
            <IconClose width={15} height={15} /> Skip
          </button>
          <button
            type="button"
            id="btn-seen"
            disabled={disabled}
            className="btn flex-1"
            onClick={() => onToggleSeen(true)}
          >
            <IconEye width={16} height={16} /> Seen it
          </button>
          <button
            type="button"
            id="btn-save"
            disabled={disabled}
            className="btn btn-solid flex-1"
            onClick={() => onTrigger('save')}
          >
            <IconBookmark width={15} height={15} /> Save
          </button>
        </div>
      ) : (
        <div key="seen" className="rise flex gap-2">
          <button
            type="button"
            id="btn-unseen"
            disabled={disabled}
            className="btn w-12 shrink-0 px-0"
            onClick={() => onToggleSeen(false)}
            aria-label="Back to unseen actions"
          >
            <IconBack width={18} height={18} />
          </button>
          <button
            type="button"
            id="btn-hate"
            disabled={disabled}
            className="btn flex-1"
            onClick={() => onTrigger('hate')}
          >
            <IconThumb down width={15} height={15} /> Hate
          </button>
          <button
            type="button"
            id="btn-like"
            disabled={disabled}
            className="btn flex-1"
            onClick={() => onTrigger('like')}
          >
            <IconThumb width={15} height={15} /> Like
          </button>
          <button
            type="button"
            id="btn-love"
            disabled={disabled}
            className="btn btn-solid flex-1"
            onClick={() => onTrigger('love')}
          >
            <IconHeart filled width={15} height={15} /> Love
          </button>
        </div>
      )}
    </div>
  );
}
