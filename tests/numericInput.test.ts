import { describe, expect, it } from 'vitest';
import { normalizeNumericDraft, numericDraftValue } from '../src/lib/numericInput';

describe('certificate numeric drafts', () => {
  it('accepts zero, Latin decimals, and Persian digits and separators', () => {
    expect(normalizeNumericDraft('0')).toBe('0');
    expect(numericDraftValue('0')).toBe(0);
    expect(normalizeNumericDraft('4.5')).toBe('4.5');
    expect(numericDraftValue('4.5')).toBe(4.5);
    expect(normalizeNumericDraft('۵۰')).toBe('50');
    expect(numericDraftValue('۵۰')).toBe(50);
    expect(normalizeNumericDraft('٤٫٥')).toBe('4.5');
    expect(numericDraftValue('٤٫٥')).toBe(4.5);
  });

  it('keeps incomplete drafts editable without committing them as zero', () => {
    expect(normalizeNumericDraft('')).toBe('');
    expect(normalizeNumericDraft('1.')).toBe('1.');
    expect(normalizeNumericDraft('.')).toBe('.');
    expect(numericDraftValue('')).toBeNull();
    expect(numericDraftValue('1.')).toBe(1);
    expect(numericDraftValue('.')).toBeNull();
    expect(numericDraftValue('-')).toBeNull();
  });

  it('rejects non-numeric input instead of clearing the editor', () => {
    expect(normalizeNumericDraft('12abc')).toBeNull();
    expect(normalizeNumericDraft('1.2.3')).toBeNull();
    expect(numericDraftValue('not-a-number')).toBeNull();
  });
});
