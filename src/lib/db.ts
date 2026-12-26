// ─── Data layer ──────────────────────────────────────────────────────────────
// Works in two modes:
//  1. Supabase mode (when VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY are set)
//  2. Local mode (localStorage) — fully functional offline/demo mode
//
// All pages talk to this module only.

import type {
  Activity,
  ActivityEvaluation,
  ActivityPerson,
  AdminMessage,
  CardRequest,
  Certificate,
  CertificateTemplate,
  Committee,
  DbState,
  EvaluationCriterion,
  EvaluationCriterionInput,
  EvaluationScore,
  EvaluationScoreInput,
  Member,
  MemberRecord,
  MembershipCard,
  NewActivity,
  NewActivityPerson,
  NewAdminMessage,
  NewCardRequest,
  NewCertificate,
  NewMember,
  NewRecord,
  NewTemplate,
  Profile,
  PublicCertificate,
  PublicMembership,
  Role,
  SelfMemberPatch,
} from './types';
import { getSupabase, isSupabaseConfigured, siteUrl } from './supabase';
import {
  clearLocalPasswords,
  loadLocalPasswords,
  loadLocalState,
  saveLocalPassword,
  saveLocalState,
  updateLocalState,
} from './localDb';
import { DEMO_COMMITTEES, DEMO_PASSWORDS, buildSeedState, defaultTemplates } from './seed';
import { evaluationTotal } from './evaluations';
import { genCode, toEnDigits, todayIso, uid } from './utils';
import { canManageEvaluation, committeeIdsOf, isOwnMemberProfile, sharesProfileCommittee } from './permissions';
import { clearImageCache } from './storage';

export { isSupabaseConfigured };

// Keep UMSA tables separate from any other application in the same project.
const umsaTable = (name: string) => `umsa_${name}`;

// ─── Auth ────────────────────────────────────────────────────────────────────

export interface SessionUser {
  profile: Profile;
  email: string;
}

const LOCAL_SESSION_KEY = 'umsa-local-session';
const LOCAL_EMPTY_KEY = 'umsa-local-empty';

export class EmailConfirmationRequiredError extends Error {
  constructor() {
    super('ثبت‌نام انجام شد؛ برای ورود ابتدا ایمیل خود را تأیید کنید.');
    this.name = 'EmailConfirmationRequiredError';
  }
}

/** Keep Supabase's technical errors out of the Persian login form. */
export function authErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  if (/invalid login credentials/i.test(message)) {
    return 'ایمیل/شماره دانشجویی یا رمز عبور نادرست است.';
  }
  if (/email not confirmed/i.test(message)) {
    return 'ایمیل شما هنوز تأیید نشده است. ایمیل تأیید را بررسی کنید و سپس تلاش کنید.';
  }
  if (/user not found/i.test(message)) {
    return 'کاربری با این ایمیل یا شماره دانشجویی در این پروژه یافت نشد.';
  }
  return message || 'خطا در ورود';
}

function normalizeStudentNumber(value: string): string {
  return toEnDigits(value).replace(/[\s-]/g, '');
}

function splitName(value: string): [string, string] {
  const parts = value.trim().split(/\s+/).filter(Boolean);
  const first = parts.shift() ?? '';
  return [first, parts.join(' ')];
}

function hasPersianText(value: string): boolean {
  return /[\u0600-\u06FF]/.test(value);
}

async function completeSignIn(
  sb: NonNullable<ReturnType<typeof getSupabase>>,
  userId: string,
  email: string,
): Promise<SessionUser> {
  const profile = await fetchProfileById(userId);
  if (!profile) {
    await sb.auth.signOut();
    throw new Error('پروفایل کاربری یافت نشد. با مدیر سیستم تماس بگیرید.');
  }
  if (!profile.is_active) {
    await sb.auth.signOut();
    throw new Error('حساب کاربری شما غیرفعال شده است.');
  }
  if (profile.role === 'super_admin') await ensureBaseData();
  return { profile, email };
}

export async function signIn(identifier: string, password: string): Promise<SessionUser> {
  clearImageCache();
  const loginIdentifier = identifier.trim();
  if (!loginIdentifier) throw new Error('ایمیل یا شماره دانشجویی را وارد کنید.');
  const sb = getSupabase();
  if (sb) {
    let userId: string;
    let loginEmail = loginIdentifier;
    if (loginIdentifier.includes('@')) {
      const { data, error } = await sb.auth.signInWithPassword({ email: loginIdentifier, password });
      if (error) throw new Error(authErrorMessage(error));
      userId = data.user.id;
      loginEmail = data.user.email ?? loginIdentifier;
    } else {
      // Student numbers are resolved only inside the server function. The
      // browser never receives member/profile rows or an email on failure.
      const { data, error } = await sb.functions.invoke('umsa-login', {
        body: { identifier: loginIdentifier, password },
      });
      if (error || !data?.access_token || !data?.refresh_token || !data?.user_id) {
        throw new Error(authErrorMessage(new Error('Invalid login credentials')));
      }
      const { error: sessionError } = await sb.auth.setSession({
        access_token: data.access_token,
        refresh_token: data.refresh_token,
      });
      if (sessionError) throw new Error(authErrorMessage(sessionError));
      const { data: userData, error: userError } = await sb.auth.getUser();
      if (userError || !userData.user) {
        throw new Error(authErrorMessage(new Error('Invalid login credentials')));
      }
      userId = userData.user.id;
      loginEmail = userData.user.email ?? '';
    }
    return completeSignIn(sb, userId, loginEmail);
  }
  // Local mode. Seed the bundled demo accounts only when the local database
  // is still untouched; an explicitly cleared database stays empty.
  const emailIdentifier = loginIdentifier.toLowerCase();
  let state = loadLocalState();
  if (state.profiles.length === 0 && !localStorage.getItem(LOCAL_EMPTY_KEY)) {
    let shouldSeed = DEMO_PASSWORDS[emailIdentifier] === password;
    if (!shouldSeed && !loginIdentifier.includes('@')) {
      // A fresh browser also supports a bundled demo student number. Build
      // only the in-memory fixture for matching; never seed real Supabase data.
      const demoState = buildSeedState();
      const studentNumber = normalizeStudentNumber(loginIdentifier);
      const demoMemberIds = new Set(
        demoState.members
          .filter((m) => normalizeStudentNumber(m.student_number) === studentNumber)
          .map((m) => m.id),
      );
      shouldSeed = demoState.profiles.some(
        (p) =>
          p.member_id &&
          demoMemberIds.has(p.member_id) &&
          DEMO_PASSWORDS[p.email.toLowerCase()] === password,
      );
    }
    if (shouldSeed) {
      await seedDemoData();
      state = loadLocalState();
    }
  }
  const passwords = loadLocalPasswords();
  let profile = state.profiles.find((p) => p.email.toLowerCase() === emailIdentifier);
  if (!profile) {
    const studentNumber = normalizeStudentNumber(loginIdentifier);
    if (!studentNumber) throw new Error('ایمیل یا شماره دانشجویی را وارد کنید.');
    const memberIds = new Set(
      state.members
        .filter((m) => normalizeStudentNumber(m.student_number) === studentNumber)
        .map((m) => m.id),
    );
    const matches = state.profiles.filter((p) => p.member_id && memberIds.has(p.member_id));
    if (matches.length > 1) {
      throw new Error('این شماره با چند حساب مرتبط است؛ لطفاً با ایمیل وارد شوید.');
    }
    profile = matches[0];
  }
  if (!profile) throw new Error('کاربری با این ایمیل یا شماره دانشجویی یافت نشد.');
  if (passwords[profile.email.toLowerCase()] !== password) throw new Error('رمز عبور اشتباه است.');
  if (!profile.is_active) throw new Error('حساب کاربری شما غیرفعال شده است.');
  localStorage.setItem(LOCAL_SESSION_KEY, profile.email.toLowerCase());
  return { profile, email: profile.email };
}

export async function signUp(
  email: string,
  password: string,
  fullName: string,
  studentNumber: string,
  englishFullName = '',
): Promise<SessionUser> {
  const normalizedEmail = email.trim().toLowerCase();
  const normalizedFullName = fullName.trim();
  const normalizedStudentNumber = normalizeStudentNumber(studentNumber);
  const normalizedEnglishFullName = englishFullName.trim()
    || (!hasPersianText(normalizedFullName) ? normalizedFullName : '');
  if (!normalizedEmail || !normalizedFullName || !normalizedStudentNumber) {
    throw new Error('نام، ایمیل و شماره دانشجویی را تکمیل کنید.');
  }
  const [englishFirstName, englishLastName] = splitName(normalizedEnglishFullName);

  const sb = getSupabase();
  if (sb) {
    const { data, error } = await sb.auth.signUp({
      email: normalizedEmail,
      password,
      options: {
        data: {
          full_name: normalizedFullName,
          full_name_en: normalizedEnglishFullName,
          first_name_en: englishFirstName,
          last_name_en: englishLastName,
          app: 'umsa',
          student_number: normalizedStudentNumber,
        },
        emailRedirectTo: siteUrl(),
      },
    });
    if (error) {
      if (isDuplicateError(error)) {
        throw new Error('این ایمیل یا شماره دانشجویی قبلاً ثبت شده است.');
      }
      throw new Error(error.message);
    }
    if (!data.user) throw new Error('ثبت‌نام انجام نشد؛ لطفاً دوباره تلاش کنید.');
    if (!data.session) throw new EmailConfirmationRequiredError();
    const profile = await fetchProfileById(data.user.id);
    if (!profile) throw new Error('پروفایل کاربری ساخته نشد. با مدیر سیستم تماس بگیرید.');
    if (profile.role === 'super_admin') await ensureBaseData();
    return { profile, email: data.user.email ?? normalizedEmail };
  }

  const state = loadLocalState();
  if (state.profiles.some((p) => p.email.toLowerCase() === normalizedEmail)) {
    throw new Error('این ایمیل قبلاً ثبت شده است.');
  }
  if (state.members.some((m) => normalizeStudentNumber(m.student_number) === normalizedStudentNumber)) {
    throw new Error('این شماره دانشجویی قبلاً ثبت شده است.');
  }

  const isFirst = state.profiles.length === 0;
  const now = new Date().toISOString();
  const [firstName, lastName] = splitName(normalizedFullName);
  const member: Member = {
    id: uid(),
    first_name: firstName,
    last_name: lastName,
    first_name_en: englishFirstName,
    last_name_en: englishLastName,
    student_number: normalizedStudentNumber,
    membership_number: '',
    entry_year: '',
    phone: '',
    email: normalizedEmail,
    avatar_url: '',
    committee_id: null,
    position: '',
    is_active: true,
    bio: '',
    created_at: now,
    updated_at: now,
  };
  const profile: Profile = {
    id: uid(),
    email: normalizedEmail,
    full_name: normalizedFullName,
    role: isFirst ? 'super_admin' : 'member',
    committee_id: null,
    member_id: member.id,
    is_active: true,
    created_at: now,
  };
  updateLocalState((s) => {
    s.members.push(member);
    s.profiles.push(profile);
  });
  if (isFirst) await ensureBaseData();
  saveLocalPassword(normalizedEmail, password);
  localStorage.removeItem(LOCAL_EMPTY_KEY);
  localStorage.setItem(LOCAL_SESSION_KEY, normalizedEmail);
  return { profile, email: normalizedEmail };
}

