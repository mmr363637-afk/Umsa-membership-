/** Resolve a public asset against Vite's configured base path (including GitHub Pages). */
export function assetUrl(path: string): string {
  const configured = import.meta.env.BASE_URL as string;
  const base = configured.endsWith('/') ? configured : `${configured}/`;
  return `${base}${path.replace(/^\/+/, '')}`;
}

export interface CommitteeBrand {
  /** Main color used for this entity's card. */
  color: string;
  /** Header color used by the portrait membership card. */
  header: string;
  /** Light card background; SCOME keeps the reference card's periwinkle. */
  body: string;
  /** Text color on the header. */
  headerText: string;
  /** English subtitle shown next to the official logo. */
  subtitle: string;
}

/**
 * Drive artwork and card-palette candidates, separate from the old concept
 * SVGs. Only SCOPH, SCORA, SCORP and AVECINA (formerly PUB) mappings were
 * explicitly confirmed by the owner; other mappings still require confirmation.
 */
const COMMITTEE_BRANDS: Record<string, CommitteeBrand> = {
  SCOME: { color: '#101175', header: '#101175', body: '#797DD5', headerText: '#FFFFFF', subtitle: 'Medical education' },
  SCOPH: { color: '#F67C3D', header: '#F67C3D', body: '#F9E3D7', headerText: '#174060', subtitle: 'Public health' },
  SCORA: { color: '#BD222A', header: '#BD222A', body: '#F6E1E3', headerText: '#FFFFFF', subtitle: 'Human rights & peace' },
  SCORP: { color: '#5F903F', header: '#5F903F', body: '#E7EFDF', headerText: '#102A43', subtitle: 'Research exchange' },
  SCOR: { color: '#1EC9E7', header: '#0A2B56', body: '#DDF6FA', headerText: '#FFFFFF', subtitle: 'Sexual & reproductive health' },
  PR: { color: '#FF6B57', header: '#174060', body: '#FDE5E1', headerText: '#FFFFFF', subtitle: 'Public relations' },
  SPARKS: { color: '#714DFF', header: '#174060', body: '#E9E4FF', headerText: '#FFFFFF', subtitle: 'UMSA working group' },
  CAPACITY: { color: '#1E9E6B', header: '#174060', body: '#DFF3E9', headerText: '#FFFFFF', subtitle: 'Capacity building' },
  AVECINA: { color: '#0B1C30', header: '#0B1C30', body: '#E5EAF0', headerText: '#FFFFFF', subtitle: 'UMSA publication' },
};

// Candidate Drive paths. SCOPH, SCORA, SCORP and AVECINA (formerly PUB) are
// the explicitly confirmed mappings; all other entries remain pending confirmation.
const COMMITTEE_LOGO_PATHS: Record<string, string> = {
  SCOME: '/logos/committees/scome.png',
  SCOPH: '/logos/committees/scoph.png',
  SCORA: '/logos/committees/scora.png',
  SCORP: '/logos/committees/scorp.png',
  SCOR: '/logos/committees/scor.png',
  PR: '/logos/committees/pr.png',
  SPARKS: '/logos/committees/sparks.png',
  CAPACITY: '/logos/committees/capacity.png',
  AVECINA: '/logos/committees/avecina.png', // pub.png remains only a legacy asset alias.
};

// Accept the codes stored by the app as well as the labels printed on the
// Drive artwork. The first form also handles "CODE — Persian name" labels.
const COMMITTEE_ALIASES: Record<string, string> = {
  SPARK: 'SPARKS',
  'SPARKS': 'SPARKS',
  CAPACITY: 'CAPACITY',
  CAPACITYBUILDING: 'CAPACITY',
  CB: 'CAPACITY',
  PUBLIC: 'PR',
  PUBLICRELATIONS: 'PR',
  PUB: 'AVECINA',
  AVECINA: 'AVECINA',
  PUBLICATION: 'AVECINA',
  PUBLICATIONS: 'AVECINA',
  PUBLISHING: 'AVECINA',
};

function normalizeCode(value: string): string {
  return value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** Resolve a committee code, a Drive label, or a "CODE — Persian name" label. */
export function committeeCode(name?: string | null): string | null {
  if (!name?.trim()) return null;
  const label = name.trim();
  const firstToken = label.split(/\s+/)[0] ?? '';
  const candidates = [firstToken, label];
  for (const candidate of candidates) {
    const normalized = normalizeCode(candidate);
    if (!normalized) continue;
    if (COMMITTEE_LOGO_PATHS[normalized]) return normalized;
    const alias = COMMITTEE_ALIASES[normalized];
    if (alias) return alias;
    // "CAPACITY BUILDING — ..." and "PUBLIC RELATIONS — ..." are labels,
    // rather than a single code token.
    const fullNormalized = normalizeCode(label.split(' — ')[0]);
    if (COMMITTEE_LOGO_PATHS[fullNormalized]) return fullNormalized;
    const fullAlias = COMMITTEE_ALIASES[fullNormalized];
    if (fullAlias) return fullAlias;
  }
  return null;
}

/** Return the Drive logo candidate for a committee/workgroup/publication code. */
export function committeeLogoUrl(name?: string | null): string | null {
  const code = committeeCode(name);
  const path = code ? COMMITTEE_LOGO_PATHS[code] : undefined;
  return path ? assetUrl(path) : null;
}

/** Return the card palette for a known entity, with a safe custom fallback. */
export function committeeBrand(name?: string | null, fallbackColor = '#0E8FA8'): CommitteeBrand {
  const code = committeeCode(name);
  if (code && COMMITTEE_BRANDS[code]) return COMMITTEE_BRANDS[code];
  return {
    color: fallbackColor,
    header: fallbackColor,
    body: '#E6F4F7',
    headerText: '#FFFFFF',
    subtitle: 'UMSA member section',
  };
}
