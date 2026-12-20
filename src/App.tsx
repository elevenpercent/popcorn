import { useEffect, useRef, useState } from 'react';
import { useApp } from './state/AppContext';
import { hasActiveProviderFilter } from './engine/availability';
import { BottomSlider, type MainTab } from './components/Chrome';
import { IconBack } from './components/Icons';
import { KeysDrawer } from './components/KeysDrawer';
import { StreamSetupSheet } from './components/StreamSetupSheet';
import { SearchSheet } from './components/SearchSheet';
import { Feed } from './views/Feed';
import { Taste } from './views/Taste';
import { Room } from './views/Room';

export default function App() {
  const { ready, settings, moviesIn } = useApp();
  const [tab, setTab] = useState<MainTab>('home');
  const [roomOpen, setRoomOpen] = useState(false);
  const [keysOpen, setKeysOpen] = useState(false);
  const [streamOpen, setStreamOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const didAutoPrompt = useRef(false);

  // First-run onboarding: ask Country, VPN, and Exact Providers (or "Don't worry")
  useEffect(() => {
    if (!ready || didAutoPrompt.current) return;
    didAutoPrompt.current = true;
    if (!settings.streaming.setupComplete) {
      setStreamOpen(true);
    }
  }, [ready, settings.streaming.setupComplete]);

  const s = settings.streaming;
  const appCount = s.services.length + s.customProviders.length;
  const streamLabel = `${s.country}${s.vpnEnabled ? '+VPN' : ''} · ${
    hasActiveProviderFilter(s) ? `${appCount}` : 'ANY'
  }`;

  const savedCount = moviesIn('watch').length;

  return (
    <div
      className="mx-auto flex h-[100dvh] w-full max-w-md flex-col overflow-hidden bg-ink text-paper md:border-x md:hairline"
      style={{ paddingTop: 'var(--sat)' }}
    >
      <main className="relative min-h-0 flex-1 overflow-hidden">
        <div className={tab === 'home' ? 'h-full' : 'hidden'}>
          <Feed
            active={tab === 'home'}
            onSearch={() => setSearchOpen(true)}
            onOpenMeSetup={(target) => {
              if (target === 'stream') setStreamOpen(true);
              else setKeysOpen(true);
            }}
          />
        </div>

        {tab === 'me' && !roomOpen && (
          <Taste
            streamLabel={streamLabel}
            onStream={() => setStreamOpen(true)}
            onKeys={() => setKeysOpen(true)}
            onOpenRoom={() => setRoomOpen(true)}
          />
        )}

        <div className={tab === 'me' && roomOpen ? 'flex h-full flex-col' : 'hidden'}>
          <header className="flex h-[52px] shrink-0 items-center justify-between border-b hairline bg-ink px-4">
            <button
              type="button"
              id="room-back-me"
              onClick={() => setRoomOpen(false)}
              className="-ml-2 flex h-9 items-center gap-1 rounded-full px-2 font-mono text-[11px] uppercase tracking-[0.1em] text-paper transition-colors hover:text-mute"
            >
              <IconBack width={16} height={16} />
              <span>Me</span>
            </button>
            <h1 className="font-mono text-[12px] font-medium uppercase tracking-[0.22em] text-paper">Group Room</h1>
            <span className="w-12" aria-hidden="true" />
          </header>
          <div className="min-h-0 flex-1">
            <Room
              onKeys={() => setKeysOpen(true)}
              onStream={() => setStreamOpen(true)}
              streamLabel={streamLabel}
            />
          </div>
        </div>
      </main>

      <BottomSlider
        tab={tab}
        savedCount={savedCount}
        onChange={(next) => {
          setTab(next);
          if (next === 'me' && tab === 'me' && roomOpen) {
            setRoomOpen(false);
          }
        }}
      />

      <KeysDrawer open={keysOpen} onClose={() => setKeysOpen(false)} onOpenStream={() => setStreamOpen(true)} />
      <StreamSetupSheet open={streamOpen} onClose={() => setStreamOpen(false)} />
      <SearchSheet open={searchOpen} onClose={() => setSearchOpen(false)} />
    </div>
  );
}