export async function signOut(): Promise<void> {
  clearImageCache();
  const sb = getSupabase();
  if (sb) {
    await sb.auth.signOut();
    return;
  }
  localStorage.removeItem(LOCAL_SESSION_KEY);
}

export async function getSession(): Promise<SessionUser | null> {
  const sb = getSupabase();
  if (sb) {
    const { data } = await sb.auth.getSession();
    if (!data.session) return null;
    const profile = await fetchProfileById(data.session.user.id);
    if (!profile || !profile.is_active) {
      await sb.auth.signOut();
      clearImageCache();
      return null;
    }
    if (profile.role === 'super_admin') await ensureBaseData();
    return { profile, email: data.session.user.email ?? '' };
  }
  const email = localStorage.getItem(LOCAL_SESSION_KEY);
  if (!email) return null;
  const state = loadLocalState();
  const profile = state.profiles.find((p) => p.email.toLowerCase() === email);
  if (!profile || !profile.is_active) {
    localStorage.removeItem(LOCAL_SESSION_KEY);
    return null;
  }
  return { profile, email };
}

async function fetchProfileById(id: string): Promise<Profile | null> {
  const sb = getSupabase();
  if (!sb) return null;
  const { data, error } = await sb.from(umsaTable('profiles')).select('*').eq('id', id).single();
  if (error || !data) return null;
  return data as Profile;
}

let baseDataPromise: Promise<void> | null = null;

function isDuplicateError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /duplicate|unique|تکراری/i.test(message);
}

/** Create non-personal base configuration for a new Supabase installation. */
async function initializeBaseData(): Promise<void> {
  const sb = getSupabase();
  if (!sb) {
    const state = loadLocalState();
    if (state.committees.length === 0) {
      for (const committee of DEMO_COMMITTEES) {
        try {
          await createCommittee({ ...committee, is_active: true });
        } catch (error) {
          if (!isDuplicateError(error)) throw error;
        }
      }
    }
    if (state.templates.length === 0) {
      for (const template of defaultTemplates()) {
        await createTemplate({
          name: template.name,
          type: template.type,
          background_url: template.background_url,
          layout: template.layout,
          is_default: template.is_default,
        });
      }
    }
    return;
  }
  const [committees, templates] = await Promise.all([listCommittees(), listTemplates()]);
  if (committees.length === 0) {
    for (const committee of DEMO_COMMITTEES) {
      try {
        await createCommittee({ ...committee, is_active: true });
      } catch (error) {
        if (!isDuplicateError(error)) throw error;
      }
    }
  }
  if (templates.length === 0) {
    for (const template of defaultTemplates()) {
      try {
        await createTemplate({
          name: template.name,
          type: template.type,
          background_url: template.background_url,
          layout: template.layout,
          is_default: template.is_default,
        });
      } catch (error) {
        if (!isDuplicateError(error)) throw error;
      }
    }
  }
}

/** Share one initialization promise across StrictMode and concurrent callers. */
async function ensureBaseData(): Promise<void> {
  if (!baseDataPromise) {
    baseDataPromise = initializeBaseData().catch((error) => {
      baseDataPromise = null;
      throw error;
    });
  }
  return baseDataPromise;
}

// ─── Generic state access ────────────────────────────────────────────────────

/** Mirror the card RLS scope for offline mode, including section cards. */
function localCardVisibleToProfile(state: DbState, profile: Profile, card: MembershipCard): boolean {
  if (profile.role === 'super_admin' || profile.role === 'secretary' || profile.role === 'pr') return true;
  if (profile.member_id === card.member_id) return true;
  if (profile.role !== 'committee_head') return false;
  const member = state.members.find((item) => item.id === card.member_id);
  if (!member || !sharesProfileCommittee(profile, member)) return false;
  if (card.committee_id) return committeeIdsOf(profile).includes(card.committee_id);
  return true;
}

function localCardRequestVisibleToProfile(state: DbState, profile: Profile, request: CardRequest): boolean {
  if (profile.role === 'super_admin' || profile.role === 'secretary' || profile.role === 'pr') return true;
  if (profile.member_id === request.member_id) return true;
  if (profile.role !== 'committee_head') return false;
  const member = state.members.find((item) => item.id === request.member_id);
  if (!member || !sharesProfileCommittee(profile, member)) return false;
  if (request.committee_id) return committeeIdsOf(profile).includes(request.committee_id);
  return true;
}

export async function getAllState(): Promise<DbState> {
  const sb = getSupabase();
  if (!sb) {
    const state = loadLocalState();
    const session = await getSession();
    if (!session) {
      return { ...state, cards: [], card_requests: [], evaluation_criteria: [], evaluation_scores: [] };
    }
    const { profile } = session;
    if (profile.role === 'super_admin' || profile.role === 'secretary') return state;
    const activityById = new Map(state.activities.map((activity) => [activity.id, activity]));
    const canManageActivityEvaluation = (activityId: string) => {
      const activity = activityById.get(activityId);
      return Boolean(activity && canManageEvaluation(profile, activity));
    };
    return {
      ...state,
      cards: state.cards.filter((card) => localCardVisibleToProfile(state, profile, card)),
      card_requests: state.card_requests.filter((request) => localCardRequestVisibleToProfile(state, profile, request)),
      evaluation_criteria: state.evaluation_criteria.filter((criterion) =>
        canManageActivityEvaluation(criterion.activity_id)),
      evaluation_scores: state.evaluation_scores.filter((score) => {
        if (score.member_id === profile.member_id) return true;
        const activity = activityById.get(score.activity_id);
        const member = state.members.find((item) => item.id === score.member_id);
        return Boolean(activity && member && canManageActivityEvaluation(score.activity_id)
          && localEvaluationMemberInScope(profile, activity, member, state));
      }),
    };
  }
  const tables = [
    'committees', 'members', 'activities', 'activity_people',
    'certificate_templates', 'certificates', 'member_records', 'membership_cards', 'profiles',
    'card_requests', 'messages', 'evaluation_criteria', 'evaluation_scores',
  ] as const;
  const results = await Promise.all(tables.map((t) => sb.from(umsaTable(t)).select('*')));
  const failed = results.find((result) => result.error);
  if (failed?.error) throw new Error(failed.error.message);
  const pick = <T,>(i: number): T[] => (results[i].data as T[]) ?? [];
  return {
    committees: pick<Committee>(0),
    members: pick<Member>(1),
    activities: pick<Activity>(2),
    activity_people: pick<ActivityPerson>(3),
    templates: pick<CertificateTemplate>(4),
    certificates: pick<Certificate>(5),
    records: pick<MemberRecord>(6),
    cards: pick<MembershipCard>(7),
    profiles: pick<Profile>(8),
    card_requests: pick<CardRequest>(9),
    messages: pick<AdminMessage>(10),
    evaluation_criteria: pick<EvaluationCriterion>(11).map((criterion) => ({
      ...criterion,
      max_score: Number(criterion.max_score),
      sort_order: Number(criterion.sort_order),
    })),
    evaluation_scores: pick<EvaluationScore>(12).map((score) => ({
      ...score,
      score: Number(score.score),
    })),
  };
}

// ─── Committees ──────────────────────────────────────────────────────────────

export async function listCommittees(): Promise<Committee[]> {
  const sb = getSupabase();
  if (!sb) return loadLocalState().committees;
  const { data, error } = await sb.from(umsaTable('committees')).select('*').order('created_at');
  if (error) throw new Error(error.message);
  return (data ?? []) as Committee[];
}

function assertCurrentCommitteeCode(name: string | undefined): void {
  if (name?.trim().toUpperCase() === 'PUB') {
    throw new Error('کد جدید publication AVECINA است؛ PUB فقط alias legacy برای داده‌های قدیمی است.');
  }
}

export async function createCommittee(input: Omit<Committee, 'id' | 'created_at'>): Promise<Committee> {
  assertCurrentCommitteeCode(input.name);
  const sb = getSupabase();
  const row = { ...input, id: uid(), created_at: new Date().toISOString() };
  if (!sb) {
    updateLocalState((s) => s.committees.push(row));
    return row;
  }
  const { data, error } = await sb.from(umsaTable('committees')).insert(row).select().single();
  if (error) throw new Error(error.message);
  return data as Committee;
}

export async function updateCommittee(id: string, patch: Partial<Committee>): Promise<void> {
  assertCurrentCommitteeCode(patch.name);
  const sb = getSupabase();
  if (!sb) {
    updateLocalState((s) => {
      const c = s.committees.find((x) => x.id === id);
      if (c) Object.assign(c, patch);
    });
    return;
  }
  const { error } = await sb.from(umsaTable('committees')).update(patch).eq('id', id);
  if (error) throw new Error(error.message);
}

