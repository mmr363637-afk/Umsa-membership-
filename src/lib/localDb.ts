import type { DbState } from './types';
import { buildSeedState, DEMO_COMMITTEES } from './seed';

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
      // Upgrade the old Persian-variable block and the exact layout produced
      // by the previous built-in English-template migration. Do not reset a
      // custom template or a manually repositioned built-in recipient block.
      const isPreviousEnglishLayout = block.text === '{{full_name_en}}'
        && Number(block.x) === 3.3 && Number(block.y) === 43.5
        && Number(block.width) === 84 && Number(block.font_size) === 96
        && block.align === 'center' && Number(block.line_height) === 1.25;
      if (block.text !== '{{full_name}}' && !isPreviousEnglishLayout) return block;
      changed = true;
      templateChanged = true;
      return {
        ...block,
        text: '{{full_name_en}}', x: 3.3, y: 45, width: 84,
        font_size: 84, align: 'center' as const, line_height: 1.25,
      };
    });
    return templateChanged ? { ...template, layout: { ...template.layout, blocks } } : template;
  });
  return changed ? { ...state, templates } : state;
}

const LEGACY_COMMITTEE_LABELS: Record<string, string> = {
  SCORA: 'حقوق بشر و صلح',
  SCORP: 'پژوهش',
  SCOR: 'سلامت جنسی و باروری',
};

// Some browsers already have the corrected Persian label but retained the
// old English description. Recognize both legacy forms so the English name is
// corrected too, without touching custom committee rows.
const LEGACY_COMMITTEE_DESCRIPTIONS: Record<string, string> = {
  SCORA: 'کمیته حقوق بشر و صلح (Standing Committee on Human Rights and Peace)',
  SCORP: 'کمیته پژوهش (Standing Committee on Research Exchange)',
  SCOR: 'کمیته سلامت جنسی و باروری (Standing Committee on Sexual and Reproductive Health)',
};

/** Upgrade only the known built-in labels; custom committee names stay intact. */
function upgradeLegacyCommitteeNames(state: DbState): DbState {
  if (!Array.isArray(state.committees)) return state;
  const canonical = new Map(DEMO_COMMITTEES.map((committee) => [committee.name, committee] as const));
  let changed = false;
  const committees = state.committees.map((committee) => {
    const current = canonical.get(committee.name);
    const hasLegacyLabel = committee.name_fa === LEGACY_COMMITTEE_LABELS[committee.name];
    const hasLegacyDescription = committee.description === LEGACY_COMMITTEE_DESCRIPTIONS[committee.name];
    if (!current || (!hasLegacyLabel && !hasLegacyDescription)) return committee;
    changed = true;
    return { ...committee, name_fa: current.name_fa, description: current.description };
  });
  return changed ? { ...state, committees } : state;
}

export function loadLocalState(): DbState {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (!raw) return emptyState();
    const parsed = JSON.parse(raw) as DbState;
    return upgradeLegacyCommitteeNames(upgradeLegacyLocalTemplates({ ...emptyState(), ...parsed }));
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
