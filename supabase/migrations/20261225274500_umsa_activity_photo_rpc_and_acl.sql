-- Keep activity-photo writes narrow even for the PR role. PR can manage the
-- private archive, but must not gain general permission to edit activity rows.
-- This follow-up is additive; do not replay earlier applied UMSA migrations.
-- Local counterpart of the already-applied remote migration 20261225224724;
-- see README.md in this directory before running it on an existing project.

create or replace function public.umsa_update_activity_photos(
  p_activity_id uuid,
  p_photo_urls text[]
)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_profile public.umsa_profiles%rowtype;
  v_activity public.umsa_activities%rowtype;
begin
  if auth.uid() is null then
    raise exception 'authentication required';
  end if;

  select * into v_profile from public.umsa_profiles
    where id = auth.uid() and is_active;
  if not found then
    raise exception 'authentication required';
  end if;

  select * into v_activity from public.umsa_activities where id = p_activity_id;
  if not found then
    raise exception 'activity not found';
  end if;
  if v_activity.status <> 'held' then
    raise exception 'photos can only be changed for held activities';
  end if;

  if not (
    v_profile.role in ('super_admin', 'secretary', 'pr')
    or (
      v_profile.role = 'committee_head'
      and v_activity.committee_id = any(public.umsa_current_committee_ids())
    )
  ) then
    raise exception 'not allowed to change photos for this activity';
  end if;

  if p_photo_urls is null
    or coalesce(array_length(p_photo_urls, 1), 0) > 100
    or exists (
      select 1 from unnest(p_photo_urls) as photo(url)
      where url is null or btrim(url) = '' or char_length(url) > 2000
    ) then
    raise exception 'invalid activity photo list';
  end if;

  -- The security-definer function changes only this column. In particular, PR
  -- cannot use it to change the title, committee, status, or other fields.
  update public.umsa_activities
  set photo_urls = p_photo_urls
  where id = p_activity_id;
end;
$$;

revoke all on function public.umsa_update_activity_photos(uuid, text[]) from public, anon;
grant execute on function public.umsa_update_activity_photos(uuid, text[]) to authenticated;

-- These helpers are used by authenticated RLS policies. Keep that required
-- grant, but remove the default PUBLIC/anon execute privilege so they are not
-- callable as anonymous lookup APIs. Revoking authenticated as well would
-- break RLS; the explicit grant above preserves the required policy path.
revoke all on function public.umsa_current_committee_ids() from public, anon;
revoke all on function public.umsa_member_in_current_committee(uuid) from public, anon;
grant execute on function public.umsa_current_committee_ids() to authenticated;
grant execute on function public.umsa_member_in_current_committee(uuid) to authenticated;
