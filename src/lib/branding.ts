import { getSupabase } from './supabase';

/**
 * Return the provisioned secretary signature as an image data URL.
 *
 * The database RPC checks for an active UMSA profile and the branding table
 * has no direct anonymous/authenticated table grant. No service-role key or
 * public storage URL is used here. Missing assets simply leave the printed
 * signature line in place.
 */
export async function getSecretarySignatureDataUrl(): Promise<string | null> {
  const sb = getSupabase();
  if (!sb) return null;
  const { data, error } = await sb.rpc('umsa_certificate_signature');
  if (error) return null;
  const base64 = typeof data === 'string' ? data.replace(/\s/g, '') : '';
  return base64 ? `data:image/png;base64,${base64}` : null;
}
