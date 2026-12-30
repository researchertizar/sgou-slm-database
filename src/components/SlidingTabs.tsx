/** Reusable GPU-accelerated SlidingTabs strip with auto-centered active pill & smooth edge fades. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

export interface SlidingTabItem<T extends string | number> {
  value: T;
  label: string;
}

export function SlidingTabs<T extends string | number>({
  items,
  value,
  ariaLabel,
  role = 'tablist',
  fullWidth,
  onChange
}: {
  items: Array<SlidingTabItem<T>>;
  value: T;
  ariaLabel: string;
  role?: 'tablist' | 'group';
  neutral?: boolean;
  fullWidth?: boolean;
  onChange: (next: T) => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [thumb, setThumb] = useState<{ x: number; w: number; ready: boolean }>({ x: 0, w: 0, ready: false });
  const [fadeL, setFadeL] = useState(false);
  const [fadeR, setFadeR] = useState(false);

  const updateFades = useCallback(() => {
    const el = trackRef.current;
    if (!el || fullWidth) {
      setFadeL(false);
      setFadeR(false);
      return;
    }
    setFadeL(el.scrollLeft > 4);
    setFadeR(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, [fullWidth]);

  const syncThumb = useCallback((centerScroll: boolean) => {
    const idx = items.findIndex((it) => it.value === value);
    const btn = idx >= 0 ? btnRefs.current[idx] : null;
    const track = trackRef.current;
    if (!btn || !track) return;
    setThumb({ x: btn.offsetLeft, w: btn.offsetWidth, ready: true });
    if (centerScroll && !fullWidth) {
      const target = btn.offsetLeft - track.clientWidth / 2 + btn.clientWidth / 2;
      track.scrollTo({ left: Math.max(0, target), behavior: 'smooth' });
    }
    updateFades();
  }, [items, value, fullWidth, updateFades]);

  useLayoutEffect(() => {
    syncThumb(true);
  }, [syncThumb]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      syncThumb(true);
      updateFades();
    }, 260);
    const onResize = () => syncThumb(false);
    window.addEventListener('resize', onResize);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('resize', onResize);
    };
  }, [syncThumb, updateFades]);

  return (
    <div
      class="sl-tabs-wrap"
      data-fade-l={fadeL ? '1' : '0'}
      data-fade-r={fadeR ? '1' : '0'}
    >
      <div
        ref={trackRef}
        class={`sl-tabs${fullWidth ? ' is-full' : ''}`}
        role={role}
        aria-label={ariaLabel}
        style={fullWidth ? { gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` } : undefined}
        onScroll={updateFades}
      >
        <span
          class="sl-thumb"
          aria-hidden="true"
          style={{
            width: `${thumb.w}px`,
            transform: `translateX(${thumb.x}px)`,
            opacity: thumb.ready ? 1 : 0
          }}
        />
        {items.map((item, i) => {
          const active = item.value === value;
          return (
            <button
              key={String(item.value)}
              ref={(el) => { btnRefs.current[i] = el; }}
              type="button"
              role={role === 'tablist' ? 'tab' : undefined}
              aria-selected={role === 'tablist' ? active : undefined}
              aria-pressed={role === 'group' ? active : undefined}
              class="sl-tab-btn"
              onClick={() => onChange(item.value)}
            >
              {item.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
