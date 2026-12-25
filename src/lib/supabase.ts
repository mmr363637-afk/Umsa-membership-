import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const isSupabaseConfigured = Boolean(
  url && anonKey && !url.includes('YOUR_PROJECT_REF') && !anonKey.includes('YOUR_ANON'),
);

let client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient | null {
  if (!isSupabaseConfigured) return null;
  if (!client) {
    client = createClient(url!, anonKey!, {
      auth: { persistSession: true, autoRefreshToken: true },
    });
  }
  return client;
}

export function siteUrl(): string {
  const env = import.meta.env.VITE_SITE_URL as string | undefined;
  if (env && env.trim()) return env.replace(/\/$/, '');
  const basePath = (import.meta.env.BASE_URL as string).replace(/\/$/, '');
  return `${window.location.origin}${basePath}`;
}

export function verifyCertificateUrl(code: string): string {
  return `${siteUrl()}/verify/certificate/${code}`;
}

export function verifyMemberUrl(code: string): string {
  return `${siteUrl()}/verify/member/${code}`;
}
