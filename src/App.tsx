import { useEffect, useRef, useState } from 'react';
import { useApp } from './state/AppContext';
import { hasActiveProviderFilter } from './engine/availability';
import { TabBar, TopBar, Wordmark, type Tab } from './components/Chrome';
import { KeysDrawer } from './components/KeysDrawer';
import { StreamSetupSheet } from './components/StreamSetupSheet';
import { SearchSheet } from './components/SearchSheet';
import { Feed } from './views/Feed';
import { Taste } from './views/Taste';
import { Room } from './views/Room';

export default function App() {
  const { ready, settings } = useApp();
  const [tab, setTab] = useState<Tab>('feed');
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

  const topTitle =
    tab === 'feed' ? (
      <Wordmark />
    ) : (
      <h1 className="font-mono text-[12px] font-medium uppercase tracking-[0.22em] text-paper">
        {tab === 'taste' ? 'Taste & Lists' : 'Group Room'}
      </h1>
    );

  return (
    <div
      className="mx-auto flex h-[100dvh] w-full max-w-md flex-col overflow-hidden bg-ink text-paper md:border-x md:hairline"
      style={{ paddingTop: 'var(--sat)' }}
    >
      <TopBar
        title={topTitle}
        onKeys={() => setKeysOpen(true)}
        onStream={() => setStreamOpen(true)}
        streamLabel={streamLabel}
        onSearch={() => setSearchOpen(true)}
      />
      <main className="relative min-h-0 flex-1 overflow-hidden">
        <div className={tab === 'feed' ? 'h-full' : 'hidden'}>
          <Feed
            active={tab === 'feed'}
            onKeys={() => setKeysOpen(true)}
            onStream={() => setStreamOpen(true)}
          />
        </div>
        {tab === 'taste' && <Taste />}
        <div className={tab === 'room' ? 'h-full' : 'hidden'}>
          <Room
            onKeys={() => setKeysOpen(true)}
            onStream={() => setStreamOpen(true)}
            streamLabel={streamLabel}
          />
        </div>
      </main>
      <TabBar tab={tab} onChange={setTab} />
      <KeysDrawer open={keysOpen} onClose={() => setKeysOpen(false)} onOpenStream={() => setStreamOpen(true)} />
      <StreamSetupSheet open={streamOpen} onClose={() => setStreamOpen(false)} />
      <SearchSheet open={searchOpen} onClose={() => setSearchOpen(false)} />
    </div>
  );
}
