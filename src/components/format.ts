export const fmtRuntime = (min: number | null | undefined) => {
  if (!min) return '';
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? `${h}H ${String(m).padStart(2, '0')}M` : `${m}M`;
};

export const metaLine = (year: number, runtime: number | null, score?: number) =>
  [year || null, fmtRuntime(runtime) || null, score !== undefined ? `${score}% MATCH` : null].filter(Boolean).join(' · ');
