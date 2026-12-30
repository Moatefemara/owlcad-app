import { describe, it, expect } from 'vitest';
import { sanitize, DEFAULTS } from '../src/settings';

describe('settings saved by 2.7 open in 2.8', () => {
  it('keeps every choice, turns only the old default yellow into steel, and shows What\'s new once', () => {
    const saved27 = { ...DEFAULTS, v: 6, accent: '#FFD166', uiTheme: 'midnight', lang: 'en', toolbar: ['select', 'draw', 'qto'], seenVersion: '2.7.0', loupe: false };
    const s: any = sanitize(saved27 as any);
    expect(s.accent).toBe('#DADDE1');
    expect(s.uiTheme).toBe('midnight');
    expect(s.lang).toBe('en');
    expect(s.toolbar).toEqual(['select', 'draw', 'qto']);
    expect(s.seenVersion).toBe('2.7.0');
    expect(s.v).toBe(7);
  });
  it('keeps an accent the person picked', () => {
    const s: any = sanitize({ ...DEFAULTS, v: 6, accent: '#4DD0E1' } as any);
    expect(s.accent).toBe('#4DD0E1');
  });
});
