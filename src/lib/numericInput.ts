import { toEnDigits } from './utils';

/**
 * Normalize the draft without turning an incomplete value into zero.
 * Persian and Arabic digits, plus the Persian decimal separator, are accepted
 * because the certificate editor is used with a Persian keyboard.
 */
export function normalizeNumericDraft(raw: string): string | null {
  const normalized = toEnDigits(raw)
    .replace(/٫/g, '.')
    .replace(/[\s\u00a0]/g, '');
  if (normalized === '-') return normalized;
  // Keep transient states such as "1.", "." and "-." editable. They are not
  // committed as numbers until a complete numeric value is available.
  return /^-?(?:\d+\.?\d*|\.\d*)?$/.test(normalized) ? normalized : null;
}

/** Return a finite number only for a complete draft; zero is a valid value. */
export function numericDraftValue(raw: string): number | null {
  const normalized = normalizeNumericDraft(raw);
  if (normalized === null || normalized === '' || normalized === '-'
    || normalized === '.' || normalized === '-.') return null;
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}
