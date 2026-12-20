import { useState } from 'react';
import type { GenreFilter } from '../types';
import { GENRES, MORE_GENRES, QUICK_GENRES, genreName } from '../data/genres';
import { Sheet } from './Sheet';

const chip = (active: boolean) =>
  `shrink-0 h-9 rounded-full border px-3.5 font-mono text-[11px] uppercase tracking-[0.08em] transition-colors active:scale-95 ${
    active ? 'border-paper bg-paper text-ink' : 'hairline text-paper bg-ink hover:border-mute'
  }`;

export function GenrePicker({ value, onChange }: { value: GenreFilter; onChange: (f: GenreFilter) => void }) {
  const [sheet, setSheet] = useState<null | 'combo' | 'more'>(null);
  const [combo, setCombo] = useState<number[]>(value.kind === 'combo' ? value.ids : []);
  const isQuick = value.kind === 'single' && QUICK_GENRES.includes(value.ids[0]);
  const moreActive = value.kind === 'single' && !isQuick;

  return (
    <>
      <div className="no-scrollbar flex gap-1.5 overflow-x-auto" role="radiogroup" aria-label="Genre filter">
        {QUICK_GENRES.map((g) => (
          <button
            key={g}
            id={`genre-${g}`}
            role="radio"
            aria-checked={value.kind === 'single' && value.ids[0] === g}
            className={chip(value.kind === 'single' && value.ids[0] === g)}
            onClick={() => onChange({ kind: 'single', ids: [g] })}
          >
            {genreName(g)}
          </button>
        ))}
        <button id="genre-combo" className={chip(value.kind === 'combo')} onClick={() => setSheet('combo')}>
          {value.kind === 'combo' ? value.ids.map(genreName).join(' + ') : 'Combo'}
        </button>
        <button id="genre-more" className={chip(moreActive)} onClick={() => setSheet('more')}>
          {moreActive ? genreName(value.ids[0]) : 'More'} ▾
        </button>
      </div>

      <Sheet open={sheet === 'more'} onClose={() => setSheet(null)} title="All genres">
        <div className="grid grid-cols-2 gap-2">
          {MORE_GENRES.map((g) => (
            <button
              key={g}
              className={`${chip(value.kind === 'single' && value.ids[0] === g)} !h-11`}
              onClick={() => {
                onChange({ kind: 'single', ids: [g] });
                setSheet(null);
              }}
            >
              {GENRES[g]}
            </button>
          ))}
        </div>
      </Sheet>

      <Sheet open={sheet === 'combo'} onClose={() => setSheet(null)} title="Combo · pick any 2">
        <div className="grid grid-cols-2 gap-2">
          {[...QUICK_GENRES, ...MORE_GENRES].map((g) => {
            const on = combo.includes(g);
            return (
              <button
                key={g}
                className={`${chip(on)} !h-11`}
                onClick={() => setCombo((c) => (on ? c.filter((x) => x !== g) : [...c, g].slice(-2)))}
              >
                {GENRES[g]}
              </button>
            );
          })}
        </div>
        <button
          id="combo-apply"
          className="btn btn-solid mt-4 w-full"
          disabled={combo.length !== 2}
          onClick={() => {
            onChange({ kind: 'combo', ids: combo });
            setSheet(null);
          }}
        >
          {combo.length === 2 ? `Apply ${combo.map(genreName).join(' + ')}` : `Select ${2 - combo.length} more`}
        </button>
      </Sheet>
    </>
  );
}
