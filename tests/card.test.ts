import { describe, expect, it } from 'vitest';
import { CARD_H, CARD_PDF_HEIGHT, CARD_PDF_WIDTH, CARD_W, membershipCardDisplayName } from '../src/lib/card';
import type { Member } from '../src/lib/types';

describe('portrait membership card geometry', () => {
  it('keeps the 1400 × 1750 portrait canvas and 4:5 ratio', () => {
    expect(CARD_W).toBe(1400);
    expect(CARD_H).toBe(1750);
    expect(CARD_W / CARD_H).toBeCloseTo(0.8);
  });

  it('exports a portrait PDF page measuring 85.6 × 107 mm', () => {
    const widthMm = (CARD_PDF_WIDTH / 72) * 25.4;
    const heightMm = (CARD_PDF_HEIGHT / 72) * 25.4;
    expect(widthMm).toBeCloseTo(85.6, 5);
    expect(heightMm).toBeCloseTo(107, 5);
    expect(heightMm).toBeGreaterThan(widthMm);
  });

  it('uses an editable Latin name and keeps the Persian fallback for legacy members', () => {
    const member = { first_name: 'مهدی', last_name: 'محمد رحیمی' } as Member;
    expect(membershipCardDisplayName(member)).toBe('مهدی محمد رحیمی');
    expect(membershipCardDisplayName({
      ...member, first_name_en: 'Mahdi', last_name_en: 'Mohammad Rahimi',
    })).toBe('Mahdi Mohammad Rahimi');
  });
});
