import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  authErrorMessage,
  createCardRequest,
  createCommittee,
  createMember,
  createMessage,
  getSession,
  importMembers,
  issueCertificate,
  seedDemoData,
  signIn,
  signOut,
  signUp,
  listCardRequests,
  listMessages,
  reviewCardRequest,
  updateActivity,
  updateActivityPhotos,
  updateCard,
  updateCertificate,
  updateOwnMember,
  updateMember,
  updateProfile,
} from '../src/lib/db';
import { loadLocalState, updateLocalState } from '../src/lib/localDb';
import { buildSeedState } from '../src/lib/seed';
import { toEnDigits, toFaDigits } from '../src/lib/utils';
import type { NewMember, SelfMemberPatch } from '../src/lib/types';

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

  it('rejects PUB as a new committee code while retaining AVECINA', async () => {
    await seedDemoData();
    const input = { ...loadLocalState().committees[0], name: 'PUB' };
    await expect(createCommittee(input)).rejects.toThrow('AVECINA');
  });

  it('allows only personal fields in a member self-edit', async () => {
    await seedDemoData();
    const demo = loadLocalState();
    const login = demo.profiles.find((profile) => profile.email === 'member@umsa.ir')!;
    const member = demo.members.find((item) => item.id === login.member_id)!;
    await signIn('member@umsa.ir', 'member123');
    await updateOwnMember(member.id, {
      first_name: 'نام فرضی',
      phone: '09120000000',
      bio: 'زندگی‌نامهٔ کاملاً فرضی برای تست',
    });
    const updated = loadLocalState().members.find((item) => item.id === member.id)!;
    expect(updated.first_name).toBe('نام فرضی');
    expect(updated.phone).toBe('09120000000');
    expect(updated.membership_number).toBe(member.membership_number);
    expect(updated.committee_id).toBe(member.committee_id);
    expect(updated.position).toBe(member.position);
    expect(updated.is_active).toBe(member.is_active);
    await expect(updateOwnMember(member.id, {
      membership_number: 'NOT-ALLOWED',
    } as unknown as SelfMemberPatch)).rejects.toThrow('مدیر');
    for (const patch of [
      { committee_id: 'not-allowed' },
      { position: 'not-allowed' },
      { is_active: false },
    ] as unknown as SelfMemberPatch[]) {
      await expect(updateOwnMember(member.id, patch)).rejects.toThrow('مدیر');
    }
    const other = demo.members.find((item) => item.id !== member.id)!;
    await expect(updateOwnMember(other.id, { bio: 'تلاش برای ویرایش دیگری' })).rejects.toThrow('فقط');
  });

  it('keeps linked-member self-edit available after an admin role change', async () => {
    await seedDemoData();
    const demo = loadLocalState();
    const login = demo.profiles.find((profile) => profile.email === 'member@umsa.ir')!;
    const member = demo.members.find((item) => item.id === login.member_id)!;
    await signIn('admin@umsa.ir', 'admin123');
    await updateProfile(login.id, { role: 'committee_head' });
    await signOut();
    await signIn('member@umsa.ir', 'member123');
    await updateOwnMember(member.id, { phone: '09121111111' });
    expect(loadLocalState().members.find((item) => item.id === member.id)?.phone).toBe('09121111111');
    expect(loadLocalState().profiles.find((item) => item.id === login.id)?.role).toBe('committee_head');
  });

  it('persists multiple committee memberships without losing them on later edits', async () => {
    await seedDemoData();
    const state = loadLocalState();
    const member = state.members[0];
    const [first, second] = state.committees;
    await updateMember(member.id, { committee_id: first.id, committee_ids: [first.id, second.id] });
    await updateMember(member.id, { position: 'مسئول فرضی' });
    const updated = loadLocalState().members.find((item) => item.id === member.id)!;
    expect(updated.committee_id).toBe(first.id);
    expect(updated.committee_ids).toEqual([first.id, second.id]);
    expect(updated.position).toBe('مسئول فرضی');
  });

  it('does not erase committee assignments from partial or legacy patches', async () => {
    await seedDemoData();
    const state = loadLocalState();
    const member = state.members[0];
    const [first, second] = state.committees;
    await updateMember(member.id, { committee_id: first.id, committee_ids: [first.id, second.id] });
    await updateMember(member.id, { committee_id: second.id });
    let updated = loadLocalState().members.find((item) => item.id === member.id)!;
    expect(updated.committee_id).toBe(second.id);
    expect(updated.committee_ids).toEqual([second.id, first.id]);
    await updateMember(member.id, { committee_ids: undefined });
    expect(loadLocalState().members.find((item) => item.id === member.id)?.committee_ids)
      .toEqual([second.id, first.id]);

    // Simulate a row written before committee_ids existed. An empty array
    // alone must not discard the legacy primary assignment.
    updateLocalState((current) => {
      const target = current.members.find((item) => item.id === member.id)!;
      target.committee_id = first.id;
      target.committee_ids = [];
    });
    await updateMember(member.id, { committee_ids: [] });
    updated = loadLocalState().members.find((item) => item.id === member.id)!;
    expect(updated.committee_id).toBe(first.id);
    expect(updated.committee_ids).toEqual([first.id]);

    // The complete form payload is still an explicit way to clear all sets.
    await updateMember(member.id, { committee_id: null, committee_ids: [] });
    updated = loadLocalState().members.find((item) => item.id === member.id)!;
    expect(updated.committee_id).toBeNull();
    expect(updated.committee_ids).toEqual([]);
  });

  it('retains legacy profile committee assignments during partial updates', async () => {
    await seedDemoData();
    const state = loadLocalState();
    const profile = state.profiles.find((item) => item.role === 'committee_head') ?? state.profiles[0];
    const committee = state.committees[0];
    updateLocalState((current) => {
      const target = current.profiles.find((item) => item.id === profile.id)!;
      target.committee_id = committee.id;
      target.committee_ids = [];
    });
    await updateProfile(profile.id, { full_name: 'نام فرضی مدیر' });
    let updated = loadLocalState().profiles.find((item) => item.id === profile.id)!;
    expect(updated.committee_id).toBe(committee.id);
    expect(updated.committee_ids).toEqual([]);
    await updateProfile(profile.id, { committee_ids: [] });
    updated = loadLocalState().profiles.find((item) => item.id === profile.id)!;
    expect(updated.committee_id).toBe(committee.id);
    expect(updated.committee_ids).toEqual([committee.id]);
  });

  it('keeps activity photo references with the activity archive', async () => {
    await seedDemoData();
    const activity = loadLocalState().activities[0];
    const fictitiousPhoto = 'data:image/png;base64,ZnJpZG5seS1mYWN0aWN0aW9ucw==';
    await updateActivity(activity.id, { photo_urls: [fictitiousPhoto] });
    expect(loadLocalState().activities.find((item) => item.id === activity.id)?.photo_urls).toEqual([fictitiousPhoto]);
    expect(loadLocalState().activities.find((item) => item.id === activity.id)?.title).toBe(activity.title);
  });

  it('changes only the activity photo archive through the narrow operation', async () => {
    await seedDemoData();
    const activity = loadLocalState().activities[0];
    const photo = 'umsa-storage:activities/activity-test/photo.png';
    await updateActivityPhotos(activity.id, [photo]);
    const updated = loadLocalState().activities.find((item) => item.id === activity.id)!;
    expect(updated.photo_urls).toEqual([photo]);
    expect(updated.title).toBe(activity.title);
    expect(updated.status).toBe(activity.status);
    expect(updated.committee_id).toBe(activity.committee_id);
  });

  it('persists card requests and one-to-one member/admin messages', async () => {
    await seedDemoData();
    const demo = loadLocalState();
    const login = demo.profiles.find((profile) => profile.email === 'member@umsa.ir')!;
    const member = demo.members.find((item) => item.id === login.member_id)!;
    const oldCard = demo.cards.find((card) => card.member_id === member.id);
    if (oldCard) await updateCard(oldCard.id, { status: 'revoked' });
    await signIn('member@umsa.ir', 'member123');
    const request = await createCardRequest({ member_id: member.id, note: 'درخواست فرضی کارت' });
    expect(request.status).toBe('pending');
    await expect(createCardRequest({ member_id: member.id, note: 'تکراری' })).rejects.toThrow('قبلاً');
    await createMessage({ member_id: member.id, sender_profile_id: login.id, body: 'سلام مدیر، این پیام فرضی است' });
    expect((await listCardRequests()).every((item) => item.member_id === member.id)).toBe(true);
    expect((await listMessages()).every((item) => item.member_id === member.id)).toBe(true);

    await signOut();
    await signIn('admin@umsa.ir', 'admin123');
    expect((await listCardRequests()).some((item) => item.id === request.id)).toBe(true);
    await reviewCardRequest(request.id, 'approved');
    expect(loadLocalState().card_requests.find((item) => item.id === request.id)?.status).toBe('approved');
    await createMessage({ member_id: member.id, sender_profile_id: loadLocalState().profiles.find((p) => p.email === 'admin@umsa.ir')!.id, body: 'پاسخ مدیر فرضی' });
    expect((await listMessages()).some((item) => item.body === 'پاسخ مدیر فرضی')).toBe(true);

    await signOut();
    await signIn('member@umsa.ir', 'member123');
    expect((await listMessages()).map((item) => item.body)).toEqual([
      'سلام مدیر، این پیام فرضی است',
      'پاسخ مدیر فرضی',
    ]);
  });
});
