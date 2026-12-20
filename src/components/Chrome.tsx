import { IconHome, IconUser } from './Icons';

export type MainTab = 'home' | 'me';

/**
 * Clean light-grey bottom slider: Home (left) ↔ Me (right).
 */
export function BottomSlider({
  tab,
  onChange,
  savedCount = 0,
}: {
  tab: MainTab;
  onChange: (t: MainTab) => void;
  savedCount?: number;
}) {
  return (
    <nav
      className="shrink-0 border-t hairline bg-ink px-4 pt-2 pb-2"
      style={{ paddingBottom: 'calc(var(--sab) + 8px)' }}
      aria-label="Primary"
    >
      <div className="relative mx-auto grid h-11 max-w-[248px] grid-cols-2 rounded-full bg-surface p-1">
        <span
          aria-hidden="true"
          style={{
            transform: tab === 'home' ? 'translateX(0%)' : 'translateX(100%)',
          }}
          className="pointer-events-none absolute inset-y-1 left-1 w-[calc(50%-4px)] rounded-full bg-paper transition-transform duration-200 ease-out"
        />

        <button
          type="button"
          id="tab-home"
          onClick={() => onChange('home')}
          aria-current={tab === 'home' ? 'page' : undefined}
          className={`relative z-10 flex items-center justify-center gap-1.5 rounded-full text-[13px] font-medium tracking-[-0.01em] transition-colors ${
            tab === 'home' ? 'text-surface' : 'text-mute hover:text-paper'
          }`}
        >
          <IconHome width={16} height={16} strokeWidth={tab === 'home' ? 2 : 1.6} />
          <span>Home</span>
        </button>

        <button
          type="button"
          id="tab-me"
          onClick={() => onChange('me')}
          aria-current={tab === 'me' ? 'page' : undefined}
          className={`relative z-10 flex items-center justify-center gap-1.5 rounded-full text-[13px] font-medium tracking-[-0.01em] transition-colors ${
            tab === 'me' ? 'text-surface' : 'text-mute hover:text-paper'
          }`}
        >
          <IconUser width={16} height={16} strokeWidth={tab === 'me' ? 2 : 1.6} />
          <span>Me</span>
          {savedCount > 0 && (
            <span className={`text-[12px] tabular-nums ${tab === 'me' ? 'text-surface/75' : 'text-mute'}`}>
              {savedCount}
            </span>
          )}
        </button>
      </div>
    </nav>
  );
}
