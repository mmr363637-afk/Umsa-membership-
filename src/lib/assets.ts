/** Resolve a public asset against Vite's configured base path (including GitHub Pages). */
export function assetUrl(path: string): string {
  const configured = import.meta.env.BASE_URL as string;
  const base = configured.endsWith('/') ? configured : `${configured}/`;
  return `${base}${path.replace(/^\/+/, '')}`;
}

// Concept artwork is kept separate from the official UMSA wordmark. The
// mapping is keyed by the committee code used by the existing data model.
const COMMITTEE_LOGOS: Record<string, string> = {
  SCOME: '/logos/committees/scome.svg',
  SCOPH: '/logos/committees/scoph.svg',
  SCORA: '/logos/committees/scora.svg',
  SCORP: '/logos/committees/scorp.svg',
  SCOR: '/logos/committees/scor.svg',
  PR: '/logos/committees/pr.svg',
  SPARKS: '/logos/committees/sparks.svg',
  PUB: '/logos/committees/pub.svg',
};

/** Return the concept logo for a committee code or a "CODE — Persian name" label. */
export function committeeLogoUrl(name?: string | null): string | null {
  const code = name?.trim().toUpperCase().split(/\s+/)[0]?.replace(/[^A-Z0-9]/g, '');
  const path = code ? COMMITTEE_LOGOS[code] : undefined;
  return path ? assetUrl(path) : null;
}
