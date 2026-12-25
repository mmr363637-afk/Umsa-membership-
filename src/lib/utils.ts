import { toGregorian, toJalaali } from 'jalaali-js';
import { resolveImageSource } from './storage';

export { fileToDataUrl, uid } from './files';

// ─── Persian helpers ─────────────────────────────────────────────────────────

const FA_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

export function toFaDigits(input: string | number): string {
  return String(input).replace(/[0-9]/g, (d) => FA_DIGITS[Number(d)]);
}

export function toEnDigits(input: string): string {
  return String(input)
    .replace(/[۰-۹]/g, (d) => String(FA_DIGITS.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
}

const JALALI_MONTHS = [
  'فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور',
  'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند',
];

function gregorianDateParts(value: string): [number, number, number] | null {
  // Date-only values must not shift because of the viewer's timezone.
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (dateOnly) return [Number(dateOnly[1]), Number(dateOnly[2]), Number(dateOnly[3])];
  const date = new Date(value);
  if (isNaN(date.getTime())) return null;
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()];
}

/** ISO date (yyyy-mm-dd) → Jalali string like «۲۵ فروردین ۱۴۰۳» */
export function toJalali(iso: string): string {
  if (!iso) return '—';
  const parts = gregorianDateParts(iso);
  if (!parts) return iso;
  try {
    const j = toJalaali(...parts);
    return `${toFaDigits(j.jd)} ${JALALI_MONTHS[j.jm - 1]} ${toFaDigits(j.jy)}`;
  } catch {
    return iso;
  }
}

/** ISO date → short Jalali yyyy/mm/dd with Persian digits */
export function toJalaliShort(iso: string): string {
  if (!iso) return '—';
  const parts = gregorianDateParts(iso);
  if (!parts) return iso;
  try {
    const j = toJalaali(...parts);
    const mm = String(j.jm).padStart(2, '0');
    const dd = String(j.jd).padStart(2, '0');
    return toFaDigits(`${j.jy}/${mm}/${dd}`);
  } catch {
    return iso;
  }
}

/** Jalali yyyy/mm/dd (Persian or English digits) → ISO date for <input type="date"> */
export function jalaliToIso(jalali: string): string {
  const parts = toEnDigits(jalali).split(/[/-]/).map((p) => p.trim());
  if (parts.length !== 3) return '';
  const [jy, jm, jd] = parts.map(Number);
  if (!jy || !jm || !jd) return '';
  try {
    const g = toGregorian(jy, jm, jd);
    const mm = String(g.gm).padStart(2, '0');
    const dd = String(g.gd).padStart(2, '0');
    return `${g.gy}-${mm}-${dd}`;
  } catch {
    return '';
  }
}

export function isoDateLocal(date: Date): string {
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${mm}-${dd}`;
}

export function todayIso(): string {
  return isoDateLocal(new Date());
}

export function addDaysIso(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return isoDateLocal(date);
}

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    // Non-production fallback for older browsers and unit tests.
    for (let i = 0; i < length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return bytes;
}

/** Short human-friendly verification code, e.g. UMSA-8F3K2Q */
export function genCode(prefix = 'UMSA'): string {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(6);
  let s = '';
  for (const byte of bytes) s += chars[byte % chars.length];
  return `${prefix}-${s}`;
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function downloadText(text: string, filename: string, mime = 'application/json') {
  downloadBlob(new Blob([text], { type: `${mime};charset=utf-8` }), filename);
}

/** Sanitize a filename (Persian-safe) */
export function safeFilename(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, '-').trim() || 'file';
}

export async function loadImage(src: string): Promise<HTMLImageElement> {
  const resolved = await resolveImageSource(src);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = resolved;
  });
}

export function fullName(m: { first_name: string; last_name: string }): string {
  return `${m.first_name} ${m.last_name}`.trim();
}

export function initials(m: { first_name: string; last_name: string }): string {
  return `${m.first_name?.[0] ?? ''}${m.last_name?.[0] ?? ''}`;
}
