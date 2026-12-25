import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const roles = new Set(['super_admin', 'secretary', 'committee_head', 'pr', 'member']);

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  try {
    const url = Deno.env.get('SUPABASE_URL');
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!url || !anonKey || !serviceKey) return json({ error: 'Server configuration is incomplete' }, 500);

    const authorization = request.headers.get('Authorization');
    if (!authorization) return json({ error: 'Authentication required' }, 401);

    // Verify the caller with their own JWT; never trust a role supplied by the browser.
    const callerClient = createClient(url, anonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await callerClient.auth.getUser();
    if (authError || !authData.user) return json({ error: 'Invalid session' }, 401);

    const adminClient = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: callerProfile, error: profileError } = await adminClient
      .from('umsa_profiles')
      .select('role, is_active')
      .eq('id', authData.user.id)
      .single();
    if (profileError || !callerProfile || callerProfile.role !== 'super_admin' || !callerProfile.is_active) {
      return json({ error: 'Only an active super admin can create users' }, 403);
    }

    const body = await request.json();
    const email = String(body.email ?? '').trim().toLowerCase();
    const password = String(body.password ?? '');
    const fullName = String(body.full_name ?? '').trim();
    const role = String(body.role ?? 'member');
    const committeeId = body.committee_id ? String(body.committee_id) : null;
    const requestedCommitteeIds = Array.isArray(body.committee_ids)
      ? [...new Set(body.committee_ids.map((id: unknown) => String(id)).filter(Boolean))] as string[]
      : [];
    const primaryCommitteeId = requestedCommitteeIds[0] ?? committeeId;
    const committeeIds = requestedCommitteeIds.length > 0
      ? requestedCommitteeIds
      : primaryCommitteeId ? [primaryCommitteeId] : [];
    const memberId = body.member_id ? String(body.member_id) : null;
    if (!/^\S+@\S+\.\S+$/.test(email) || password.length < 6 || !fullName) {
      return json({ error: 'Valid email, full name and a password of at least 6 characters are required' }, 400);
    }
    if (!roles.has(role)) return json({ error: 'Invalid role' }, 400);
    if (role === 'committee_head' && !primaryCommitteeId) {
      return json({ error: 'A committee is required for a committee head' }, 400);
    }

    const { data: created, error: createError } = await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName, app: 'umsa' },
    });
    if (createError || !created.user) return json({ error: createError?.message ?? 'Could not create user' }, 400);

    const { error: updateError } = await adminClient.from('umsa_profiles').upsert({
      id: created.user.id,
      email: created.user.email ?? email,
      full_name: fullName,
      role,
      committee_id: primaryCommitteeId,
      committee_ids: committeeIds,
      member_id: memberId,
      is_active: true,
    }, { onConflict: 'id' });
    if (updateError) {
      // Do not leave an orphaned Auth account when profile provisioning fails.
      await adminClient.auth.admin.deleteUser(created.user.id);
      return json({ error: updateError.message }, 400);
    }

    return json({ ok: true, id: created.user.id });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Unexpected error' }, 500);
  }
});
