/** Signature Spine & Exam Stamp — communicates document & status types without relying on color alone. */
import type { ComponentChildren } from 'preact';

export type StampVariant = 'slm' | 'pyq' | 'asg' | 'ok' | 'warn' | 'err' | 'code';

export function Stamp({ variant, children }: { variant: StampVariant; children: ComponentChildren }) {
  return <span class={`stamp ${variant}`}>{children}</span>;
}
