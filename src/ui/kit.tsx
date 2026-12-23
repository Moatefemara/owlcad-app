import type { ComponentChildren } from 'preact';
import { useEffect } from 'preact/hooks';
import { Icon } from './Icon';

export function Sheet({ title, onClose, children, side = 'bottom', wide = false }: { title: string; onClose: () => void; children: ComponentChildren; side?: 'bottom' | 'end'; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div class={`sheet-wrap sheet-${side}`} onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div class={`sheet ${wide ? 'wide' : ''}`} role="dialog" aria-label={title}>
        <div class="sheet-grip" />
        <div class="sheet-head">
          <h3>{title}</h3>
          <button class="icon-btn" onClick={onClose} aria-label="close"><Icon name="close" /></button>
        </div>
        <div class="sheet-body">{children}</div>
      </div>
    </div>
  );
}

export function ToolButton({ icon, label, active, onClick, disabled, act }: { icon: string; label: string; active?: boolean; onClick: () => void; disabled?: boolean; act?: string }) {
  return (
    <button class={`tool-btn ${active ? 'active' : ''}`} data-act={act} onClick={onClick} disabled={disabled} aria-pressed={active} title={label}>
      <Icon name={icon} />
      <span>{label}</span>
    </button>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label class="toggle">
      <span>{label}</span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange((e.target as HTMLInputElement).checked)} />
      <i />
    </label>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { v: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div class="segmented">
      {options.map((o) => (
        <button class={o.v === value ? 'on' : ''} onClick={() => onChange(o.v)}>{o.label}</button>
      ))}
    </div>
  );
}

export function Popover({ children, onClose }: { children: ComponentChildren; onClose: () => void }) {
  return (
    <div class="popover-wrap" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div class="popover">{children}</div>
    </div>
  );
}

export function fmtSize(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
