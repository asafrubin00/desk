import { describe, expect, it } from 'vitest';
import { squarify } from '@/lib/treemap';

describe('treemap', () => {
  it('fills the space, areas in proportion, no overlaps', () => {
    const vals = [30, 20, 12, 10, 8, 6, 5, 4, 3, 2];
    const boxes = squarify(vals.map((v, i) => ({ value: v, data: i })), 0, 0, 600, 400);
    expect(boxes).toHaveLength(vals.length);
    const total = vals.reduce((a, b) => a + b, 0);
    for (const b of boxes) {
      expect(b.w * b.h).toBeCloseTo((vals[b.data] / total) * 600 * 400, 3);
      expect(b.x).toBeGreaterThanOrEqual(-1e-9);
      expect(b.y).toBeGreaterThanOrEqual(-1e-9);
      expect(b.x + b.w).toBeLessThanOrEqual(600 + 1e-6);
      expect(b.y + b.h).toBeLessThanOrEqual(400 + 1e-6);
    }
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i], b = boxes[j];
        const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
        const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        expect(ox > 1e-6 && oy > 1e-6).toBe(false);
      }
    // Reasonably square: no box thinner than 1:6 for this spread.
    for (const b of boxes) expect(Math.max(b.w / b.h, b.h / b.w)).toBeLessThan(6);
  });
  it('ignores empty and zero items', () => {
    expect(squarify([{ value: 0, data: 'a' }], 0, 0, 10, 10)).toHaveLength(0);
    expect(squarify([], 0, 0, 10, 10)).toHaveLength(0);
  });
});