export async function deleteCommittee(id: string): Promise<void> {
  const sb = getSupabase();
  if (!sb) {
    const reviewedAt = new Date().toISOString();
    updateLocalState((s) => {
      s.committees = s.committees.filter((x) => x.id !== id);
      s.members.forEach((m) => {
        m.committee_ids = (m.committee_ids ?? committeeIdsOf(m)).filter((committeeId) => committeeId !== id);
        if (m.committee_id === id) m.committee_id = m.committee_ids[0] ?? null;
      });
      s.activities.forEach((a) => { if (a.committee_id === id) a.committee_id = null; });
      s.cards.forEach((card) => {
        if (card.committee_id !== id) return;
        if (card.status === 'active') card.status = 'revoked';
        card.committee_id = null;
      });
      s.card_requests.forEach((request) => {
        if (request.committee_id !== id) return;
        if (request.status === 'pending') {
          request.status = 'rejected';
          request.reviewed_at = reviewedAt;
        }
        request.committee_id = null;
      });
      s.profiles.forEach((p) => {
        p.committee_ids = (p.committee_ids ?? committeeIdsOf(p)).filter((committeeId) => committeeId !== id);
        if (p.committee_id === id) p.committee_id = p.committee_ids[0] ?? null;
      });
    });
    return;
  }
  const { error } = await sb.from(umsaTable('committees')).delete().eq('id', id);
  if (error) throw new Error(error.message);
}

// ─── Members ─────────────────────────────────────────────────────────────────

export async function listMembers(): Promise<Member[]> {
  const sb = getSupabase();
  if (!sb) return loadLocalState().members;
  const { data, error } = await sb.from(umsaTable('members')).select('*').order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as Member[];
}

export async function getMember(id: string): Promise<Member | null> {
  const sb = getSupabase();
  if (!sb) return loadLocalState().members.find((m) => m.id === id) ?? null;
  const { data } = await sb.from(umsaTable('members')).select('*').eq('id', id).single();
  return (data as Member) ?? null;
}

type CommitteeFields = {
  committee_id?: string | null;
  committee_ids?: string[] | null;
};

function cleanCommitteeIds(ids: string[] | null | undefined): string[] {
  return Array.isArray(ids)
    ? [...new Set(ids.filter((id): id is string => typeof id === 'string' && id.length > 0))]
    : [];
}

/**
 * Keep the legacy primary committee and the complete array in sync.
 *
 * A non-empty array is an explicit, complete replacement. Older callers and
 * legacy rows often only provide `committee_id` (or an empty array), so those
 * values are merged with the current row instead of being mistaken for a
 * request to delete every other committee. The UI clears assignments by
 * sending both `committee_id: null` and `committee_ids: []`.
 */
function normalizeCommitteeFields<T extends CommitteeFields>(input: T, existing?: CommitteeFields | null): T {
  const hasArray = Object.prototype.hasOwnProperty.call(input, 'committee_ids')
    && input.committee_ids !== undefined;
  const hasLegacy = Object.prototype.hasOwnProperty.call(input, 'committee_id')
    && input.committee_id !== undefined;
  if (!hasArray && !hasLegacy) {
    // Undefined is “not supplied”, not an instruction to write null/[] into a
    // partial update. Remove those keys before Object.assign or Supabase sees them.
    const cleaned = { ...input };
    if ('committee_id' in cleaned && cleaned.committee_id === undefined) delete cleaned.committee_id;
    if ('committee_ids' in cleaned && cleaned.committee_ids === undefined) delete cleaned.committee_ids;
    return cleaned;
  }

  const explicitIds = cleanCommitteeIds(input.committee_ids);
  const existingIds = committeeIdsOf(existing);
  const oldPrimary = existing?.committee_id ?? existingIds[0] ?? null;
  const nextPrimary = input.committee_id ?? null;
  const explicitClear = hasArray && hasLegacy && explicitIds.length === 0 && nextPrimary === null;
  let ids: string[];
  let primary: string | null;

  if (explicitClear) {
    ids = [];
    primary = null;
  } else if (explicitIds.length > 0) {
    // Include a supplied legacy primary even if a caller sent an inconsistent
    // array; the array remains the complete set of the supplied values.
    ids = [...new Set([...explicitIds, ...committeeIdsOf(input)])];
    primary = nextPrimary && ids.includes(nextPrimary) ? nextPrimary : ids[0];
  } else if (nextPrimary) {
    // A legacy-only primary update retains the other memberships. If an empty
    // array accompanied it, that array is legacy data, not a clear operation.
    ids = [nextPrimary, ...existingIds.filter((id) => id !== nextPrimary)];
    primary = nextPrimary;
  } else if (hasLegacy && !hasArray) {
    // Removing only the legacy primary leaves any other memberships intact.
    ids = existingIds.filter((id) => id !== oldPrimary);
    primary = ids[0] ?? null;
  } else {
    // An empty array by itself must not erase a legacy row's assignments.
    ids = existingIds;
    primary = existing?.committee_id ?? ids[0] ?? null;
  }
  if (!existing && !explicitClear) {
    // Creation and legacy rows have no separate existing row to consult.
    ids = [...new Set([...ids, ...committeeIdsOf(input)])];
    primary = primary ?? ids[0] ?? null;
  }
  if (primary) ids = [primary, ...ids.filter((id) => id !== primary)];
  return { ...input, committee_id: primary, committee_ids: ids };
}

export async function createMember(input: NewMember, id = uid()): Promise<Member> {
  const sb = getSupabase();
  const now = new Date().toISOString();
  const row: Member = { ...normalizeCommitteeFields(input), id, created_at: now, updated_at: now };
  if (!sb) {
    const state = loadLocalState();
    const studentNumber = normalizeStudentNumber(row.student_number);
    if ((studentNumber && state.members.some((m) => normalizeStudentNumber(m.student_number) === studentNumber)) ||
        (row.membership_number && state.members.some((m) => m.membership_number === row.membership_number))) {
      throw new Error('شماره دانشجویی یا شماره عضویت تکراری است.');
    }
    updateLocalState((s) => s.members.push(row));
    return row;
  }
  const { data, error } = await sb.from(umsaTable('members')).insert(row).select().single();
  if (error) throw new Error(error.message);
  return data as Member;
}

export async function updateMember(id: string, patch: Partial<Member>): Promise<void> {
  const sb = getSupabase();
  const hasCommitteePatch = 'committee_id' in patch || 'committee_ids' in patch;
  let existing: CommitteeFields | null = null;
  if (hasCommitteePatch) {
    if (sb) {
      const { data, error } = await sb.from(umsaTable('members'))
        .select('committee_id, committee_ids').eq('id', id).single();
      if (error) throw new Error(error.message);
      existing = data as CommitteeFields;
    } else {
      existing = loadLocalState().members.find((member) => member.id === id) ?? null;
    }
  }
  const committeePatch = hasCommitteePatch ? normalizeCommitteeFields(patch, existing) : patch;
  const full = { ...committeePatch, updated_at: new Date().toISOString() };
  if (!sb) {
    updateLocalState((s) => {
      const m = s.members.find((x) => x.id === id);
      if (m) Object.assign(m, full);
    });
    return;
  }
  const { error } = await sb.from(umsaTable('members')).update(full).eq('id', id);
  if (error) throw new Error(error.message);
}

const SELF_MEMBER_FIELDS = [
  'first_name', 'last_name', 'first_name_en', 'last_name_en', 'student_number', 'entry_year',
  'phone', 'email', 'avatar_url', 'bio',
] as const;

type SelfMemberField = (typeof SELF_MEMBER_FIELDS)[number];

function cleanSelfMemberPatch(patch: SelfMemberPatch): Record<string, string> {
  if (!patch || typeof patch !== 'object') throw new Error('تغییری برای ذخیره وجود ندارد.');
  const allowed = new Set<string>(SELF_MEMBER_FIELDS);
  const clean: Record<string, string> = {};
  for (const key of Object.keys(patch)) {
    if (!allowed.has(key)) throw new Error('این فیلد فقط توسط مدیر قابل تغییر است.');
    const value = patch[key as SelfMemberField];
    if (typeof value !== 'string') throw new Error('مقدار فیلد پروفایل معتبر نیست.');
    clean[key] = value;
  }
  if (Object.keys(clean).length === 0) throw new Error('تغییری برای ذخیره وجود ندارد.');
  return clean;
}

/**
 * Self-service updates deliberately use a narrowly scoped RPC in Supabase.
 * The members table itself remains manager/committee-head writable, so a
 * member cannot bypass the field allowlist by calling the table directly.
 */
export async function updateOwnMember(memberId: string, patch: SelfMemberPatch): Promise<void> {
  const clean = cleanSelfMemberPatch(patch);
  const sb = getSupabase();
  if (!sb) {
    const session = await getSession();
    if (!session || !isOwnMemberProfile(session.profile, memberId)) {
      throw new Error('شما فقط می‌توانید اطلاعات پرونده عضو خود را ویرایش کنید.');
    }
    updateLocalState((state) => {
      const member = state.members.find((item) => item.id === memberId);
      if (!member) throw new Error('پرونده عضو یافت نشد.');
      Object.assign(member, clean, { updated_at: new Date().toISOString() });
      state.profiles.forEach((item) => {
        if (item.id === session.profile.id && item.member_id === memberId) {
          item.full_name = `${member.first_name} ${member.last_name}`.trim();
        }
      });
    });
    return;
  }
  const { error } = await sb.rpc('umsa_update_own_member', {
    p_member_id: memberId,
    p_patch: clean,
  });
  if (error) throw new Error(error.message);
}

export async function deleteMember(id: string): Promise<void> {
  const sb = getSupabase();
  if (!sb) {
    updateLocalState((s) => {
      s.members = s.members.filter((x) => x.id !== id);
      s.records = s.records.filter((x) => x.member_id !== id);
      s.cards = s.cards.filter((x) => x.member_id !== id);
      s.evaluation_scores = s.evaluation_scores.filter((x) => x.member_id !== id);
      s.card_requests = s.card_requests.filter((x) => x.member_id !== id);
      s.messages = s.messages.filter((x) => x.member_id !== id);
      s.activity_people.forEach((p) => { if (p.member_id === id) p.member_id = null; });
      s.certificates.forEach((c) => { if (c.member_id === id) c.member_id = null; });
      s.profiles.forEach((p) => { if (p.member_id === id) p.member_id = null; });
    });
    return;
  }
  for (const table of ['member_records', 'membership_cards', 'card_requests', 'messages']) {
    const { error: relatedError } = await sb.from(umsaTable(table)).delete().eq('member_id', id);
    if (relatedError) throw new Error(`${table}: ${relatedError.message}`);
  }
  const { error } = await sb.from(umsaTable('members')).delete().eq('id', id);
  if (error) throw new Error(error.message);
}

