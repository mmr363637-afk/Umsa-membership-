import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const INVALID_LOGIN = 'Invalid login credentials';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

function normalizeDigits(value: string): string {
  return value
    .replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
}

function toFaDigits(value: string): string {
  return value.replace(/[0-9]/g, (digit) => '۰۱۲۳۴۵۶۷۸۹'[Number(digit)]);
}

function toArDigits(value: string): string {
  return value.replace(/[0-9]/g, (digit) => '٠١٢٣٤٥٦٧٨٩'[Number(digit)]);
}

function studentNumberVariants(identifier: string): string[] {
  const normalized = normalizeDigits(identifier).replace(/[\s-]/g, '');
  if (!normalized) return [];
  return [...new Set([identifier, identifier.trim(), normalized, toFaDigits(normalized), toArDigits(normalized)])];
}

// Best-effort protection for the public login endpoint. A WAF/edge rate limit
// should still be added for production because serverless isolates are not a
// durable rate-limit store.
const attempts = new Map<string, { count: number; resetAt: number }>();
function tooMany(key: string, maximum: number): boolean {
  const now = Date.now();
  const current = attempts.get(key);
  if (!current || current.resetAt <= now) {
    attempts.set(key, { count: 1, resetAt: now + 60_000 });
    return false;
  }
  current.count += 1;
  return current.count > maximum;
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  try {
    const url = Deno.env.get('SUPABASE_URL');
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!url || !anonKey || !serviceKey) {
      return json({ error: 'Server configuration is incomplete' }, 500);
    }

    const body = await request.json().catch(() => null);
    const identifier = String(body?.identifier ?? '').trim();
    const password = String(body?.password ?? '');
    if (!identifier || !password || identifier.includes('@')) {
      return json({ error: INVALID_LOGIN }, 401);
    }

    const forwardedFor = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    const normalizedIdentifier = normalizeDigits(identifier).replace(/[\s-]/g, '');
    if (
      tooMany(`ip:${forwardedFor}`, 120) ||
      tooMany(`account:${forwardedFor}:${normalizedIdentifier}`, 12)
    ) {
      return json({ error: 'Too many requests' }, 429);
    }

    const adminClient = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const variants = studentNumberVariants(identifier);
    if (variants.length === 0) return json({ error: INVALID_LOGIN }, 401);
    const { data: members, error: memberError } = await adminClient
      .from('umsa_members')
      .select('id, student_number')
      .in('student_number', variants)
      .limit(10);
    if (memberError || !members) return json({ error: INVALID_LOGIN }, 401);

    const uniqueMembers = [...new Map(members.map((member) => [member.id, member])).values()];
    if (uniqueMembers.length !== 1) return json({ error: INVALID_LOGIN }, 401);

    const { data: profiles, error: profileError } = await adminClient
      .from('umsa_profiles')
      .select('id, email, is_active')
      .eq('member_id', uniqueMembers[0].id)
      .limit(2);
    if (
      profileError ||
      !profiles ||
      profiles.length !== 1 ||
      !profiles[0].email ||
      !profiles[0].is_active
    ) {
      return json({ error: INVALID_LOGIN }, 401);
    }

    // Auth verifies the password. No email or member data is returned on
    // failure, and the browser receives tokens only after a successful login.
    const authClient = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await authClient.auth.signInWithPassword({
      email: profiles[0].email,
      password,
    });
    if (error || !data.session || !data.user) return json({ error: INVALID_LOGIN }, 401);

    return json({
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
      expires_in: data.session.expires_in,
      user_id: data.user.id,
    });
  } catch {
    return json({ error: INVALID_LOGIN }, 401);
  }
});
