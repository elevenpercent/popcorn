import { useMemo, useState } from 'react';
import type { GenreFilter } from '../types';
import { useApp } from '../state/AppContext';
import { predictFavoriteCombos } from '../engine/algo';
import { GENRES, MORE_GENRES, QUICK_GENRES, genreName } from '../data/genres';
import { IconUnicorn } from './Icons';
import { Sheet } from './Sheet';

const MAIN_GENRES = QUICK_GENRES.slice(0, 4); // Horror, Comedy, Sci-Fi, Thriller
const DROPDOWN_GENRES = [...QUICK_GENRES.slice(4), ...MORE_GENRES];

const chip = (active: boolean, overlay = false) =>
  `shrink-0 inline-flex items-center justify-center gap-1.5 h-9 rounded-full px-3.5 text-[12px] font-medium tracking-[-0.005em] transition-colors active:scale-95 ${
    overlay
      ? active
        ? 'bg-white text-[#111111]'
        : 'bg-black/55 text-white hover:bg-black/75'
      : active
        ? 'border border-paper bg-paper text-surface'
        : 'border hairline bg-surface text-paper hover:border-paper'
  }`;

export function GenrePicker({
  value,
  onChange,
  overlay = false,
}: {
  value: GenreFilter;
  onChange: (f: GenreFilter) => void;
  overlay?: boolean;
}) {
  const { profile, moviesIn } = useApp();
  const [sheet, setSheet] = useState<null | 'unicorn' | 'more'>(null);
  const [showCustom, setShowCustom] = useState(false);
  const [combo, setCombo] = useState<number[]>(value.kind === 'combo' ? value.ids : []);

  const positiveMovies = useMemo(
    () => [...moviesIn('loved'), ...moviesIn('liked'), ...moviesIn('watch')],
    [moviesIn],
  );
  const predicted = useMemo(() => predictFavoriteCombos(profile, positiveMovies, 4), [profile, positiveMovies]);
  const topCombo = predicted[0];

  const isMain = value.kind === 'single' && MAIN_GENRES.includes(value.ids[0]);
  const moreActive = value.kind === 'single' && !isMain;
  const comboActive = value.kind === 'combo';
  const unicornLabel = comboActive
    ? value.ids.map(genreName).join(' × ')
    : topCombo
      ? topCombo.label
      : 'Combo';

  const onUnicornTap = () => {
    if (!comboActive && topCombo) {
      setCombo([...topCombo.ids]);
      onChange({ kind: 'combo', ids: [...topCombo.ids] });
      return;
    }
    setCombo(value.kind === 'combo' ? value.ids : topCombo ? [...topCombo.ids] : []);
    setShowCustom(false);
    setSheet('unicorn');
  };

  return (
    <>
      <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto" role="radiogroup" aria-label="Genre filter">
        <button
          id="genre-unicorn"
          type="button"
          className={chip(comboActive, overlay)}
          onClick={onUnicornTap}
          title={comboActive ? 'Tap to see predicted favorite combos' : 'Predicted favorite combo from your interactions'}
        >
          <IconUnicorn width={15} height={15} />
          <span>{unicornLabel}</span>
          {comboActive && <span aria-hidden="true">▾</span>}
        </button>

        {MAIN_GENRES.map((g) => {
          const active = value.kind === 'single' && value.ids[0] === g;
          return (
            <button
              key={g}
              id={`genre-${g}`}
              type="button"
              role="radio"
              aria-checked={active}
              className={chip(active, overlay)}
              onClick={() => onChange({ kind: 'single', ids: [g] })}
            >
              {genreName(g)}
            </button>
          );
        })}

        <button
          id="genre-more"
          type="button"
          className={chip(moreActive, overlay)}
          onClick={() => setSheet('more')}
        >
          {moreActive ? genreName(value.ids[0]) : 'More'} ▾
        </button>
      </div>

      <Sheet open={sheet === 'more'} onClose={() => setSheet(null)} title="More genres">
        <div className="grid grid-cols-2 gap-2">
          {DROPDOWN_GENRES.map((g) => (
            <button
              key={g}
              type="button"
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

      <Sheet open={sheet === 'unicorn'} onClose={() => setSheet(null)} title="Your predicted genre combos">
        <div className="space-y-4">
          <p className="text-[13px] text-mute">
            {topCombo?.personalized
              ? 'Ranked from the genres that co-occur across films you like, love, save, and linger on.'
              : 'Rate, save, or scroll through a few films and Popcorn will compute your top 2-genre mashups.'}
          </p>

          <div className="space-y-2">
            {predicted.map((p, idx) => {
              const active =
                value.kind === 'combo' &&
                value.ids.length === 2 &&
                value.ids.includes(p.ids[0]) &&
                value.ids.includes(p.ids[1]);
              return (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => {
                    setCombo([...p.ids]);
                    onChange({ kind: 'combo', ids: [...p.ids] });
                    setSheet(null);
                  }}
                  className={`flex w-full items-center justify-between gap-3 rounded-[10px] border p-3.5 text-left transition-colors ${
                    active ? 'border-paper bg-paper text-ink' : 'hairline bg-ink text-paper hover:border-paper'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 font-mono text-[12px] font-medium uppercase tracking-[0.08em]">
                      <IconUnicorn width={14} height={14} />
                      <span>
                        #{idx + 1} · {p.label}
                      </span>
                    </div>
                    <p className={`mt-1 text-[12px] ${active ? 'text-ink/75' : 'text-mute'}`}>{p.reason}</p>
                  </div>
                  <span className={`shrink-0 font-mono text-[12px] tabular-nums ${active ? 'text-ink' : 'text-paper'}`}>
                    {p.affinity}%
                  </span>
                </button>
              );
            })}
          </div>

          <div className="border-t hairline pt-3">
            <button
              type="button"
              onClick={() => setShowCustom((s) => !s)}
              className="h-9 font-mono text-[11px] uppercase tracking-[0.1em] text-mute transition-colors hover:text-paper"
            >
              {showCustom ? 'Hide custom 2-genre builder −' : 'Or pick any custom 2-genre combo +'}
            </button>

            {showCustom && (
              <div className="mt-3 space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  {[...QUICK_GENRES, ...MORE_GENRES].map((g) => {
                    const on = combo.includes(g);
                    return (
                      <button
                        key={g}
                        type="button"
                        className={`${chip(on)} !h-10`}
                        onClick={() => setCombo((c) => (on ? c.filter((x) => x !== g) : [...c, g].slice(-2)))}
                      >
                        {GENRES[g]}
                      </button>
                    );
                  })}
                </div>
                <button
                  id="combo-apply"
                  type="button"
                  className="btn btn-solid w-full"
                  disabled={combo.length !== 2}
                  onClick={() => {
                    onChange({ kind: 'combo', ids: combo });
                    setSheet(null);
                  }}
                >
                  {combo.length === 2 ? `Apply ${combo.map(genreName).join(' × ')}` : `Select ${2 - combo.length} more`}
                </button>
              </div>
            )}
          </div>
        </div>
      </Sheet>
    </>
  );
}
