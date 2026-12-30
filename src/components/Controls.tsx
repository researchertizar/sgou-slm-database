/** Unified Custom SGOU Optical-Glass Control Family (elastic spring physics, zero external libs).
 *  Every toggle switch and multi-choice pill across the ENTIRE app shares this exact design grammar. */
import { Icon, type IconName } from './Icon';

export function ToggleSwitch({
  checked,
  label,
  onChange
}: {
  checked: boolean;
  label: string;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      class="sg-switch"
      data-on={checked ? '1' : '0'}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
    >
      <span class="sg-switch-sheen" aria-hidden="true" />
      <span class="sg-switch-thumb" aria-hidden="true">
        <span class="sg-switch-dot" />
      </span>
    </button>
  );
}

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: IconName;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  ariaLabel,
  onChange
}: {
  options: Array<SegmentedOption<T>>;
  value: T;
  ariaLabel: string;
  onChange: (next: T) => void;
}) {
  const idx = Math.max(0, options.findIndex((o) => o.value === value));
  const count = Math.max(1, options.length);
  return (
    <div
      class="sg-seg"
      role="radiogroup"
      aria-label={ariaLabel}
      style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
    >
      <span
        class="sg-seg-thumb"
        aria-hidden="true"
        style={{
          width: `calc((100% - 8px) / ${count})`,
          transform: `translateX(${idx * 100}%)`
        }}
      />
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            class="sg-seg-btn"
            onClick={() => onChange(opt.value)}
          >
            {opt.icon && (
              <span key={`${opt.value}-${active ? '1' : '0'}`} class={active ? 'icon-pop' : undefined} style={{ display: 'inline-flex' }}>
                <Icon name={opt.icon} size="xs" filled={active} />
              </span>
            )}
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
