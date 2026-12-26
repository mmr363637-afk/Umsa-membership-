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

function upgradeLegacyLocalTemplates(state: DbState): DbState {
  if (!Array.isArray(state.templates)) return state;
  let changed = false;
  const templates = state.templates.map((template) => {
    if (!template.is_default || template.background_url
      || !['participant', 'executive', 'instructor'].includes(template.type)
      || !Array.isArray(template.layout?.blocks)) return template;
    let templateChanged = false;
    const blocks = template.layout.blocks.map((block) => {
      // Only the old built-in recipient block is upgraded. In particular, do
      // not reset coordinates on a custom template that already uses the
      // English variable; those edits must remain editable.
      if (block.text !== '{{full_name}}') return block;
      changed = true;
      templateChanged = true;
      return {
        ...block,
        text: '{{full_name_en}}', x: 3.3, y: 43.5, width: 84,
        font_size: 96, align: 'center' as const, line_height: 1.25,
      };
    });
    return templateChanged ? { ...template, layout: { ...template.layout, blocks } } : template;
  });
  return changed ? { ...state, templates } : state;
}

export function loadLocalState(): DbState {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (!raw) return emptyState();
    const parsed = JSON.parse(raw) as DbState;
    return upgradeLegacyLocalTemplates({ ...emptyState(), ...parsed });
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
