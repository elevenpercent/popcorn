import { useRef, useState, type ReactNode } from 'react';
import { useApp } from '../state/AppContext';
import { Sheet } from './Sheet';
import { validateKey } from '../api/tmdb';
import { validateWatchmodeKey } from '../api/watchmode';
import { GEMINI_MODELS, testGeminiKey } from '../engine/aiReranker';
import { countryName } from '../data/providers';
import { IconEye, IconEyeOff } from './Icons';

type Status = 'idle' | 'checking' | 'ok' | 'bad';

function Section({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <section className="border-t hairline py-5 first:border-t-0 first:pt-1">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h3 className="label !text-paper">{label}</h3>
        {hint && <span className="label text-right normal-case tracking-normal">{hint}</span>}
      </div>
      <div className="space-y-2.5">{children}</div>
    </section>
  );
}

function SecretField({ id, value, onChange, placeholder }: { id: string; value: string; onChange: (v: string) => void; placeholder: string }) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input
        id={id}
        className="field pr-11"
        type={show ? 'text' : 'password'}
        autoComplete="off"
        spellCheck={false}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value.trim())}
      />
      <button
        type="button"
        aria-label={show ? 'Hide' : 'Show'}
        onClick={() => setShow((s) => !s)}
        className="absolute right-1 top-1 flex h-9 w-9 items-center justify-center text-mute hover:text-paper"
      >
        {show ? <IconEyeOff width={17} height={17} /> : <IconEye width={17} height={17} />}
      </button>
    </div>
  );
}

const StatusText = ({ s, ok, bad }: { s: Status; ok: string; bad: string }) =>
  s === 'idle' ? null : (
    <span className={`font-mono text-[11px] uppercase tracking-[0.08em] ${s === 'ok' ? 'text-paper' : 'text-mute'}`}>
      {s === 'checking' ? <span className="blink">Checking…</span> : s === 'ok' ? `● ${ok}` : `○ ${bad}`}
    </span>
  );