export async function importMembers(rows: NewMember[]): Promise<{ inserted: number; skipped: number }> {
  const existing = await listMembers();
  const existingStudentNumbers = new Set(
    existing.map((m) => normalizeStudentNumber(m.student_number)).filter(Boolean),
  );
  const existingMembershipNumbers = new Set(existing.map((m) => m.membership_number).filter(Boolean));
  let inserted = 0;
  let skipped = 0;
  for (const row of rows) {
    const studentNumber = normalizeStudentNumber(row.student_number);
    if ((studentNumber && existingStudentNumbers.has(studentNumber)) ||
        (row.membership_number && existingMembershipNumbers.has(row.membership_number))) {
      skipped++;
      continue;
    }
    try {
      await createMember(row);
      if (studentNumber) existingStudentNumbers.add(studentNumber);
      if (row.membership_number) existingMembershipNumbers.add(row.membership_number);
      inserted++;
    } catch (error) {
      if (getSupabase()) throw error;
      skipped++;
    }
  }
  return { inserted, skipped };
}

// ─── Activities ──────────────────────────────────────────────────────────────

export async function listActivities(): Promise<Activity[]> {
  const sb = getSupabase();
  if (!sb) return loadLocalState().activities;
  const { data, error } = await sb.from(umsaTable('activities')).select('*').order('date', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as Activity[];
}

export async function getActivity(id: string): Promise<Activity | null> {
  const sb = getSupabase();
  if (!sb) return loadLocalState().activities.find((a) => a.id === id) ?? null;
  const { data } = await sb.from(umsaTable('activities')).select('*').eq('id', id).single();
  return (data as Activity) ?? null;
}

export async function createActivity(input: NewActivity): Promise<Activity> {
  const sb = getSupabase();
  const row: Activity = { ...input, id: uid(), created_at: new Date().toISOString() };
  if (!sb) {
    updateLocalState((s) => s.activities.push(row));
    return row;
  }
  const { data, error } = await sb.from(umsaTable('activities')).insert(row).select().single();
  if (error) throw new Error(error.message);
  return data as Activity;
}

export async function updateActivity(id: string, patch: Partial<Activity>): Promise<void> {
  const sb = getSupabase();
  if (!sb) {
    updateLocalState((s) => {
      const a = s.activities.find((x) => x.id === id);
      if (a) Object.assign(a, patch);
    });
    return;
  }
  const { error } = await sb.from(umsaTable('activities')).update(patch).eq('id', id);
  if (error) throw new Error(error.message);
}

/** Update only the private photo archive, including for the PR role. */
export async function updateActivityPhotos(id: string, photoUrls: string[]): Promise<void> {
  const sb = getSupabase();
  if (!sb) {
    updateLocalState((s) => {
      const activity = s.activities.find((item) => item.id === id);
      if (activity) activity.photo_urls = [...photoUrls];
    });
    return;
  }
  const { error } = await sb.rpc('umsa_update_activity_photos', {
    p_activity_id: id,
    p_photo_urls: photoUrls,
  });
  if (error) throw new Error(error.message);
}

export async function deleteActivity(id: string): Promise<void> {
  const sb = getSupabase();
  if (!sb) {
    updateLocalState((s) => {
      s.activities = s.activities.filter((x) => x.id !== id);
      s.activity_people = s.activity_people.filter((x) => x.activity_id !== id);
      s.certificates = s.certificates.filter((x) => x.activity_id !== id);
      s.evaluation_criteria = s.evaluation_criteria.filter((x) => x.activity_id !== id);
      s.evaluation_scores = s.evaluation_scores.filter((x) => x.activity_id !== id);
      s.records = s.records.filter((x) => x.activity_id !== id);
    });
    return;
  }
  for (const table of ['activity_people', 'certificates']) {
    const { error: relatedError } = await sb.from(umsaTable(table)).delete().eq('activity_id', id);
    if (relatedError) throw new Error(`${table}: ${relatedError.message}`);
  }
  const { error } = await sb.from(umsaTable('activities')).delete().eq('id', id);
  if (error) throw new Error(error.message);
}

// ─── Activity people ─────────────────────────────────────────────────────────

export async function listActivityPeople(activityId: string): Promise<ActivityPerson[]> {
  const sb = getSupabase();
  if (!sb) return loadLocalState().activity_people.filter((p) => p.activity_id === activityId);
  const { data, error } = await sb.from(umsaTable('activity_people')).select('*').eq('activity_id', activityId);
  if (error) throw new Error(error.message);
  return (data ?? []) as ActivityPerson[];
}

export async function addActivityPerson(input: NewActivityPerson): Promise<ActivityPerson> {
  const sb = getSupabase();
  const row: ActivityPerson = { ...input, id: uid(), created_at: new Date().toISOString() };
  if (!sb) {
    updateLocalState((s) => s.activity_people.push(row));
    return row;
  }
  const { data, error } = await sb.from(umsaTable('activity_people')).insert(row).select().single();
  if (error) throw new Error(error.message);
  return data as ActivityPerson;
}

export async function updateActivityPerson(id: string, patch: Partial<ActivityPerson>): Promise<void> {
  const sb = getSupabase();
  if (!sb) {
    updateLocalState((s) => {
      const p = s.activity_people.find((x) => x.id === id);
      if (p) Object.assign(p, patch);
    });
    return;
  }
  const { error } = await sb.from(umsaTable('activity_people')).update(patch).eq('id', id);
  if (error) throw new Error(error.message);
}

export async function removeActivityPerson(id: string): Promise<void> {
  const sb = getSupabase();
  if (!sb) {
    updateLocalState((s) => {
      s.activity_people = s.activity_people.filter((x) => x.id !== id);
    });
    return;
  }
  const { error } = await sb.from(umsaTable('activity_people')).delete().eq('id', id);
  if (error) throw new Error(error.message);
}

// ─── Activity performance evaluations ───────────────────────────────────────

const EVALUATION_KINDS = new Set(['standard', 'idea', 'attendance', 'bonus']);

async function localEvaluationSession(): Promise<SessionUser> {
  const session = await getSession();
  if (!session) throw new Error('برای دسترسی به ارزیابی‌ها وارد شوید.');
  return session;
}

function localEvaluationMemberInScope(
  profile: Profile,
  activity: Activity,
  member: Member,
  state: DbState,
): boolean {
  if (!member.is_active) return false;
  if (profile.role === 'super_admin' || profile.role === 'secretary') return true;
  if (profile.role !== 'committee_head' || !sharesProfileCommittee(profile, activity)) return false;
  return profile.member_id === member.id
    || sharesProfileCommittee(profile, member)
    || state.activity_people.some((person) => person.activity_id === activity.id && person.member_id === member.id);
}

function fullMemberName(member: Member): string {
  return `${member.first_name} ${member.last_name}`.trim();
}

function localEvaluationAttendeeIds(state: DbState, activityId: string): Set<string> {
  return new Set(
    state.activity_people
      .filter((person) => person.activity_id === activityId && person.attended && Boolean(person.member_id))
      .map((person) => person.member_id as string),
  );
}

/** Build the all-time aggregate view without exposing other members' cells. */
function localEvaluationOverview(state: DbState, profile: Profile): Pick<
  ActivityEvaluation,
  'overall_top10' | 'own_all_time_total' | 'own_all_time_rank' | 'own_activity_totals'
> {
  const activityById = new Map(state.activities.map((activity) => [activity.id, activity]));

  // This is an aggregate leaderboard, not a cell-level score feed. Build it
  // from the complete history even for a member who cannot edit or read other
  // members' individual score rows. Inactive members retain their career total.
  const totals = new Map<string, { member: Member; total: number; activities: Set<string> }>();
  for (const score of state.evaluation_scores) {
    const member = state.members.find((item) => item.id === score.member_id);
    if (!member) continue;
    const current = totals.get(member.id) ?? { member, total: 0, activities: new Set<string>() };
    current.total += Number(score.score || 0);
    current.activities.add(score.activity_id);
    totals.set(member.id, current);
  }
  const ranked = [...totals.values()].sort((a, b) => b.total - a.total
    || a.member.first_name.localeCompare(b.member.first_name, 'fa')
    || a.member.last_name.localeCompare(b.member.last_name, 'fa')
    || a.member.id.localeCompare(b.member.id));
  const overallTop10 = ranked.slice(0, 10).map(({ member, total, activities }, index) => ({
    member_id: member.id,
    member_name: fullMemberName(member),
    total_score: total,
    rank: index + 1,
    activity_count: activities.size,
  }));

  const ownScores = state.evaluation_scores.filter((score) => score.member_id === profile.member_id);
  const ownTotals = new Map<string, number>();
  for (const score of ownScores) {
    ownTotals.set(score.activity_id, (ownTotals.get(score.activity_id) ?? 0) + Number(score.score || 0));
  }
  const ownActivityTotals = [...ownTotals.entries()].map(([activityId, total]) => {
    const activity = activityById.get(activityId);
    return {
      activity_id: activityId,
      activity_title: activity?.title ?? 'برنامه حذف‌شده',
      total_score: total,
      date: activity?.date ?? '',
    };
  }).sort((a, b) => b.date.localeCompare(a.date) || a.activity_title.localeCompare(b.activity_title, 'fa'))
    .map(({ activity_id, activity_title, total_score }) => ({ activity_id, activity_title, total_score }));
  const ownRank = ranked.findIndex((entry) => entry.member.id === profile.member_id);

  return {
    overall_top10: overallTop10,
    own_all_time_total: ownScores.reduce((sum, score) => sum + Number(score.score || 0), 0),
    own_all_time_rank: ownRank >= 0 ? ownRank + 1 : null,
    own_activity_totals: ownActivityTotals,
  };
}

function normalizeActivityEvaluation(data: ActivityEvaluation): ActivityEvaluation {
  return {
    ...data,
    criteria: (data.criteria ?? []).map((criterion) => ({
      ...criterion,
      max_score: Number(criterion.max_score),
      sort_order: Number(criterion.sort_order),
    })),
    scores: (data.scores ?? []).map((score) => ({ ...score, score: Number(score.score) })),
    top10: (data.top10 ?? []).map((entry) => ({
      ...entry,
      total_score: Number(entry.total_score),
      rank: Number(entry.rank),
    })),
    own_total: Number(data.own_total ?? 0),
    own_rank: data.own_rank == null ? null : Number(data.own_rank),
    max_total: Number(data.max_total ?? 0),
    overall_top10: (data.overall_top10 ?? []).map((entry) => ({
      ...entry,
      total_score: Number(entry.total_score),
      rank: Number(entry.rank),
      activity_count: entry.activity_count == null ? undefined : Number(entry.activity_count),
    })),
    own_all_time_total: Number(data.own_all_time_total ?? 0),
    own_all_time_rank: data.own_all_time_rank == null ? null : Number(data.own_all_time_rank),
    own_activity_totals: (data.own_activity_totals ?? []).map((entry) => ({
      ...entry,
      total_score: Number(entry.total_score),
    })),
  };
}

/** Read the same privacy-scoped view exposed by umsa_get_evaluation. */
export async function getActivityEvaluation(activityId: string): Promise<ActivityEvaluation> {
  const sb = getSupabase();
  if (sb) {
    const { data, error } = await sb.rpc('umsa_get_evaluation', { p_activity_id: activityId });
    if (error) throw new Error(error.message);
    return normalizeActivityEvaluation(data as ActivityEvaluation);
  }

  const { profile } = await localEvaluationSession();
  const state = loadLocalState();
  const activity = state.activities.find((item) => item.id === activityId);
  if (!activity) throw new Error('فعالیت یافت نشد.');
  if (profile.role === 'committee_head' && !sharesProfileCommittee(profile, activity)) {
    throw new Error('شما به ارزیابی‌های این فعالیت دسترسی ندارید.');
  }
  const canManage = canManageEvaluation(profile, activity);
  const activeMembers = state.members.filter((member) => member.is_active);
  const attendeeIds = localEvaluationAttendeeIds(state, activityId);
  const attendeeMembers = activeMembers.filter((member) => attendeeIds.has(member.id));
  // Only linked, attended people are candidates in the scoring matrix. Other
  // association members must not be added merely because they are active.
  const eligibleMembers = attendeeMembers.filter((member) =>
    profile.role !== 'committee_head' || localEvaluationMemberInScope(profile, activity, member, state));
  const visibleMembers = canManage ? eligibleMembers : [];
  const visibleScores = state.evaluation_scores.filter((score) => {
    if (score.activity_id !== activityId) return false;
    if (score.member_id === profile.member_id) return true;
    const member = state.members.find((item) => item.id === score.member_id);
    return canManage && Boolean(
      member && attendeeIds.has(score.member_id) && localEvaluationMemberInScope(profile, activity, member, state),
    );
  }).map((score) => ({
    ...score,
    member_name: fullMemberName(state.members.find((member) => member.id === score.member_id) ?? {
      first_name: '', last_name: '',
    } as Member),
  }));

  // The activity matrix and its Top 10 contain only linked people currently
  // marked as attended. Career totals below intentionally use all history.
  const rankingMembers = attendeeMembers.filter((member) =>
    profile.role !== 'committee_head' || localEvaluationMemberInScope(profile, activity, member, state));
  const totals = new Map<string, number>();
  for (const score of state.evaluation_scores) {
    if (score.activity_id === activityId && rankingMembers.some((member) => member.id === score.member_id)) {
      totals.set(score.member_id, (totals.get(score.member_id) ?? 0) + Number(score.score || 0));
    }
  }
  const ranked = rankingMembers
    .filter((member) => totals.has(member.id))
    .map((member) => ({
      member,
      total: totals.get(member.id) ?? 0,
    }))
    .sort((a, b) => b.total - a.total
      || a.member.first_name.localeCompare(b.member.first_name, 'fa')
      || a.member.last_name.localeCompare(b.member.last_name, 'fa')
      || a.member.id.localeCompare(b.member.id));
  const top10 = ranked.slice(0, 10).map(({ member, total }, index) => ({
    member_id: member.id,
    member_name: fullMemberName(member),
    total_score: total,
    rank: index + 1,
  }));
  const ownScores = state.evaluation_scores.filter((score) =>
    score.activity_id === activityId && score.member_id === profile.member_id);
  const criteria = state.evaluation_criteria
    .filter((criterion) => criterion.activity_id === activityId)
    .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, 'fa') || a.id.localeCompare(b.id));
  const ownMember = state.members.find((member) => member.id === profile.member_id) ?? null;

  return {
    activity_id: activityId,
    can_manage: canManage,
    criteria,
    members: visibleMembers.map((member) => ({ id: member.id, name: fullMemberName(member) })),
    own_member: ownMember ? { id: ownMember.id, name: fullMemberName(ownMember) } : null,
    scores: visibleScores,
    top10,
    own_total: evaluationTotal(ownScores),
    own_rank: ranked.find((entry) => entry.member.id === profile.member_id)
      ? ranked.findIndex((entry) => entry.member.id === profile.member_id) + 1
      : null,
    max_total: criteria.reduce((sum, criterion) => sum + Number(criterion.max_score), 0),
    ...localEvaluationOverview(state, profile),
  };
}

