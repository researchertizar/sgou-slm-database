/** Reactive status toast / Undo snackbar (pauses timer on hover, focus-within, and hidden page). */
import { signal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { Icon } from './Icon';

export interface ToastItem {
  id: number;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  durationMs: number;
}

const currentToast = signal<ToastItem | null>(null);
let nextToastId = 1;

export function showToast(
  message: string,
  opts?: { actionLabel?: string; onAction?: () => void; durationMs?: number }
): void {
  currentToast.value = {
    id: nextToastId++,
    message,
    actionLabel: opts?.actionLabel,
    onAction: opts?.onAction,
    durationMs: opts?.durationMs ?? (opts?.actionLabel ? 5000 : 2800)
  };
  const live = document.getElementById('a11yAnnouncer');
  if (live) live.textContent = message;
}

export function clearToast(): void {
  currentToast.value = null;
}

export function ToastHost() {
  const item = currentToast.value;
  const pausedRef = useRef(false);
  const remainRef = useRef(0);
  const startRef = useRef(0);
  const timerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!item) return;
    remainRef.current = item.durationMs;
    pausedRef.current = false;

    const schedule = () => {
      window.clearTimeout(timerRef.current);
      if (pausedRef.current || document.visibilityState === 'hidden') return;
      startRef.current = Date.now();
      timerRef.current = window.setTimeout(() => {
        if (currentToast.value?.id === item.id) currentToast.value = null;
      }, Math.max(400, remainRef.current));
    };

    const onVis = () => {
      if (document.visibilityState === 'hidden') {
        remainRef.current -= Date.now() - startRef.current;
        window.clearTimeout(timerRef.current);
      } else {
        schedule();
      }
    };

    document.addEventListener('visibilitychange', onVis);
    schedule();
    return () => {
      window.clearTimeout(timerRef.current);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [item?.id]);

  if (!item) return null;

  const pause = () => {
    if (pausedRef.current) return;
    pausedRef.current = true;
    remainRef.current -= Date.now() - startRef.current;
    window.clearTimeout(timerRef.current);
  };
  const resume = () => {
    if (!pausedRef.current) return;
    pausedRef.current = false;
    window.clearTimeout(timerRef.current);
    startRef.current = Date.now();
    timerRef.current = window.setTimeout(() => {
      if (currentToast.value?.id === item.id) currentToast.value = null;
    }, Math.max(600, remainRef.current));
  };

  return (
    <div class="toast-host" role="status" aria-live="polite">
      <div
        class="toast"
        onMouseEnter={pause}
        onMouseLeave={resume}
        onFocusIn={pause}
        onFocusOut={resume}
      >
        <span class="toast-msg">{item.message}</span>
        {item.actionLabel && item.onAction && (
          <button
            type="button"
            class="toast-action"
            onClick={() => {
              const fn = item.onAction;
              currentToast.value = null;
              fn?.();
            }}
          >
            {item.actionLabel}
          </button>
        )}
        <button
          type="button"
          class="icon-btn"
          style={{ width: '28px', height: '28px', color: 'inherit' }}
          onClick={() => (currentToast.value = null)}
          aria-label="Dismiss notification"
        >
          <Icon name="x" size="xs" />
        </button>
      </div>
    </div>
  );
}
