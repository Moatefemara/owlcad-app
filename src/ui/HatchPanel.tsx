import { useEffect, useRef, useState } from 'preact/hooks';
import { PATTERN_NAMES, PATTERNS } from '../engine/cad/patterns';
import type { StrKey } from '../i18n/strings';
import { Icon } from './Icon';

export interface HatchStyle { pattern: string; scale: number; angle: number }

/** a small picture of a pattern */
function Swatch({ name }: { name: string }) {
  const c = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = c.current;
    if (!cv) return;
    const g = cv.getContext('2d')!;
    const S = 40;
    cv.width = S * 2; cv.height = S * 2;
    g.scale(2, 2);
    g.clearRect(0, 0, S, S);
    g.strokeStyle = getComputedStyle(cv).color || '#ddd';
    g.fillStyle = g.strokeStyle;
    if (name === 'SOLID') { g.globalAlpha = 0.85; g.fillRect(4, 4, S - 8, S - 8); return; }
    const def = PATTERNS[name];
    if (!def) return;
    // about four repeats across the swatch
    const sp = Math.min(...def.map((d) => Math.abs(d[4]) || 3.175));
    const k = (S / 4.5) / sp;
    g.lineWidth = 1;
    g.beginPath();
    g.rect(2, 2, S - 4, S - 4);
    g.save(); g.clip();
    for (const [a, x, y, dx, dy, ...dash] of def) {
      const ang = (a * Math.PI) / 180, ca = Math.cos(ang), sa = Math.sin(ang);
      const ox = dx * ca - dy * sa, oy = dx * sa + dy * ca;
      const perp = Math.abs(dy) || 1;
      g.setLineDash(dash.length ? dash.map((d) => Math.max(Math.abs(d) * k, d === 0 ? 1 : 0.5)) : []);
      g.beginPath();
      for (let i = -12; i <= 12; i++) {
        const bx = (x + ox * i) * k + S / 2, by = S / 2 - (y + oy * i) * k;
        if (Math.abs(i * perp * k) > S * 1.6) continue;
        g.moveTo(bx - ca * S * 2, by + sa * S * 2);
        g.lineTo(bx + ca * S * 2, by - sa * S * 2);
      }
      g.stroke();
    }
    g.restore();
  }, [name]);
  return <canvas ref={c} class="hatch-swatch" />;
}

/** pattern, scale and angle of selected hatches, or of a new hatch */
export function HatchPanel({ t, start, count, area, mode, onApply, onCancel }: {
  t: (k: StrKey) => string; start: HatchStyle; count: number; area: string | null;
  mode: 'edit' | 'new'; onApply: (s: HatchStyle) => void; onCancel?: () => void;
}) {
  const [pattern, setPattern] = useState(start.pattern.toUpperCase());
  const [scale, setScale] = useState(String(+start.scale.toPrecision(4)));
  const [angle, setAngle] = useState(String(+((start.angle * 180) / Math.PI).toFixed(2)));
  useEffect(() => { setPattern(start.pattern.toUpperCase()); setScale(String(+start.scale.toPrecision(4))); setAngle(String(+((start.angle * 180) / Math.PI).toFixed(2))); }, [start.pattern, start.scale, start.angle]);
  const known = PATTERN_NAMES.includes(pattern);
  const sc = parseFloat(scale), an = parseFloat(angle);
  const ok = pattern === 'SOLID' || (sc > 0 && Number.isFinite(an));
  const changed = pattern !== start.pattern.toUpperCase() || Math.abs(sc - start.scale) > 1e-12 || Math.abs((an * Math.PI) / 180 - start.angle) > 1e-9;
  return (
    <div class="hatch-panel">
      <div class="hp-head">
        <b dir="ltr">{pattern}</b>
        <small>{count > 1 ? `${count} ${t('hatches')}` : t('hatch')}{area ? ` · ${t('area')} ${area}` : ''}</small>
      </div>
      <div class="hp-grid">
        {!known && <button class="hp-tile on" title={pattern}><span class="hp-own" dir="ltr">{pattern}</span><small dir="ltr">{pattern}</small></button>}
        {PATTERN_NAMES.map((p) => (
          <button class={`hp-tile ${pattern === p ? 'on' : ''}`} data-pattern={p} onClick={() => setPattern(p)} title={p}>
            <Swatch name={p} /><small dir="ltr">{p}</small>
          </button>
        ))}
      </div>
      {pattern !== 'SOLID' && (
        <div class="row gap wrap hp-nums">
          <label class="field-in"><span>{t('hatchScale')}</span>
            <div class="row gap"><button class="chip" onClick={() => sc > 0 && setScale(String(+(sc / 2).toPrecision(4)))}>÷2</button>
              <input class="search" inputMode="decimal" dir="ltr" value={scale} onInput={(e) => setScale((e.target as HTMLInputElement).value)} />
              <button class="chip" onClick={() => sc > 0 && setScale(String(+(sc * 2).toPrecision(4)))}>×2</button></div>
          </label>
          <label class="field-in"><span>{t('hatchAngle')}</span>
            <div class="row gap"><input class="search" inputMode="decimal" dir="ltr" value={angle} onInput={(e) => setAngle((e.target as HTMLInputElement).value)} />
              {[0, 45, 90].map((a) => <button class={`chip ${an === a ? 'on' : ''}`} onClick={() => setAngle(String(a))}>{a}°</button>)}</div>
          </label>
        </div>
      )}
      <div class="row gap">
        <button class="btn primary" data-act="hatch-apply" disabled={!ok || (mode === 'edit' && !changed)} onClick={() => onApply({ pattern, scale: sc > 0 ? sc : start.scale, angle: Number.isFinite(an) ? (an * Math.PI) / 180 : 0 })}>
          <Icon name="check" size={18} />{mode === 'new' ? t('hatchCreate') : count > 1 ? t('applyToAll') : t('apply')}
        </button>
        {onCancel && <button class="btn" onClick={onCancel}>{t('close')}</button>}
      </div>
    </div>
  );
}