/** Replace one activity's criteria while retaining IDs of retained rows. */
export async function saveEvaluationCriteria(
  activityId: string,
  criteria: EvaluationCriterionInput[],
): Promise<void> {
  const sb = getSupabase();
  if (sb) {
    const { error } = await sb.rpc('umsa_save_evaluation_criteria', {
      p_activity_id: activityId,
      p_criteria: criteria,
    });
    if (error) throw new Error(error.message);
    return;
  }

  const { profile } = await localEvaluationSession();
  const state = loadLocalState();
  const activity = state.activities.find((item) => item.id === activityId);
  if (!activity) throw new Error('فعالیت یافت نشد.');
  if (!canManageEvaluation(profile, activity)) {
    throw new Error('شما اجازه ویرایش معیارهای این فعالیت را ندارید.');
  }
  if (!Array.isArray(criteria) || criteria.length > 200) throw new Error('فهرست معیارها معتبر نیست.');
  const seen = new Set<string>();
  const now = new Date().toISOString();
  const nextCriteria: EvaluationCriterion[] = [];
  for (let index = 0; index < criteria.length; index++) {
    const input = criteria[index];
    if (!input || typeof input !== 'object') throw new Error('معیار معتبر نیست.');
    const id = String(input.id ?? '').trim() || uid();
    if (seen.has(id)) throw new Error('شناسه معیار تکراری است.');
    seen.add(id);
    const name = String(input.name ?? '').trim();
    const maxScore = Number(input.max_score);
    const sortOrder = Number(input.sort_order ?? index);
    if (!name || name.length > 200) throw new Error('نام معیار معتبر نیست.');
    if (!Number.isFinite(maxScore) || maxScore < 0 || maxScore > 100000) throw new Error('سقف امتیاز معتبر نیست.');
    if (!EVALUATION_KINDS.has(input.kind)) throw new Error('نوع معیار معتبر نیست.');
    if (!Number.isInteger(sortOrder) || sortOrder < 0) throw new Error('ترتیب معیار معتبر نیست.');
    const existing = state.evaluation_criteria.find((criterion) => criterion.id === id);
    if (existing && existing.activity_id !== activityId) throw new Error('معیار متعلق به فعالیت دیگری است.');
    if (existing && state.evaluation_scores.some((score) => score.criterion_id === id && Number(score.score) > maxScore)) {
      throw new Error('سقف جدید نمی‌تواند از امتیاز ثبت‌شده کمتر باشد.');
    }
    nextCriteria.push({
      id,
      activity_id: activityId,
      name,
      max_score: maxScore,
      kind: input.kind,
      sort_order: sortOrder,
      created_by: existing?.created_by ?? profile.id,
      updated_by: profile.id,
      created_at: existing?.created_at ?? now,
      updated_at: now,
    });
  }
  nextCriteria.sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, 'fa') || a.id.localeCompare(b.id));
  const kept = new Set(nextCriteria.map((criterion) => criterion.id));
  const nextState = loadLocalState();
  nextState.evaluation_criteria = [
    ...nextState.evaluation_criteria.filter((criterion) => criterion.activity_id !== activityId),
    ...nextCriteria,
  ];
  nextState.evaluation_scores = nextState.evaluation_scores.filter((score) =>
    score.activity_id !== activityId || kept.has(score.criterion_id));
  saveLocalState(nextState);
}

/** Upsert or clear score cells. Validation happens before local state is saved. */
export async function saveEvaluationScores(
  activityId: string,
  scores: EvaluationScoreInput[],
): Promise<void> {
  const sb = getSupabase();
  if (sb) {
    const { error } = await sb.rpc('umsa_save_evaluation_scores', {
      p_activity_id: activityId,
      p_scores: scores,
    });
    if (error) throw new Error(error.message);
    return;
  }

  const { profile } = await localEvaluationSession();
  const state = loadLocalState();
  const activity = state.activities.find((item) => item.id === activityId);
  if (!activity) throw new Error('فعالیت یافت نشد.');
  if (!canManageEvaluation(profile, activity)) {
    throw new Error('شما اجازه ثبت امتیاز برای این فعالیت را ندارید.');
  }
  if (!Array.isArray(scores) || scores.length > 5000) throw new Error('فهرست امتیازات معتبر نیست.');
  const nextState = loadLocalState();
  const now = new Date().toISOString();
  for (const input of scores) {
    if (!input || typeof input !== 'object') throw new Error('سطر امتیاز معتبر نیست.');
    const criterion = state.evaluation_criteria.find((item) =>
      item.id === input.criterion_id && item.activity_id === activityId);
    const member = state.members.find((item) => item.id === input.member_id);
    if (!criterion) throw new Error('معیار متعلق به این فعالیت نیست.');
    if (!member || !localEvaluationMemberInScope(profile, activity, member, state)) {
      throw new Error('عضو در محدوده ارزیابی شما نیست.');
    }
    const note = String(input.note ?? '');
    if (note.length > 2000) throw new Error('توضیح امتیاز زیاد است.');
    const existing = nextState.evaluation_scores.find((score) =>
      score.activity_id === activityId && score.criterion_id === criterion.id && score.member_id === member.id);
    const rawScore = input.score as unknown;
    const clearsScore = rawScore == null || (typeof rawScore === 'string' && rawScore.trim() === '');
    const isAttendee = state.activity_people.some((person) =>
      person.activity_id === activityId && person.member_id === member.id && person.attended);
    if (!isAttendee && !(clearsScore && existing)) {
      throw new Error('امتیاز فقط برای افراد حاضر در این برنامه قابل ثبت است.');
    }
    if (clearsScore) {
      if (existing) nextState.evaluation_scores = nextState.evaluation_scores.filter((score) => score.id !== existing.id);
      continue;
    }
    const score = Number(input.score);
    if (!Number.isFinite(score) || score < 0 || score > Number(criterion.max_score)) {
      throw new Error(`امتیاز باید بین صفر و ${criterion.max_score} باشد.`);
    }
    if (existing) {
      Object.assign(existing, { score, note, evaluated_by: profile.id, updated_at: now });
    } else {
      nextState.evaluation_scores.push({
        id: uid(), activity_id: activityId, criterion_id: criterion.id, member_id: member.id,
        score, note, evaluated_by: profile.id, created_at: now, updated_at: now,
      });
    }
  }
  saveLocalState(nextState);
}

