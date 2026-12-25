import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  authErrorMessage,
  createMember,
  getSession,
  importMembers,
  issueCertificate,
  seedDemoData,
  signIn,
  signOut,
  signUp,
  updateCertificate,
} from '../src/lib/db';
import { loadLocalState } from '../src/lib/localDb';
import { buildSeedState } from '../src/lib/seed';
import { toEnDigits, toFaDigits } from '../src/lib/utils';
import type { NewMember } from '../src/lib/types';

class MemoryStorage {
  private values = new Map<string, string>();
  get length() { return this.values.size; }
  clear() { this.values.clear(); }
  getItem(key: string) { return this.values.get(key) ?? null; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  removeItem(key: string) { this.values.delete(key); }
  setItem(key: string, value: string) { this.values.set(key, String(value)); }
}

const storage = new MemoryStorage();
vi.stubGlobal('localStorage', storage);

beforeEach(() => {
  storage.clear();
});

describe('local data layer', () => {
  it('keeps data after logout and restores the demo session on next login', async () => {
    const session = await signIn('admin@umsa.ir', 'admin123');
    expect(session.profile.role).toBe('super_admin');
    expect(loadLocalState().members.length).toBeGreaterThan(0);
    await signOut();
    expect(await getSession()).toBeNull();
    expect(loadLocalState().members.length).toBeGreaterThan(0);
    const again = await signIn('admin@umsa.ir', 'admin123');
    expect(again.profile.email).toBe('admin@umsa.ir');
  });

  it('rejects duplicate student or membership numbers', async () => {
    await seedDemoData();
    const existing = loadLocalState().members[0];
    const input: NewMember = { ...existing };
    await expect(createMember(input)).rejects.toThrow('تکراری');
  });

  it('skips normalized duplicate rows during member import', async () => {
    await seedDemoData();
    const existing = loadLocalState().members[0];
    const input: NewMember = {
      ...existing,
      student_number: toEnDigits(existing.student_number),
      membership_number: '',
    };
    await expect(importMembers([input])).resolves.toEqual({ inserted: 0, skipped: 1 });
  });

  it('preserves the verification code while editing and reissuing a certificate', async () => {
    await seedDemoData();
    const certificate = loadLocalState().certificates[0];
    await updateCertificate(certificate.id, { person_name: 'نام اصلاح‌شده', status: 'void' });
    let updated = loadLocalState().certificates.find((item) => item.id === certificate.id);
    expect(updated?.person_name).toBe('نام اصلاح‌شده');
    expect(updated?.status).toBe('void');
    expect(updated?.code).toBe(certificate.code);
    expect(updated?.letter_number).toBe(certificate.letter_number);
    await updateCertificate(certificate.id, { status: 'issued' });
    updated = loadLocalState().certificates.find((item) => item.id === certificate.id);
    expect(updated?.status).toBe('issued');
    expect(updated?.code).toBe(certificate.code);
  });

  it('issues certificates with distinct verification codes', async () => {
    await seedDemoData();
    const state = loadLocalState();
    const input = {
      activity_id: state.activities[0].id,
      member_id: null,
      person_name: 'کاربر آزمایشی',
      letter_number: '49058',
      template_id: state.templates[0].id,
      recipient_type: 'participant' as const,
      role: 'شرکت‌کننده',
      issue_date: '2026-06-25',
      created_by: null,
    };
    const first = await issueCertificate(input);
    const second = await issueCertificate(input);
    expect(first.code).not.toBe(second.code);
  });

  it('explains Supabase login errors in Persian', () => {
    expect(authErrorMessage(new Error('Invalid login credentials'))).toContain('رمز عبور');
    expect(authErrorMessage(new Error('Email not confirmed'))).toContain('تأیید نشده');
  });

  it('accepts a linked student number on a fresh local demo', async () => {
    const demo = buildSeedState();
    const profile = demo.profiles.find((p) => p.email === 'member@umsa.ir')!;
    const member = demo.members.find((m) => m.id === profile.member_id)!;
    const session = await signIn(member.student_number, 'member123');
    expect(session.profile.email).toBe('member@umsa.ir');
  });

  it('normalizes Latin digits in a local student number', async () => {
    const demo = buildSeedState();
    const profile = demo.profiles.find((p) => p.email === 'member@umsa.ir')!;
    const member = demo.members.find((m) => m.id === profile.member_id)!;
    const latinNumber = member.student_number
      .replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)));
    const session = await signIn(latinNumber, 'member123');
    expect(session.profile.email).toBe('member@umsa.ir');
  });

  it('does not guess between profiles linked to one student number', async () => {
    await seedDemoData();
    const state = loadLocalState();
    await expect(signIn(state.members[0].student_number, 'admin123')).rejects.toThrow('چند حساب');
  });

  it('creates and links a new member during local registration', async () => {
    await seedDemoData();
    const before = loadLocalState();
    const studentNumber = '1400999999';
    const session = await signUp(
      'New.User@umsa.ir',
      'newpass',
      'کاربر جدید',
      toFaDigits(studentNumber),
    );
    const state = loadLocalState();
    const member = state.members.find((m) => m.id === session.profile.member_id);
    expect(session.profile.email).toBe('new.user@umsa.ir');
    expect(session.profile.role).toBe('member');
    expect(member?.student_number).toBe(studentNumber);
    expect(member?.first_name).toBe('کاربر');
    expect(member?.last_name).toBe('جدید');
    expect(state.members).toHaveLength(before.members.length + 1);
  });

  it('rejects a duplicate registration student number across digit formats', async () => {
    await seedDemoData();
    const existing = loadLocalState().members[0];
    await expect(signUp(
      'other@umsa.ir',
      'newpass',
      'کاربر دیگر',
      toEnDigits(existing.student_number),
    )).rejects.toThrow('قبلاً');
    expect(loadLocalState().profiles.some((p) => p.email === 'other@umsa.ir')).toBe(false);
  });
});
