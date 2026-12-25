/** Resolve a public asset against Vite's configured base path (including GitHub Pages). */
export function assetUrl(path: string): string {
  const configured = import.meta.env.BASE_URL as string;
  const base = configured.endsWith('/') ? configured : `${configured}/`;
  return `${base}${path.replace(/^\/+/, '')}`;
}