export function KeysDrawer({ open, onClose, onOpenStream }: { open: boolean; onClose: () => void; onOpenStream: () => void }) {
  const { settings, updateSettings, exportJson, importJson, resetTaste, interactionTotal, lists } = useApp();
  const [tmdbS, setTmdbS] = useState<Status>('idle');
  const [wmS, setWmS] = useState<Status>('idle');
  const [gemS, setGemS] = useState<Status>('idle');
  const [msg, setMsg] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const customModel = !GEMINI_MODELS.some((m) => m.id === settings.geminiModel);

  return (
    <Sheet open={open} onClose={onClose} title="Keys & Settings" id="keys-drawer">
      <Section
        label="Where & How You Watch"
        hint={`${countryName(settings.streaming.country)}${settings.streaming.vpnEnabled ? ' · VPN' : ''}`}
      >
        <button
          id="keys-open-stream"
          className="btn w-full"
          onClick={() => {
            onClose();
            onOpenStream();
          }}
        >
          Configure Country, VPN &amp; Streaming Apps
        </button>
      </Section>

      <Section label="TMDB" hint={settings.tmdbKey ? 'Live catalog' : 'Offline 50-film catalog'}>
        <SecretField
          id="tmdb-key"
          value={settings.tmdbKey}
          placeholder="API key (v3) or Read Access Token (v4)"
          onChange={(v) => {
            updateSettings({ tmdbKey: v });
            setTmdbS('idle');
          }}
        />
        <div className="flex items-center justify-between gap-3">
          <a className="label underline-offset-4 hover:text-paper hover:underline" href="https://www.themoviedb.org/settings/api" target="_blank" rel="noreferrer">
            Get a free key ↗
          </a>
          <div className="flex shrink-0 items-center gap-3">
            <StatusText s={tmdbS} ok="Connected" bad="Invalid key" />
            <button
              className="btn h-9 px-4"
              disabled={!settings.tmdbKey}
              onClick={async () => {
                setTmdbS('checking');
                setTmdbS((await validateKey(settings.tmdbKey)) ? 'ok' : 'bad');
              }}
            >
              Test
            </button>
          </div>
        </div>
      </Section>

      <Section label="Watchmode · Deep Links" hint={settings.watchmodeKey ? 'Active' : 'Optional'}>
        <SecretField
          id="watchmode-key"
          value={settings.watchmodeKey}
          placeholder="Watchmode API key"
          onChange={(v) => {
            updateSettings({ watchmodeKey: v });
            setWmS('idle');
          }}
        />
        <div className="flex items-center justify-between gap-3">
          <span className="label normal-case tracking-normal">Play URLs, 4K &amp; prices (cached 7d).</span>
          <div className="flex shrink-0 items-center gap-3">
            <StatusText s={wmS} ok="Connected" bad="Invalid key" />
            <button
              className="btn h-9 px-4"
              disabled={!settings.watchmodeKey}
              onClick={async () => {
                setWmS('checking');
                setWmS((await validateWatchmodeKey(settings.watchmodeKey)) ? 'ok' : 'bad');
              }}
            >
              Test
            </button>
          </div>
        </div>
      </Section>

      <Section label="Gemini · AI Vibe Reranker" hint={settings.geminiKey ? 'Active' : 'Optional'}>
        <SecretField
          id="gemini-key"
          value={settings.geminiKey}
          placeholder="Gemini API key"
          onChange={(v) => {
            updateSettings({ geminiKey: v });
            setGemS('idle');
          }}
        />
        <div className="grid grid-cols-2 gap-2">
          {GEMINI_MODELS.map((m) => {
            const active = settings.geminiModel === m.id;
            return (
              <button
                key={m.id}
                id={`model-${m.id}`}
                onClick={() => updateSettings({ geminiModel: m.id })}
                className={`min-w-0 rounded-[10px] border px-2.5 py-2.5 text-left transition-colors ${active ? 'border-paper bg-paper text-ink' : 'hairline text-paper hover:border-mute'}`}
              >
                <div className="truncate font-mono text-[11px]">{m.id}</div>
                <div className={`mt-0.5 font-mono text-[11px] uppercase tracking-[0.06em] ${active ? 'text-ink/70' : 'text-mute'}`}>
                  {m.label.split('·')[1].trim()}
                </div>
              </button>
            );
          })}
        </div>
        <input
          id="gemini-model-custom"
          className="field"
          value={customModel ? settings.geminiModel : ''}
          placeholder="…or custom model id"
          onChange={(e) => updateSettings({ geminiModel: e.target.value.trim() || 'gemini-3.5-flash-lite' })}
        />
        <div className="flex items-center justify-between gap-3">
          <span className="label normal-case tracking-normal">Reranks by pacing, tone &amp; style.</span>
          <div className="flex shrink-0 items-center gap-3">
            <StatusText s={gemS} ok="Ready" bad="Failed" />
            <button
              className="btn h-9 px-4"
              disabled={!settings.geminiKey}
              onClick={async () => {
                setGemS('checking');
                setGemS((await testGeminiKey(settings.geminiKey, settings.geminiModel)) ? 'ok' : 'bad');
              }}
            >
              Test
            </button>
          </div>
        </div>
      </Section>

      <Section label="Supabase · Group Rooms" hint={settings.supabaseUrl && settings.supabaseAnonKey ? 'Realtime on' : 'Pass-the-phone mode'}>
        <input
          id="supabase-url"
          className="field"
          value={settings.supabaseUrl}
          placeholder="https://xyz.supabase.co"
          spellCheck={false}
          onChange={(e) => updateSettings({ supabaseUrl: e.target.value.trim() })}
        />
        <SecretField id="supabase-key" value={settings.supabaseAnonKey} placeholder="anon public key" onChange={(v) => updateSettings({ supabaseAnonKey: v })} />
      </Section>

      <Section label="You">
        <input
          id="display-name"
          className="field"
          value={settings.displayName}
          maxLength={18}
          placeholder="Display name for rooms"
          onChange={(e) => updateSettings({ displayName: e.target.value })}
        />
      </Section>

      <Section label="Backup" hint={`${lists.size} films · ${interactionTotal} signals`}>
        <div className="grid grid-cols-2 gap-2">
          <button id="export-json" className="btn" onClick={() => exportJson().then(() => setMsg('Backup downloaded'))}>
            Export JSON
          </button>
          <button id="import-json" className="btn" onClick={() => fileRef.current?.click()}>
            Import JSON
          </button>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            try {
              await importJson(f);
              setMsg('Backup restored');
            } catch (err) {
              setMsg(err instanceof Error ? err.message : 'Import failed');
            }
            e.target.value = '';
          }}
        />
        <button
          id="reset-taste"
          className="label h-10 w-full text-center hover:text-paper"
          onClick={() => {
            if (confirm('Erase your taste profile, lists and history on this device?')) resetTaste().then(() => setMsg('Taste reset'));
          }}
        >
          Reset taste profile
        </button>
        {msg && <p className="fade text-center font-mono text-[12px] text-paper">{msg}</p>}
      </Section>

      <p className="pt-2 text-center text-[12px] leading-relaxed text-mute">
        Keys stay on this device and only call their own APIs. Exports strip all keys.
      </p>
    </Sheet>
  );
}
