import { describe, expect, it } from 'vitest';
import { genCode, isoDateLocal, jalaliToIso, toEnDigits, toFaDigits, toJalali, toJalaliShort } from '../src/lib/utils';

describe('Persian utilities', () => {
  it('converts Persian and Arabic digits in both directions', () => {
    expect(toFaDigits('123')).toBe('۱۲۳');
    expect(toEnDigits('۱۲۳')).toBe('123');
    expect(toEnDigits('١٢٣')).toBe('123');
  });

  it('round-trips Gregorian and Jalali dates', () => {
    const iso = '2026-06-17';
    const jalali = toJalaliShort(iso);
    expect(jalali).toMatch(/^[۰-۹]{4}\/[۰-۹]{2}\/[۰-۹]{2}$/);
    expect(jalaliToIso(jalali)).toBe(iso);
  });

  it('keeps date-only values stable and uses local dates for timestamps', () => {
    const local = new Date(2026, 5, 17, 23, 30);
    expect(isoDateLocal(local)).toBe('2026-06-17');
    expect(toJalali(local.toISOString())).toBe(toJalali('2026-06-17'));
    expect(toJalali('2026-06-17')).toBe(toJalali('2026-06-17T00:00:00'));
  });

  it('creates prefixed verification codes', () => {
    expect(genCode()).toMatch(/^UMSA-[A-Z2-9]{6}$/);
    expect(genCode('CARD')).toMatch(/^CARD-[A-Z2-9]{6}$/);
  });
});
