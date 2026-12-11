import { describe, expect, it } from 'vitest';
import { parseRange, resolveRange, type Preset } from '@/components/dash/RangePicker';

const presets: Preset[] = [
  { id: 'all', label: 'Since entry', from: null },
  { id: '1m', label: '1 month', from: '2026-10-09' },
  { id: '5y', label: '5Y', from: '2021-11-09', disabled: true },
];

describe('chart range picker', () => {
  it('reads presets and custom ranges from the link, and ignores junk', () => {
    expect(parseRange('1M')).toEqual({ id: '1m' });
    expect(parseRange('2026-01-01_2026-06-30')).toEqual({ from: '2026-01-01', to: '2026-06-30' });
    expect(parseRange('2026-06-30_2026-01-01')).toBeNull();
    expect(parseRange('2026-01-01_nope')).toBeNull();
    expect(parseRange('<script>')).toBeNull();
    expect(parseRange(null)).toBeNull();
  });

  it('keeps custom dates inside the data and says when the start was cut', () => {
    const w = resolveRange({ from: '2025-01-01', to: '2027-01-01' }, presets, '2026-05-13', '2026-11-09', 'all');
    expect(w).toMatchObject({ from: '2026-05-13', to: '2026-11-09', custom: true, clippedFrom: '2026-05-13' });
    const ok = resolveRange({ from: '2026-07-01', to: '2026-09-30' }, presets, '2026-05-13', '2026-11-09', 'all');
    expect(ok).toMatchObject({ from: '2026-07-01', to: '2026-09-30', clippedFrom: null, label: '1 Jul 2026 to 30 Sep 2026' });
  });

  it('falls back from unknown or unavailable presets', () => {
    expect(resolveRange({ id: '1m' }, presets, '2026-05-13', '2026-11-09', 'all')).toMatchObject({ from: '2026-10-09', label: '1 month' });
    expect(resolveRange({ id: '5y' }, presets, '2026-05-13', '2026-11-09', 'all')).toMatchObject({ from: '2026-05-13', label: 'Since entry' });
    expect(resolveRange({ id: 'zzz' }, presets, '2026-05-13', '2026-11-09', 'all').label).toBe('Since entry');
  });
});
