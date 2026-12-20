import type { ReactNode } from 'react';
import { IconFeed, IconGlobe, IconKey, IconLists, IconRoom, IconSearch } from './Icons';

export type Tab = 'feed' | 'taste' | 'room';

interface TopBarProps {
  title?: ReactNode;
  children?: ReactNode;
  onKeys: () => void;
  onStream?: () => void;
  streamLabel?: string;
  onSearch?: () => void;
}

export function TopBar({ title, children, onKeys, onStream, streamLabel, onSearch }: TopBarProps) {
  return (
    <header className="z-20 flex h-[54px] shrink-0 items-center gap-2 border-b hairline bg-ink px-4">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        {title ?? <Wordmark />}
        {children}
      </div>
      <div className="-mr-1.5 flex shrink-0 items-center gap-0.5">
        {onStream && (
          <button
            id="stream-pill"
            onClick={onStream}
            aria-label="Country, VPN and streaming providers"
            className="flex h-9 shrink-0 items-center gap-1.5 rounded-full border hairline px-3 font-mono text-[11px] uppercase tracking-[0.08em] text-paper transition-colors hover:border-paper active:scale-95"
          >
            <IconGlobe width={13} height={13} />
            <span>{streamLabel ?? 'US'}</span>
          </button>
        )}
        {onSearch && (
          <button
            id="search-button"
            onClick={onSearch}
            aria-label="Search movies"
            className="flex h-10 w-10 items-center justify-center rounded-full border border-transparent text-paper transition-colors hover:border-line active:scale-95"
          >
            <IconSearch width={18} height={18} />
          </button>
        )}
        <button
          id="keys-button"
          onClick={onKeys}
          aria-label="API keys and settings"
          className="flex h-10 w-10 items-center justify-center rounded-full border border-transparent text-paper transition-colors hover:border-line active:scale-95"
        >
          <IconKey width={19} height={19} />
        </button>
      </div>
    </header>
  );
}

export const Wordmark = () => (
  <h1 className="font-mono text-[12px] font-medium tracking-[0.26em] text-paper">POPCORN</h1>
);

const TABS: { id: Tab; label: string; Icon: typeof IconFeed }[] = [
  { id: 'feed', label: 'Feed', Icon: IconFeed },
  { id: 'taste', label: 'Taste', Icon: IconLists },
  { id: 'room', label: 'Room', Icon: IconRoom },
];

export function TabBar({ tab, onChange }: { tab: Tab; onChange: (t: Tab) => void }) {
  return (
    <nav className="shrink-0 border-t hairline bg-ink" style={{ paddingBottom: 'var(--sab)' }} aria-label="Primary">
      <div className="mx-auto grid h-[var(--tabbar-h)] max-w-md grid-cols-3">
        {TABS.map(({ id, label, Icon }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              id={`tab-${id}`}
              onClick={() => onChange(id)}
              aria-current={active ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center gap-1 transition-colors ${active ? 'text-paper' : 'text-mute hover:text-paper'}`}
            >
              <span className={`absolute top-0 h-px w-8 transition-opacity ${active ? 'bg-paper opacity-100' : 'opacity-0'}`} />
              <Icon width={20} height={20} strokeWidth={active ? 1.8 : 1.5} />
              <span className="font-mono text-[11px] uppercase tracking-[0.08em]">{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
