import { IconHome, IconUser } from './Icons';

export type MainTab = 'home' | 'me';

/**
 * Bottom segmented slider: Home on the left, Me on the right.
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
      <div className="relative mx-auto grid h-11 max-w-[264px] grid-cols-2 rounded-full border hairline bg-ink p-1">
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
          className={`relative z-10 flex items-center justify-center gap-1.5 rounded-full font-mono text-[11px] font-medium uppercase tracking-[0.12em] transition-colors ${
            tab === 'home' ? 'text-ink' : 'text-mute hover:text-paper'
          }`}
        >
          <IconHome width={15} height={15} strokeWidth={tab === 'home' ? 1.9 : 1.5} />
          <span>Home</span>
        </button>

        <button
          type="button"
          id="tab-me"
          onClick={() => onChange('me')}
          aria-current={tab === 'me' ? 'page' : undefined}
          className={`relative z-10 flex items-center justify-center gap-1.5 rounded-full font-mono text-[11px] font-medium uppercase tracking-[0.12em] transition-colors ${
            tab === 'me' ? 'text-ink' : 'text-mute hover:text-paper'
          }`}
        >
          <IconUser width={15} height={15} strokeWidth={tab === 'me' ? 1.9 : 1.5} />
          <span>Me</span>
          {savedCount > 0 && (
            <span className={`font-mono text-[11px] tabular-nums ${tab === 'me' ? 'text-ink' : 'text-mute'}`}>
              ·{savedCount}
            </span>
          )}
        </button>
      </div>
    </nav>
  );
}