// ─── Certificate templates ───────────────────────────────────────────────────

export async function listTemplates(): Promise<CertificateTemplate[]> {
  const sb = getSupabase();
  if (!sb) return loadLocalState().templates;
  const { data, error } = await sb.from(umsaTable('certificate_templates')).select('*').order('created_at');
  if (error) throw new Error(error.message);
  return (data ?? []) as CertificateTemplate[];
}

export async function getTemplate(id: string): Promise<CertificateTemplate | null> {
  const sb = getSupabase();
  if (!sb) return loadLocalState().templates.find((t) => t.id === id) ?? null;
  const { data } = await sb.from(umsaTable('certificate_templates')).select('*').eq('id', id).single();
  return (data as CertificateTemplate) ?? null;
}

export async function createTemplate(input: NewTemplate): Promise<CertificateTemplate> {
  const sb = getSupabase();
  const row: CertificateTemplate = { ...input, id: uid(), created_at: new Date().toISOString() };
  if (!sb) {
    updateLocalState((s) => s.templates.push(row));
    return row;
  }
  const { data, error } = await sb.from(umsaTable('certificate_templates')).insert(row).select().single();
  if (error) throw new Error(error.message);
  return data as CertificateTemplate;
}

export async function updateTemplate(id: string, patch: Partial<CertificateTemplate>): Promise<void> {
  const sb = getSupabase();
  if (!sb) {
    updateLocalState((s) => {
      const t = s.templates.find((x) => x.id === id);
      if (t) Object.assign(t, patch);
    });
    return;
  }
  const { error } = await sb.from(umsaTable('certificate_templates')).update(patch).eq('id', id);
  if (error) throw new Error(error.message);
}

export async function deleteTemplate(id: string): Promise<void> {
  const sb = getSupabase();
  if (!sb) {
    updateLocalState((s) => {
      s.templates = s.templates.filter((x) => x.id !== id);
      s.certificates.forEach((c) => { if (c.template_id === id) c.template_id = null; });
    });
    return;
  }
  const { error } = await sb.from(umsaTable('certificate_templates')).delete().eq('id', id);
  if (error) throw new Error(error.message);
}

// ─── Certificates ────────────────────────────────────────────────────────────

async function uniqueVerificationCode(table: 'certificates' | 'membership_cards', prefix = 'UMSA'): Promise<string> {
  const sb = getSupabase();
  for (let attempt = 0; attempt < 30; attempt++) {
    const code = genCode(prefix);
    if (!sb) {
      const state = loadLocalState();
      const exists = table === 'certificates'
        ? state.certificates.some((c) => c.code === code)
        : state.cards.some((c) => c.code === code);
      if (!exists) return code;
      continue;
    }
    const { data, error } = await sb.from(umsaTable(table)).select('id').eq('code', code).maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return code;
  }
  throw new Error('ساخت کد یکتا با خطا مواجه شد؛ لطفاً دوباره تلاش کنید.');
}

export async function listCertificates(): Promise<Certificate[]> {
  const sb = getSupabase();
  if (!sb) return loadLocalState().certificates;
  const { data, error } = await sb.from(umsaTable('certificates')).select('*').order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as Certificate[];
}

export async function getCertificateByCode(code: string): Promise<Certificate | null> {
  const sb = getSupabase();
  if (!sb) return loadLocalState().certificates.find((c) => c.code === code) ?? null;
  const { data } = await sb.from(umsaTable('certificates')).select('*').eq('code', code).single();
  return (data as Certificate) ?? null;
}

/** Public, limited-field verification used by scanned QR codes. */
export async function verifyCertificatePublic(code: string): Promise<PublicCertificate | null> {
  const sb = getSupabase();
  if (sb) {
    const { data, error } = await sb.rpc('umsa_verify_certificate', { p_code: code });
    if (error) throw new Error(error.message);
    return (data?.[0] as PublicCertificate | undefined) ?? null;
  }
  const state = loadLocalState();
  const cert = state.certificates.find((c) => c.code === code);
  if (!cert) return null;
  const activity = state.activities.find((a) => a.id === cert.activity_id);
  const committee = state.committees.find((c) => c.id === activity?.committee_id);
  return {
    code: cert.code,
    person_name: cert.person_name,
    recipient_type: cert.recipient_type,
    role: cert.role,
    issue_date: cert.issue_date,
    status: cert.status,
    activity_title: activity?.title ?? null,
    committee_name: committee?.name ?? null,
  };
}

export async function issueCertificate(input: Omit<NewCertificate, 'code' | 'status'>): Promise<Certificate> {
  const sb = getSupabase();
  let personNameEn = input.person_name_en?.trim() ?? '';
  if (!personNameEn && input.member_id) {
    const member = await getMember(input.member_id);
    personNameEn = [member?.first_name_en, member?.last_name_en]
      .filter((part): part is string => Boolean(part?.trim()))
      .join(' ')
      .trim();
  }
  if (!personNameEn && !hasPersianText(input.person_name)) personNameEn = input.person_name.trim();
  const row: Certificate = {
    ...input,
    person_name_en: personNameEn,
    id: uid(),
    code: await uniqueVerificationCode('certificates'),
    status: 'issued',
    created_at: new Date().toISOString(),
  };
  if (!sb) {
    updateLocalState((s) => s.certificates.push(row));
    return row;
  }
  const { data, error } = await sb.from(umsaTable('certificates')).insert(row).select().single();
  if (error) throw new Error(error.message);
  return data as Certificate;
}

export async function updateCertificate(id: string, patch: Partial<Certificate>): Promise<void> {
  const sb = getSupabase();
  if (!sb) {
    updateLocalState((s) => {
      const c = s.certificates.find((x) => x.id === id);
      if (c) Object.assign(c, patch);
    });
    return;
  }
  const { error } = await sb.from(umsaTable('certificates')).update(patch).eq('id', id);
  if (error) throw new Error(error.message);
}

export async function deleteCertificate(id: string): Promise<void> {
  const sb = getSupabase();
  if (!sb) {
    updateLocalState((s) => {
      s.certificates = s.certificates.filter((x) => x.id !== id);
    });
    return;
  }
  const { error } = await sb.from(umsaTable('certificates')).delete().eq('id', id);
  if (error) throw new Error(error.message);
}

// ─── Member records ──────────────────────────────────────────────────────────

export async function listRecords(memberId?: string): Promise<MemberRecord[]> {
  const sb = getSupabase();
  if (!sb) {
    const all = loadLocalState().records;
    return memberId ? all.filter((r) => r.member_id === memberId) : all;
  }
  let q = sb.from(umsaTable('member_records')).select('*').order('date', { ascending: false });
  if (memberId) q = q.eq('member_id', memberId);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return (data ?? []) as MemberRecord[];
}

export async function addRecord(input: NewRecord): Promise<MemberRecord> {
  const sb = getSupabase();
  const row: MemberRecord = { ...input, id: uid(), created_at: new Date().toISOString() };
  if (!sb) {
    updateLocalState((s) => s.records.push(row));
    return row;
  }
  const { data, error } = await sb.from(umsaTable('member_records')).insert(row).select().single();
  if (error) throw new Error(error.message);
  return data as MemberRecord;
}

export async function deleteRecord(id: string): Promise<void> {
  const sb = getSupabase();
  if (!sb) {
    updateLocalState((s) => {
      s.records = s.records.filter((x) => x.id !== id);
    });
    return;
  }
  const { error } = await sb.from(umsaTable('member_records')).delete().eq('id', id);
  if (error) throw new Error(error.message);
}

// ─── Membership cards ────────────────────────────────────────────────────────

