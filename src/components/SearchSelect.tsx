/** Custom optical-glass searchable dropdown with keyboard/tap support & custom free-text fallback. */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Icon } from './Icon';

export interface SearchSelectOption {
  value: string;
  label: string;
  meta?: string;
}

export function SearchSelect({
  label,
  value,
  placeholder,
  options,
  allowCustom = true,
  onChange
}: {
  label: string;
  value: string;
  placeholder: string;
  options: SearchSelectOption[];
  allowCustom?: boolean;
  onChange: (next: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    };
    window.addEventListener('pointerdown', onDoc);
    return () => window.removeEventListener('pointerdown', onDoc);
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options.slice(0, 24);
    return options
      .filter((o) => o.label.toLowerCase().includes(q) || (o.meta ?? '').toLowerCase().includes(q))
      .slice(0, 24);
  }, [options, query]);

  return (
    <div ref={wrapRef} class="sg-ssel">
      <span class="studio-label">{label}</span>
      <button
        type="button"
        class="sg-ssel-trigger"
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={() => setOpen((v) => !v)}
      >
        <span class={`trunc-1${value ? '' : ' is-ph'}`}>{value || placeholder}</span>
        <span class={`sg-ssel-chev${open ? ' is-open' : ''}`} aria-hidden="true">
          <Icon name="chev" size="xs" />
        </span>
      </button>

      {open && (
        <div class="sg-ssel-pop panel-swap" role="listbox" aria-label={label}>
          <div class="sg-ssel-search">
            <Icon name="search" size="xs" />
            <input
              type="search"
              autoFocus
              value={query}
              placeholder={allowCustom ? 'Search or type custom…' : 'Search…'}
              onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
            />
          </div>
          <div class="sg-ssel-list">
            {filtered.map((opt) => (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={opt.value === value || opt.label === value}
                class="sg-ssel-opt"
                onClick={() => {
                  onChange(opt.label);
                  setOpen(false);
                  setQuery('');
                }}
              >
                <span class="trunc-1" style={{ fontWeight: 600 }}>{opt.label}</span>
                {opt.meta && <span class="sg-ssel-meta">{opt.meta}</span>}
              </button>
            ))}
            {allowCustom && query.trim() && !filtered.some((o) => o.label.toLowerCase() === query.trim().toLowerCase()) && (
              <button
                type="button"
                class="sg-ssel-opt is-custom"
                onClick={() => {
                  onChange(query.trim());
                  setOpen(false);
                  setQuery('');
                }}
              >
                <span>Use “{query.trim()}”</span>
              </button>
            )}
            {!filtered.length && !query.trim() && (
              <div class="sg-ssel-empty">No options available</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
