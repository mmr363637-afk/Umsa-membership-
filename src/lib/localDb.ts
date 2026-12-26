import type { DbState } from './types';
import { buildSeedState } from './seed';

const DB_KEY = 'umsa-db-v1';
const PW_KEY = 'umsa-local-passwords-v1';

export interface LocalUser {
  email: string;
  password: string;
  profileId: string;
}

function emptyState(): DbState {
  return {
    committees: [],
    members: [],
    activities: [],
    activity_people: [],
    evaluation_criteria: [],
    evaluation_scores: [],
    templates: [],
    certificates: [],
    records: [],
    cards: [],
    profiles: [],
    card_requests: [],
    messages: [],
  };
}

export function loadLocalState(): DbState {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (!raw) return emptyState();
    const parsed = JSON.parse(raw) as DbState;
    return { ...emptyState(), ...parsed };
  } catch {
    return emptyState();
  }
}

export function saveLocalState(state: DbState) {
  try {
    localStorage.setItem(DB_KEY, JSON.stringify(state));
  } catch {
    throw new Error('حجم داده‌ها از ظرفیت مرورگر بیشتر است. تصویر یا پس‌زمینه بزرگ را کاهش دهید یا از حالت Supabase استفاده کنید.');
  }
}

export function updateLocalState(mutator: (s: DbState) => void): DbState {
  const state = loadLocalState();
  mutator(state);
  saveLocalState(state);
  return state;
}

export function resetLocalState(withSeed: boolean): DbState {
  const state = withSeed ? buildSeedState() : emptyState();
  saveLocalState(state);
  return state;
}

export function loadLocalPasswords(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(PW_KEY) ?? '{}');
  } catch {
    return {};
  }
}

export function saveLocalPassword(email: string, password: string) {
  const all = loadLocalPasswords();
  all[email.toLowerCase()] = password;
  localStorage.setItem(PW_KEY, JSON.stringify(all));
}

export function removeLocalPassword(email: string) {
  const all = loadLocalPasswords();
  delete all[email.toLowerCase()];
  localStorage.setItem(PW_KEY, JSON.stringify(all));
}

export function clearLocalPasswords() {
  localStorage.removeItem(PW_KEY);
}
