import { useEffect, useRef, useState } from 'react';
import type { ThemeFilter } from './types';
import { useApp } from './state/AppContext';
import { hasActiveProviderFilter } from './engine/availability';
import { BottomSlider, type MainTab } from './components/Chrome';
import { IconBack } from './components/Icons';
import { SettingsSheet } from './components/SettingsSheet';
import { SearchSheet } from './components/SearchSheet';
import { Feed } from './views/Feed';
import { Taste } from './views/Taste';
import { Room } from './views/Room';
import { Tonight } from './views/Tonight';

export default function App() {
  const { ready, settings, moviesIn } = useApp();
  const [tab, setTab] = useState<MainTab>('home');
  const [meView, setMeView] = useState<'main' | 'tonight' | 'room'>('main');
  const [pendingTheme, setPendingTheme] = useState<ThemeFilter | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const didAutoPrompt = useRef(false);

  // Sync light/dark theme attribute on <html>
  useEffect(() => {
    const theme = settings.theme === 'dark' ? 'dark' : 'light';
    document.documentElement.dataset.theme = theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#0A0A0A' : '#EFEFEF');
  }, [settings.theme]);

  // First-run onboarding: open Settings once so user can pick Legitimate or Poof
  useEffect(() => {
    if (!ready || didAutoPrompt.current) return;
    didAutoPrompt.current = true;
    if (!settings.streaming.setupComplete) {
      setSettingsOpen(true);
    }
  }, [ready, settings.streaming.setupComplete]);

  const s = settings.streaming;
  const appCount = s.services.length + s.customProviders.length;
  const streamLabel = `${s.country}${s.vpnEnabled ? '+VPN' : ''} · ${
    hasActiveProviderFilter(s) ? `${appCount}` : 'ANY'
  }`;

  const savedCount = moviesIn('watch').length;

  const exploreThemeFromAnywhere = (theme: ThemeFilter) => {
    setPendingTheme(theme);
    setMeView('main');
    setTab('home');
  };

  return (
    <div className="mx-auto flex h-[100dvh] w-full max-w-md flex-col overflow-hidden bg-ink text-paper md:border-x md:hairline">
      <main className="relative min-h-0 flex-1 overflow-hidden">
        <div className={tab === 'home' ? 'h-full' : 'hidden'}>
          <Feed
            active={tab === 'home'}
            externalTheme={pendingTheme}
            onExternalThemeConsumed={() => setPendingTheme(null)}
            onSearch={() => setSearchOpen(true)}
            onOpenMeSetup={() => setSettingsOpen(true)}
          />
        </div>

        {tab === 'me' && meView === 'main' && (
          <Taste
            streamLabel={streamLabel}
            onSettings={() => setSettingsOpen(true)}
            onOpenTonight={() => setMeView('tonight')}
            onOpenRoom={() => setMeView('room')}
            onExploreTheme={exploreThemeFromAnywhere}
          />
        )}

        {tab === 'me' && meView === 'tonight' && (
          <div className="flex h-full flex-col">
            <header
              className="flex shrink-0 items-center justify-between border-b hairline bg-ink px-4 pb-2.5"
              style={{ paddingTop: 'max(10px, env(safe-area-inset-top, 0px))' }}
            >
              <button
                type="button"
                id="tonight-back-me"
                onClick={() => setMeView('main')}
                className="-ml-2 flex h-9 items-center gap-1 rounded-full px-2 text-[13px] font-medium text-paper transition-colors hover:text-mute"
              >
                <IconBack width={16} height={16} />
                <span>Me</span>
              </button>
              <h1 className="text-[15px] font-semibold tracking-[-0.015em] text-paper">What to Watch Tonight</h1>
              <span className="w-12" aria-hidden="true" />
            </header>
            <div className="min-h-0 flex-1">
              <Tonight onExploreTheme={exploreThemeFromAnywhere} />
            </div>
          </div>
        )}

        <div className={tab === 'me' && meView === 'room' ? 'flex h-full flex-col' : 'hidden'}>
          <header
            className="flex shrink-0 items-center justify-between border-b hairline bg-ink px-4 pb-2.5"
            style={{ paddingTop: 'max(10px, env(safe-area-inset-top, 0px))' }}
          >
            <button
              type="button"
              id="room-back-me"
              onClick={() => setMeView('main')}
              className="-ml-2 flex h-9 items-center gap-1 rounded-full px-2 text-[13px] font-medium text-paper transition-colors hover:text-mute"
            >
              <IconBack width={16} height={16} />
              <span>Me</span>
            </button>
            <h1 className="text-[15px] font-semibold tracking-[-0.015em] text-paper">Watch with Friends</h1>
            <span className="w-12" aria-hidden="true" />
          </header>
          <div className="min-h-0 flex-1">
            <Room
              onKeys={() => setSettingsOpen(true)}
              onStream={() => setSettingsOpen(true)}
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
          if (next === 'me' && tab === 'me' && meView !== 'main') {
            setMeView('main');
          }
        }}
      />

      <SettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <SearchSheet open={searchOpen} onClose={() => setSearchOpen(false)} onExploreTheme={exploreThemeFromAnywhere} />
    </div>
  );
}
