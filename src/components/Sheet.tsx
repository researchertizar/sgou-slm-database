/** Native <dialog> modal / bottom-sheet with light scrim blur, spring intro/outro, focus restore & backdrop close. */
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Icon } from './Icon';

export interface SheetProps {
  title: string;
  subtitle?: string;
  wide?: boolean;
  onClose: () => void;
  footer?: ComponentChildren;
  children: ComponentChildren;
}

export function Sheet({ title, subtitle, wide, onClose, footer, children }: SheetProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const closingRef = useRef(false);
  const downOnBackdropRef = useRef(false);
  const [closing, setClosing] = useState(false);

  const requestClose = () => {
    if (closingRef.current) return;
    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      onClose();
      return;
    }
    closingRef.current = true;
    setClosing(true);
    window.setTimeout(() => {
      onClose();
    }, 185);
  };

  useEffect(() => {
    openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dlg = ref.current;
    if (dlg && typeof dlg.showModal === 'function' && !dlg.open) {
      dlg.showModal();
    }
    return () => {
      if (dlg && dlg.open && typeof dlg.close === 'function') dlg.close();
      if (openerRef.current && document.contains(openerRef.current)) {
        try {
          openerRef.current.focus({ preventScroll: true });
        } catch {
          // ignore
        }
      }
    };
  }, []);

  return (
    <dialog
      ref={ref}
      class={wide ? 'sg-dialog wide' : 'sg-dialog'}
      data-closing={closing ? '1' : '0'}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        requestClose();
      }}
      onPointerDown={(e) => {
        downOnBackdropRef.current = e.target === ref.current;
      }}
      onClick={(e) => {
        if (downOnBackdropRef.current && e.target === ref.current) requestClose();
        downOnBackdropRef.current = false;
      }}
      onTouchMove={(e) => {
        if (e.target === ref.current) e.preventDefault();
      }}
    >
      <div class="sheet-head">
        <div style={{ minWidth: 0 }}>
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <button type="button" class="icon-btn" onClick={requestClose} aria-label="Close">
          <Icon name="x" size="sm" />
        </button>
      </div>
      <div class="sheet-body">{children}</div>
      {footer && <div class="sheet-foot">{footer}</div>}
    </dialog>
  );
}
