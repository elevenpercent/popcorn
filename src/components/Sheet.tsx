import { useEffect, type ReactNode } from 'react';
import { IconClose } from './Icons';

export function Sheet({ open, onClose, title, children, id }: { open: boolean; onClose: () => void; title: string; children: ReactNode; id?: string }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center" role="dialog" aria-modal="true" aria-label={title} id={id}>
      <div aria-hidden="true" className="fade absolute inset-0 bg-ink/80" onClick={onClose} />
      <div
        className="sheet relative flex max-h-[88dvh] w-full max-w-md flex-col rounded-t-[22px] border border-b-0 hairline bg-ink"
        style={{ paddingBottom: 'var(--sab)' }}
      >
        <div className="mx-auto mt-2.5 h-1 w-9 rounded-full bg-line" />
        <div className="flex items-center justify-between px-5 pb-3 pt-3">
          <h2 className="font-mono text-[11px] uppercase tracking-[0.18em] text-paper">{title}</h2>
          <button
            onClick={onClose}
            aria-label="Close sheet"
            className="-mr-2 flex h-10 w-10 items-center justify-center rounded-full text-mute transition-colors hover:text-paper"
          >
            <IconClose width={18} height={18} />
          </button>
        </div>
        <div className="no-scrollbar overflow-y-auto overscroll-contain px-5 pb-6">{children}</div>
      </div>
    </div>
  );
}