export async function listCards(): Promise<MembershipCard[]> {
  const sb = getSupabase();
  if (!sb) {
    const state = loadLocalState();
    const session = await getSession();
    if (!session) return [];
    return state.cards.filter((card) => localCardVisibleToProfile(state, session.profile, card));
  }
  const { data, error } = await sb.from(umsaTable('membership_cards')).select('*').order('issued_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as MembershipCard[];
}

export async function getCardByCode(code: string): Promise<MembershipCard | null> {
  const sb = getSupabase();
  if (!sb) {
    // This is an internal lookup, not the public QR verification API. Keep the
    // same anonymous/RLS scope as listCards rather than exposing every card.
    const cards = await listCards();
    return cards.find((card) => card.code === code) ?? null;
  }
  const { data } = await sb.from(umsaTable('membership_cards')).select('*').eq('code', code).single();
  return (data as MembershipCard) ?? null;
}

export async function getMemberCard(
  memberId: string,
  committeeId?: string | null,
): Promise<MembershipCard | null> {
  const sb = getSupabase();
  const hasSectionFilter = committeeId !== undefined;
  const sectionId = hasSectionFilter ? committeeId?.trim() || null : undefined;
  if (!sb) {
    const cards = (await listCards()).filter((card) => card.member_id === memberId
      && (!hasSectionFilter || (card.committee_id ?? null) === sectionId));
    return cards[cards.length - 1] ?? null;
  }
  let query = sb
    .from(umsaTable('membership_cards'))
    .select('*')
    .eq('member_id', memberId)
    .order('issued_at', { ascending: false });
  if (hasSectionFilter) {
    query = sectionId === null
      ? query.is('committee_id', null)
      : query.eq('committee_id', sectionId);
  }
  const { data } = await query.limit(1).maybeSingle();
  return (data as MembershipCard) ?? null;
}

/** Public, limited-field membership verification used by card QR codes. */
export async function verifyMembershipPublic(code: string): Promise<PublicMembership | null> {
  const sb = getSupabase();
  if (sb) {
    const { data, error } = await sb.rpc('umsa_verify_membership', { p_code: code });
    if (error) throw new Error(error.message);
    return (data?.[0] as PublicMembership | undefined) ?? null;
  }
  const state = loadLocalState();
  const card = state.cards.find((c) => c.code === code);
  if (!card) return null;
  const member = state.members.find((m) => m.id === card.member_id);
  if (!member) return null;
  const memberCommittees = committeeIdsOf(member)
    .map((committeeId) => state.committees.find((committee) => committee.id === committeeId))
    .filter((committee): committee is Committee => Boolean(committee));
  const cardCommittee = card.committee_id
    ? state.committees.find((committee) => committee.id === card.committee_id)
    : undefined;
  const committees = card.committee_id
    ? (cardCommittee ? [cardCommittee] : [])
    : memberCommittees;
  const committeeName = committees.length > 0
    ? committees.map((committee) => `${committee.name} — ${committee.name_fa}`).join('، ')
    : null;
  return {
    code: card.code,
    status: card.status,
    expiry_date: card.expiry_date,
    first_name: member.first_name,
    last_name: member.last_name,
    membership_number: member.membership_number,
    entry_year: member.entry_year,
    committee_name: committeeName,
    position: member.position,
    member_active: member.is_active,
  };
}

export async function issueCard(
  memberId: string,
  expiryDate: string,
  committeeId: string | null = null,
): Promise<MembershipCard> {
  const sectionId = committeeId?.trim() || null;
  const sb = getSupabase();

  // A card is scoped to one committee/workgroup/publication. In particular,
  // do not reuse (or extend) another section's active card: a person in three
  // sections can have three independent, simultaneously valid cards.
  const localState = sb ? null : loadLocalState();
  const member = localState
    ? localState.members.find((item) => item.id === memberId)
    : await getMember(memberId);
  if (!member) throw new Error('عضو یافت نشد.');
  const sectionIds = committeeIdsOf(member);
  if (sectionId && !sectionIds.includes(sectionId)) {
    throw new Error('این عضو به کمیته، کارگروه یا نشریه انتخاب‌شده متصل نیست.');
  }
  if (localState) {
    const session = await getSession();
    if (session?.profile.role === 'committee_head') {
      if (!sharesProfileCommittee(session.profile, member)) {
        throw new Error('این عضو در محدودهٔ مدیریت کارت شما نیست.');
      }
      if (sectionId && !committeeIdsOf(session.profile).includes(sectionId)) {
        throw new Error('صدور کارت برای این بخش در محدودهٔ کمیته‌های شما نیست.');
      }
    }
  }

  const existingCards = localState ? localState.cards : await listCards();
  const existing = existingCards.find((card) =>
    card.member_id === memberId
    && card.status === 'active'
    && (card.committee_id ?? null) === sectionId);
  if (existing) {
    await updateCard(existing.id, { expiry_date: expiryDate });
    return { ...existing, expiry_date: expiryDate };
  }

  const row: MembershipCard = {
    id: uid(),
    member_id: memberId,
    committee_id: sectionId,
    code: await uniqueVerificationCode('membership_cards', 'CARD'),
    expiry_date: expiryDate,
    issued_at: new Date().toISOString(),
    status: 'active',
  };
  if (!sb) {
    updateLocalState((state) => state.cards.push(row));
    return row;
  }
  const { data, error } = await sb.from(umsaTable('membership_cards')).insert(row).select().single();
  if (error) throw new Error(error.message);
  return data as MembershipCard;
}

export async function updateCard(id: string, patch: Partial<MembershipCard>): Promise<void> {
  const sb = getSupabase();
  if (!sb) {
    updateLocalState((s) => {
      const c = s.cards.find((x) => x.id === id);
      if (c) Object.assign(c, patch);
    });
    return;
  }
  const { error } = await sb.from(umsaTable('membership_cards')).update(patch).eq('id', id);
  if (error) throw new Error(error.message);
}

// ─── Card requests and member/admin messages ────────────────────────────────

function isManagerRole(role: Role): boolean {
  return role === 'super_admin' || role === 'secretary';
}

function canViewAllMessages(profile: Profile): boolean {
  return isManagerRole(profile.role) || profile.role === 'pr';
}

function canMessageMember(profile: Profile, member: Member): boolean {
  if (isOwnMemberProfile(profile, member.id)) return true;
  if (canViewAllMessages(profile)) return true;
  return profile.role === 'committee_head' && sharesProfileCommittee(profile, member);
}

function canReviewMemberLocally(profile: Profile, member: Member | undefined): boolean {
  if (isManagerRole(profile.role)) return true;
  return profile.role === 'committee_head' && sharesProfileCommittee(profile, member);
}

export async function listCardRequests(): Promise<CardRequest[]> {
  const sb = getSupabase();
  if (!sb) {
    const session = await getSession();
    if (!session) return [];
    const state = loadLocalState();
    return state.card_requests.filter((request) =>
      localCardRequestVisibleToProfile(state, session.profile, request));
  }
  const { data, error } = await sb.from(umsaTable('card_requests')).select('*').order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as CardRequest[];
}

export async function createCardRequest(input: NewCardRequest): Promise<CardRequest> {
  const session = await getSession();
  if (!session || !isOwnMemberProfile(session.profile, input.member_id)) {
    throw new Error('درخواست کارت فقط برای پرونده عضو خودتان امکان‌پذیر است.');
  }
  const note = input.note.trim();
  if (note.length > 1000) throw new Error('توضیح درخواست کارت بیش از حد طولانی است.');
  const sectionId = input.committee_id?.trim() || null;
  const sb = getSupabase();
  const localState = sb ? null : loadLocalState();
  const member = localState
    ? localState.members.find((item) => item.id === input.member_id)
    : await getMember(input.member_id);
  if (!member) throw new Error('پرونده عضو یافت نشد.');
  if (sectionId && !committeeIdsOf(member).includes(sectionId)) {
    throw new Error('این عضو به بخش انتخاب‌شده متصل نیست.');
  }

  const cards = localState ? localState.cards : await listCards();
  const requests = localState ? localState.card_requests : await listCardRequests();
  const hasActiveCard = cards.some((card) => card.member_id === input.member_id
    && card.status === 'active'
    && (sectionId ? (card.committee_id ?? null) === sectionId : true));
  if (hasActiveCard) {
    throw new Error(sectionId ? 'برای این بخش کارت فعال وجود دارد.' : 'برای این عضو کارت فعال وجود دارد.');
  }
  const hasPendingRequest = requests.some((request) => request.member_id === input.member_id
    && request.status === 'pending'
    && (sectionId ? (request.committee_id ?? null) === sectionId : true));
  if (hasPendingRequest) {
    throw new Error('درخواست در حال بررسی برای این بخش قبلاً ثبت شده است.');
  }

  if (sb) {
    const { data, error } = await sb.from(umsaTable('card_requests')).insert({
      member_id: input.member_id,
      committee_id: sectionId,
      note,
    }).select().single();
    if (error) throw new Error(error.message);
    return data as CardRequest;
  }
  const row: CardRequest = {
    ...input,
    committee_id: sectionId,
    note,
    id: uid(),
    status: 'pending',
    reviewed_by: null,
    reviewed_at: null,
    created_at: new Date().toISOString(),
  };
  updateLocalState((current) => current.card_requests.push(row));
  return row;
}

export async function reviewCardRequest(
  id: string,
  status: CardRequest['status'],
): Promise<void> {
  if (status !== 'approved' && status !== 'rejected') throw new Error('وضعیت درخواست نامعتبر است.');
  const session = await getSession();
  if (!session) throw new Error('برای بررسی درخواست وارد شوید.');
  const reviewedAt = new Date().toISOString();
  const sb = getSupabase();
  if (!sb) {
    const state = loadLocalState();
    const request = state.card_requests.find((item) => item.id === id);
    const member = state.members.find((item) => item.id === request?.member_id);
    const sectionAllowed = session.profile.role !== 'committee_head'
      || !request?.committee_id
      || committeeIdsOf(session.profile).includes(request.committee_id);
    if (!request || request.status !== 'pending' || !member || !sectionAllowed
      || !canReviewMemberLocally(session.profile, member)) {
      throw new Error('شما به بررسی این درخواست دسترسی ندارید یا درخواست قبلاً بررسی شده است.');
    }
    updateLocalState((current) => {
      const target = current.card_requests.find((item) => item.id === id);
      if (target) Object.assign(target, { status, reviewed_by: session.profile.id, reviewed_at: reviewedAt });
    });
    return;
  }
  const { error } = await sb.rpc('umsa_review_card_request', {
    p_request_id: id,
    p_status: status,
  });
  if (error) throw new Error(error.message);
}

export async function listMessages(): Promise<AdminMessage[]> {
  const sb = getSupabase();
  if (!sb) {
    const session = await getSession();
    if (!session) return [];
    const state = loadLocalState();
    const messages = canViewAllMessages(session.profile)
      ? state.messages
      : session.profile.role === 'committee_head'
        ? state.messages.filter((message) => {
          const member = state.members.find((item) => item.id === message.member_id);
          return message.member_id === session.profile.member_id
            || (member ? sharesProfileCommittee(session.profile, member) : false);
        })
        : state.messages.filter((message) => message.member_id === session.profile.member_id);
    return [...messages].sort((a, b) => a.created_at.localeCompare(b.created_at));
  }
  const { data, error } = await sb.from(umsaTable('messages')).select('*').order('created_at');
  if (error) throw new Error(error.message);
  return (data ?? []) as AdminMessage[];
}

export async function createMessage(input: NewAdminMessage): Promise<AdminMessage> {
  const session = await getSession();
  if (!session || input.sender_profile_id !== session.profile.id) {
    throw new Error('فرستنده پیام معتبر نیست.');
  }
  const targetMember = await getMember(input.member_id);
  if (!targetMember || !canMessageMember(session.profile, targetMember)) {
    throw new Error('شما به این گفت‌وگو دسترسی ندارید.');
  }
  const body = input.body.trim();
  if (!body || body.length > 2000) throw new Error('متن پیام باید بین ۱ تا ۲۰۰۰ کاراکتر باشد.');
  const sb = getSupabase();
  if (!sb) {
    const row: AdminMessage = {
      member_id: input.member_id,
      sender_profile_id: session.profile.id,
      body,
      id: uid(),
      created_at: new Date().toISOString(),
    };
    updateLocalState((state) => { state.messages.push(row); });
    return row;
  }
  const { data, error } = await sb.from(umsaTable('messages')).insert({
    member_id: input.member_id,
    sender_profile_id: session.profile.id,
    body,
  }).select().single();
  if (error) throw new Error(error.message);
  return data as AdminMessage;
}

// ─── Profiles / users ────────────────────────────────────────────────────────

export async function listProfiles(): Promise<Profile[]> {
  const sb = getSupabase();
  if (!sb) return loadLocalState().profiles;
  const { data, error } = await sb.from(umsaTable('profiles')).select('*').order('created_at');
  if (error) throw new Error(error.message);
  return (data ?? []) as Profile[];
}

export async function updateProfile(id: string, patch: Partial<Profile>): Promise<void> {
  const sb = getSupabase();
  const hasCommitteePatch = 'committee_id' in patch || 'committee_ids' in patch;
  let existing: CommitteeFields | null = null;
  if (hasCommitteePatch) {
    if (sb) {
      const { data, error } = await sb.from(umsaTable('profiles'))
        .select('committee_id, committee_ids').eq('id', id).single();
      if (error) throw new Error(error.message);
      existing = data as CommitteeFields;
    } else {
      existing = loadLocalState().profiles.find((profile) => profile.id === id) ?? null;
    }
  }
  const normalized = hasCommitteePatch ? normalizeCommitteeFields(patch, existing) : patch;
  if (!sb) {
    updateLocalState((s) => {
      const p = s.profiles.find((x) => x.id === id);
      if (p) Object.assign(p, normalized);
    });
    return;
  }
  const { error } = await sb.from(umsaTable('profiles')).update(normalized).eq('id', id);
  if (error) throw new Error(error.message);
}

export async function createLocalUser(
  email: string,
  password: string,
  fullName: string,
  role: Role,
  committeeId: string | null,
  memberId: string | null,
  committeeIds?: string[],
): Promise<Profile> {
  const sb = getSupabase();
  const allCommitteeIds = committeeIdsOf({ committee_id: committeeId, committee_ids: committeeIds });
  const primaryCommitteeId = allCommitteeIds[0] ?? null;
  if (sb) {
    // The Edge Function verifies the caller's JWT and checks the super-admin
    // role in Postgres. The service-role key never reaches the browser.
    const { data, error } = await sb.functions.invoke('umsa-create-user', {
      body: {
        email, password, full_name: fullName, role,
        committee_id: primaryCommitteeId, committee_ids: allCommitteeIds, member_id: memberId,
      },
    });
    if (error) {
      let message = error.message;
      const response = (error as { context?: Response }).context;
      if (response) {
        const body = await response.json().catch(() => null) as { error?: string } | null;
        if (body?.error) message = body.error;
      }
      throw new Error(message || 'ساخت کاربر ناموفق بود.');
    }
    const result = data as { ok?: boolean; id?: string } | null;
    if (!result?.ok || !result.id) throw new Error('پاسخ ساخت کاربر معتبر نبود.');
    const { data: profile, error: profileError } = await sb
      .from(umsaTable('profiles'))
      .select('*')
      .eq('id', result.id)
      .single();
    if (profileError || !profile) throw new Error(profileError?.message || 'پروفایل کاربر ساخته نشد.');
    // Older deployments of the Edge Function only know committee_id. Apply
    // the complete set through the super-admin-only profile policy as well.
    const { data: updated, error: committeeError } = await sb
      .from(umsaTable('profiles'))
      .update({ committee_id: primaryCommitteeId, committee_ids: allCommitteeIds })
      .eq('id', result.id)
      .select('*')
      .single();
    if (committeeError) throw new Error(committeeError.message);
    return (updated ?? profile) as Profile;
  }
  const state = loadLocalState();
  if (state.profiles.some((p) => p.email.toLowerCase() === email.toLowerCase())) {
    throw new Error('این ایمیل قبلاً ثبت شده است.');
  }
  const profile: Profile = {
    id: uid(), email, full_name: fullName, role,
    committee_id: primaryCommitteeId, committee_ids: allCommitteeIds,
    member_id: memberId, is_active: true,
    created_at: new Date().toISOString(),
  };
  updateLocalState((s) => s.profiles.push(profile));
  saveLocalPassword(email, password);
  return profile;
}

// ─── Backup / seed ───────────────────────────────────────────────────────────

export async function exportAll(): Promise<DbState> {
  return getAllState();
}

export async function importAll(state: DbState): Promise<void> {
  baseDataPromise = null;
  const sb = getSupabase();
  if (!sb) {
    saveLocalState({
      ...state,
      evaluation_criteria: state.evaluation_criteria ?? [],
      evaluation_scores: state.evaluation_scores ?? [],
    });
    if (state.profiles.length === 0) localStorage.setItem(LOCAL_EMPTY_KEY, '1');
    else localStorage.removeItem(LOCAL_EMPTY_KEY);
    return;
  }
  // Restore domain data without deleting auth.users or the current admin's
  // profile. In Supabase this is a safe merge/upsert; local mode remains a
  // full-file restore. Auth profiles are managed by Supabase Auth, not JSON.
  const restore = async (table: string, rows: unknown[]) => {
    if (!rows.length) return;
    const { error } = await sb.from(umsaTable(table)).upsert(rows, { onConflict: 'id' });
    if (error) throw new Error(`${table}: ${error.message}`);
  };
  await restore('committees', state.committees);
  await restore('members', state.members);
  await restore('activities', state.activities);
  await restore('activity_people', state.activity_people);
  await restore('certificate_templates', state.templates);
  await restore('certificates', state.certificates);
  await restore('member_records', state.records);
  await restore('membership_cards', state.cards);
  // Support rows are append-only for members. The super-admin-only RPC
  // restores historical rows without weakening the browser table policies.
  if ((state.card_requests?.length ?? 0) > 0 || (state.messages?.length ?? 0) > 0) {
    const { error } = await sb.rpc('umsa_restore_support_data', {
      p_requests: state.card_requests ?? [],
      p_messages: state.messages ?? [],
    });
    if (error) throw new Error(error.message);
  }

  // Evaluation tables are RPC-only in the browser. Restore them through the
  // same guarded operations as the UI, merging with current criteria instead
  // of deleting criteria that are absent from an older backup file.
  const importedCriteria = state.evaluation_criteria ?? [];
  const importedScores = state.evaluation_scores ?? [];
  const evaluationActivityIds = new Set<string>([
    ...importedCriteria.map((criterion) => criterion.activity_id),
    ...importedScores.map((score) => score.activity_id),
  ]);
  for (const activityId of evaluationActivityIds) {
    const current = await getActivityEvaluation(activityId);
    const criteriaById = new Map(current.criteria.map((criterion) => [criterion.id, criterion]));
    for (const criterion of importedCriteria.filter((item) => item.activity_id === activityId)) {
      criteriaById.set(criterion.id, criterion);
    }
    if (criteriaById.size > 0) {
      await saveEvaluationCriteria(activityId, [...criteriaById.values()].map((criterion) => ({
        id: criterion.id,
        name: criterion.name,
        max_score: Number(criterion.max_score),
        kind: criterion.kind,
        sort_order: Number(criterion.sort_order),
      })));
    }
    const scores = importedScores.filter((score) => score.activity_id === activityId);
    if (scores.length > 0) {
      await saveEvaluationScores(activityId, scores.map((score) => ({
        criterion_id: score.criterion_id,
        member_id: score.member_id,
        score: Number(score.score),
        note: score.note ?? '',
      })));
    }
  }
}

export async function seedBaseData(): Promise<void> {
  await ensureBaseData();
}

export async function seedDemoData(): Promise<void> {
  baseDataPromise = null;
  const sb = getSupabase();
  if (sb) {
    // Demo members and auth profiles must never be imported into a real
    // Supabase project. Only non-personal base configuration is safe there.
    await ensureBaseData();
    return;
  }
  const state = buildSeedState();
  saveLocalState(state);
  localStorage.removeItem(LOCAL_EMPTY_KEY);
  for (const [email, pw] of Object.entries(DEMO_PASSWORDS)) saveLocalPassword(email, pw);
}

export async function clearAllData(): Promise<void> {
  baseDataPromise = null;
  const sb = getSupabase();
  if (!sb) {
    saveLocalState({ committees: [], members: [], activities: [], activity_people: [], evaluation_criteria: [], evaluation_scores: [], templates: [], certificates: [], records: [], cards: [], profiles: [], card_requests: [], messages: [] });
    clearLocalPasswords();
    localStorage.removeItem(LOCAL_SESSION_KEY);
    localStorage.setItem(LOCAL_EMPTY_KEY, '1');
    return;
  }
  // Never delete auth.users or profiles through the browser. In Supabase
  // mode, clear only association data and leave user accounts intact.
  for (const table of [
    'messages', 'card_requests', 'certificates', 'member_records', 'membership_cards', 'activity_people',
    'activities', 'members', 'certificate_templates', 'committees',
  ]) {
    const { error } = await sb
      .from(umsaTable(table))
      .delete()
      .neq('id', '00000000-0000-0000-0000-000000000000');
    if (error) throw new Error(`${table}: ${error.message}`);
  }
}

export function todayIsoLocal(): string {
  return todayIso();
}
