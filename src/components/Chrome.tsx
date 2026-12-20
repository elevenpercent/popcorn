import { IconHome, IconUser } from './Icons';

export type MainTab = 'home' | 'me';

/**
 * Compact bottom navigation bar: Home (left) ↔ Me (right).
 * Hugs the bottom edge tightly with zero wasted blank space beneath the pill.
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
      className="shrink-0 border-t hairline bg-ink px-4 pt-1.5"
      style={{ paddingBottom: 'max(6px, env(safe-area-inset-bottom, 0px))' }}
      aria-label="Primary"
    >
      <div className="relative mx-auto grid h-10 max-w-[236px] grid-cols-2 rounded-full bg-surface p-0.5">
        <span
          aria-hidden="true"
          style={{
            transform: tab === 'home' ? 'translateX(0%)' : 'translateX(100%)',
          }}
          className="pointer-events-none absolute inset-y-0.5 left-0.5 w-[calc(50%-2px)] rounded-full bg-paper transition-transform duration-200 ease-out"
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
          <IconHome width={15} height={15} strokeWidth={tab === 'home' ? 2 : 1.6} />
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
          <IconUser width={15} height={15} strokeWidth={tab === 'me' ? 2 : 1.6} />
          <span>Me</span>
          {savedCount > 0 && (
            <span className={`text-[11px] tabular-nums ${tab === 'me' ? 'text-surface/75' : 'text-mute'}`}>
              {savedCount}
            </span>
          )}
        </button>
      </div>
    </nav>
  );
}
