-- Follow-up: editable Latin names and independent section membership cards.
-- This migration is additive and idempotent. It does not reapply older migrations.

alter table public.umsa_members
  add column if not exists first_name_en text not null default '',
  add column if not exists last_name_en text not null default '';
alter table public.umsa_certificates
  add column if not exists person_name_en text not null default '';
alter table public.umsa_membership_cards
  add column if not exists committee_id uuid references public.umsa_committees(id) on delete set null;
alter table public.umsa_card_requests
  add column if not exists committee_id uuid references public.umsa_committees(id) on delete set null;

create index if not exists umsa_membership_cards_section_idx
  on public.umsa_membership_cards (member_id, committee_id, status);
create index if not exists umsa_card_requests_section_idx
  on public.umsa_card_requests (member_id, committee_id, status);

-- Enforce the same one-active-card-per-member/section rule as the local data
-- layer, including the legacy NULL/general bucket. Do not silently revoke
-- duplicate historical rows; a deployment with duplicates must be reviewed.
create unique index if not exists umsa_membership_cards_one_active_section_idx
  on public.umsa_membership_cards (
    member_id, coalesce(committee_id, '00000000-0000-0000-0000-000000000000'::uuid)
  ) where status = 'active';

-- Replace the old one-pending-request-per-member rule with one pending request
-- per member and section. NULL remains the legacy general-request bucket.
drop index if exists public.umsa_card_requests_one_pending_idx;
create unique index if not exists umsa_card_requests_one_pending_section_idx
  on public.umsa_card_requests (
    member_id, coalesce(committee_id, '00000000-0000-0000-0000-000000000000'::uuid)
  ) where status = 'pending';

-- Backfill only a real Latin name already stored on the member. Never copy a
-- Persian name into the English certificate field.
update public.umsa_certificates as certificate
set person_name_en = trim(concat_ws(' ', member.first_name_en, member.last_name_en))
from public.umsa_members as member
where certificate.member_id = member.id
  and certificate.person_name_en = ''
  and (member.first_name_en <> '' or member.last_name_en <> '');

-- Auth registration stores the optional Latin name alongside the Persian
-- display name. Older clients simply leave these values empty and can edit
-- them later in the profile form.
create or replace function public.umsa_handle_new_user()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_member_id uuid;
  v_student_number text;
  v_full_name text;
  v_first_name text;
  v_last_name text;
  v_full_name_en text;
  v_first_name_en text;
  v_last_name_en text;
begin
  if coalesce(new.raw_user_meta_data ->> 'app', '') <> 'umsa' then
    return new;
  end if;

  v_full_name := trim(coalesce(new.raw_user_meta_data ->> 'full_name', ''));
  v_first_name := split_part(v_full_name, ' ', 1);
  v_last_name := trim(substr(v_full_name, length(v_first_name) + 1));
  v_full_name_en := trim(coalesce(new.raw_user_meta_data ->> 'full_name_en', ''));
  -- Match the local registration fallback for an already-Latin full name;
  -- never copy a Persian name into an English field.
  if v_full_name_en = '' and v_full_name !~ '[؀-ۿ]' then
    v_full_name_en := v_full_name;
  end if;
  v_first_name_en := trim(coalesce(
    nullif(new.raw_user_meta_data ->> 'first_name_en', ''),
    split_part(v_full_name_en, ' ', 1)
  ));
  v_last_name_en := trim(coalesce(
    nullif(new.raw_user_meta_data ->> 'last_name_en', ''),
    trim(substr(v_full_name_en, length(v_first_name_en) + 1))
  ));
  if v_full_name_en = '' then
    v_full_name_en := trim(v_first_name_en || ' ' || v_last_name_en);
  end if;
  v_student_number := regexp_replace(
    translate(
      coalesce(new.raw_user_meta_data ->> 'student_number', ''),
      '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩',
      '01234567890123456789'
    ),
    '[[:space:]-]', '', 'g'
  );

  if v_student_number <> '' then
    insert into public.umsa_members (
      id, first_name, last_name, first_name_en, last_name_en, student_number, email
    ) values (
      gen_random_uuid(), v_first_name, v_last_name, v_first_name_en, v_last_name_en,
      v_student_number, coalesce(new.email, '')
    ) returning id into v_member_id;
  end if;

  insert into public.umsa_profiles (id, email, full_name, role, member_id)
  values (
    new.id, coalesce(new.email, ''), v_full_name, 'member', v_member_id
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists umsa_on_auth_user_created on auth.users;
create trigger umsa_on_auth_user_created
  after insert on auth.users
  for each row execute function public.umsa_handle_new_user();

-- Keep the existing narrow self-service RPC, adding only the two Latin name
-- fields to its allowlist. Committee, role, status and membership number stay
-- admin managed.
create or replace function public.umsa_update_own_member(p_member_id uuid, p_patch jsonb)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_profile public.umsa_profiles%rowtype;
  v_member public.umsa_members%rowtype;
  v_allowed text[] := array[
    'first_name', 'last_name', 'first_name_en', 'last_name_en', 'student_number', 'entry_year',
    'phone', 'email', 'avatar_url', 'bio'
  ];
begin
  if auth.uid() is null then
    raise exception 'authentication required';
  end if;
  select * into v_profile from public.umsa_profiles
    where id = auth.uid() and is_active;
  if not found or v_profile.member_id is distinct from p_member_id then
    raise exception 'not allowed to edit this member';
  end if;
  if jsonb_typeof(p_patch) is distinct from 'object' or p_patch = '{}'::jsonb then
    raise exception 'empty or invalid profile patch';
  end if;
  if exists (
    select 1 from jsonb_object_keys(p_patch) as keys(k)
    where k <> all (v_allowed)
  ) then
    raise exception 'profile field is admin managed';
  end if;
  if exists (
    select 1 from jsonb_each(p_patch) as item
    where jsonb_typeof(item.value) <> 'string'
  ) then
    raise exception 'profile values must be strings';
  end if;
  if char_length(coalesce(p_patch ->> 'first_name', '')) > 100
    or char_length(coalesce(p_patch ->> 'last_name', '')) > 100
    or char_length(coalesce(p_patch ->> 'first_name_en', '')) > 100
    or char_length(coalesce(p_patch ->> 'last_name_en', '')) > 100
    or char_length(coalesce(p_patch ->> 'student_number', '')) > 50
    or char_length(coalesce(p_patch ->> 'entry_year', '')) > 20
    or char_length(coalesce(p_patch ->> 'phone', '')) > 50
    or char_length(coalesce(p_patch ->> 'email', '')) > 254
    or char_length(coalesce(p_patch ->> 'avatar_url', '')) > 2000
    or char_length(coalesce(p_patch ->> 'bio', '')) > 2000 then
    raise exception 'profile value is too long';
  end if;

  select * into v_member from public.umsa_members where id = p_member_id;
  if not found then
    raise exception 'member not found';
  end if;
  if btrim(coalesce(p_patch ->> 'first_name', v_member.first_name)) = ''
    or btrim(coalesce(p_patch ->> 'last_name', v_member.last_name)) = ''
    or btrim(coalesce(p_patch ->> 'student_number', v_member.student_number)) = '' then
    raise exception 'name and student number are required';
  end if;

  update public.umsa_members set
    first_name = coalesce(p_patch ->> 'first_name', first_name),
    last_name = coalesce(p_patch ->> 'last_name', last_name),
    first_name_en = coalesce(p_patch ->> 'first_name_en', first_name_en),
    last_name_en = coalesce(p_patch ->> 'last_name_en', last_name_en),
    student_number = coalesce(p_patch ->> 'student_number', student_number),
    entry_year = coalesce(p_patch ->> 'entry_year', entry_year),
    phone = coalesce(p_patch ->> 'phone', phone),
    email = coalesce(p_patch ->> 'email', email),
    avatar_url = coalesce(p_patch ->> 'avatar_url', avatar_url),
    bio = coalesce(p_patch ->> 'bio', bio),
    updated_at = now()
  where id = p_member_id;

  update public.umsa_profiles set
    full_name = trim(
      coalesce(p_patch ->> 'first_name', v_member.first_name) || ' ' ||
      coalesce(p_patch ->> 'last_name', v_member.last_name)
    )
  where id = auth.uid() and member_id = p_member_id;
end;
$$;

-- Preserve the existing member-level committee scope and additionally require
-- a section card/request to belong to a section led by the caller. NULL remains
-- a legacy general card within that same member-level scope.
create or replace function public.umsa_card_section_scope(p_member_id uuid, p_committee_id uuid)
returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select public.umsa_is_committee_head()
    and public.umsa_member_in_current_committee(p_member_id)
    and (
      p_committee_id is null
      or p_committee_id = any(public.umsa_current_committee_ids())
    );
$$;

-- A section card must point to a section to which its member actually belongs.
-- Committee heads additionally may issue only in their own committees; managers
-- retain the existing broader write access.
create or replace function public.umsa_guard_membership_card_section()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_member_sections uuid[];
  v_section_changed boolean := false;
  v_section_cleared_by_delete boolean := false;
begin
  if tg_op = 'INSERT' then
    v_section_changed := true;
  elsif new.member_id is distinct from old.member_id
    or new.committee_id is distinct from old.committee_id then
    if new.member_id is not distinct from old.member_id
      and new.committee_id is null and old.committee_id is not null
      and not exists (select 1 from public.umsa_committees where id = old.committee_id)
      and (public.umsa_is_manager() or auth.uid() is null) then
      -- Only a manager/service-role committee delete may clear the section.
      v_section_cleared_by_delete := true;
    elsif not public.umsa_is_manager() then
      raise exception 'card ownership and section are admin managed';
    end if;
    v_section_changed := true;
  end if;

  -- Status/expiry changes must remain possible after a member's assignments
  -- change. Validate ownership and scope only when the card is created or its
  -- member/section is deliberately changed by a manager.
  if v_section_changed then
    if new.committee_id is not null then
      select public.umsa_member_committee_ids(new.member_id) into v_member_sections;
      if not new.committee_id = any(coalesce(v_member_sections, '{}'::uuid[])) then
        raise exception 'card section does not belong to this member';
      end if;
    end if;
    if not public.umsa_is_manager()
      and not v_section_cleared_by_delete
      and public.umsa_is_committee_head()
      and not public.umsa_card_section_scope(new.member_id, new.committee_id) then
      raise exception 'card section is outside your committee scope';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists umsa_guard_membership_card_section on public.umsa_membership_cards;
create trigger umsa_guard_membership_card_section
  before insert or update on public.umsa_membership_cards
  for each row execute function public.umsa_guard_membership_card_section();

-- Self-service requests carry the same section validation as issued cards.
create or replace function public.umsa_guard_card_request_section()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_member_sections uuid[];
  v_section_changed boolean := false;
begin
  if tg_op = 'INSERT' then
    v_section_changed := true;
  elsif new.member_id is distinct from old.member_id
    or new.committee_id is distinct from old.committee_id then
    if new.member_id is not distinct from old.member_id
      and new.committee_id is null and old.committee_id is not null
      and not exists (select 1 from public.umsa_committees where id = old.committee_id)
      and (public.umsa_is_manager() or auth.uid() is null) then
      -- Allow only the foreign key's cleanup of a deleted section by a
      -- manager/service role, never by an ordinary authenticated caller.
      null;
    elsif not public.umsa_is_manager() then
      raise exception 'request ownership and section are admin managed';
    end if;
    v_section_changed := true;
  end if;

  -- Reviewing a request only changes status/review metadata. Do not reject that
  -- operation merely because the member's current sections have since changed.
  if v_section_changed and new.committee_id is not null then
    select public.umsa_member_committee_ids(new.member_id) into v_member_sections;
    if not new.committee_id = any(coalesce(v_member_sections, '{}'::uuid[])) then
      raise exception 'requested section does not belong to this member';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists umsa_guard_card_request_section on public.umsa_card_requests;
create trigger umsa_guard_card_request_section
  before insert or update on public.umsa_card_requests
  for each row execute function public.umsa_guard_card_request_section();

-- Before a committee delete cascades, retire its section cards and pending
-- requests. This is the only deletion path that may revoke a section card; it
-- preserves historical rows without turning them into duplicate general cards.
create or replace function public.umsa_retire_section_data_on_committee_delete()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.umsa_membership_cards
  set status = 'revoked'
  where committee_id = old.id and status = 'active';

  update public.umsa_card_requests
  set status = 'rejected', reviewed_at = coalesce(reviewed_at, now())
  where committee_id = old.id and status = 'pending';
  return old;
end;
$$;

drop trigger if exists umsa_retire_section_data_on_committee_delete on public.umsa_committees;
create trigger umsa_retire_section_data_on_committee_delete
  before delete on public.umsa_committees
  for each row execute function public.umsa_retire_section_data_on_committee_delete();


-- Review remains a privileged operation, now scoped to the requested section.
create or replace function public.umsa_review_card_request(p_request_id uuid, p_status text)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_profile public.umsa_profiles%rowtype;
  v_request public.umsa_card_requests%rowtype;
  v_member public.umsa_members%rowtype;
begin
  if p_status is null or p_status not in ('approved', 'rejected') then
    raise exception 'invalid card request status';
  end if;
  select * into v_profile from public.umsa_profiles
    where id = auth.uid() and is_active;
  if not found then
    raise exception 'authentication required';
  end if;
  select * into v_request from public.umsa_card_requests where id = p_request_id;
  if not found or v_request.status <> 'pending' then
    raise exception 'card request is not pending';
  end if;
  select * into v_member from public.umsa_members where id = v_request.member_id;
  if not found then
    raise exception 'member not found';
  end if;
  if not (
    v_profile.role in ('super_admin', 'secretary')
    or public.umsa_card_section_scope(v_request.member_id, v_request.committee_id)
  ) then
    raise exception 'not allowed to review this card request';
  end if;

  update public.umsa_card_requests set
    status = p_status,
    reviewed_by = auth.uid(),
    reviewed_at = now()
  where id = p_request_id and status = 'pending';
  if not found then
    raise exception 'card request is not pending';
  end if;
end;
$$;

-- Apply section scope to card reads/writes while preserving manager, PR and
-- own-member read access. General (NULL) cards/requests retain legacy scope.
drop policy if exists umsa_cards_select on public.umsa_membership_cards;
create policy umsa_cards_select on public.umsa_membership_cards
  for select to authenticated using (
    public.umsa_is_manager() or public.umsa_is_pr()
    or (public.umsa_current_member_id() is not null and member_id = public.umsa_current_member_id())
    or public.umsa_card_section_scope(member_id, committee_id)
  );

drop policy if exists umsa_cards_insert on public.umsa_membership_cards;
create policy umsa_cards_insert on public.umsa_membership_cards
  for insert to authenticated with check (
    public.umsa_is_manager() or public.umsa_card_section_scope(member_id, committee_id)
  );

drop policy if exists umsa_cards_update on public.umsa_membership_cards;
create policy umsa_cards_update on public.umsa_membership_cards
  for update to authenticated using (
    public.umsa_is_manager() or public.umsa_card_section_scope(member_id, committee_id)
  ) with check (
    public.umsa_is_manager() or public.umsa_card_section_scope(member_id, committee_id)
  );

drop policy if exists umsa_cards_delete on public.umsa_membership_cards;
create policy umsa_cards_delete on public.umsa_membership_cards
  for delete to authenticated using (
    public.umsa_is_manager() or public.umsa_card_section_scope(member_id, committee_id)
  );

drop policy if exists umsa_card_requests_select on public.umsa_card_requests;
create policy umsa_card_requests_select on public.umsa_card_requests
  for select to authenticated using (
    (public.umsa_current_member_id() is not null and member_id = public.umsa_current_member_id())
    or public.umsa_is_manager() or public.umsa_is_pr()
    or public.umsa_card_section_scope(member_id, committee_id)
  );

drop policy if exists umsa_card_requests_update on public.umsa_card_requests;
create policy umsa_card_requests_update on public.umsa_card_requests
  for update to authenticated using (
    public.umsa_is_manager() or public.umsa_card_section_scope(member_id, committee_id)
  ) with check (
    status in ('approved', 'rejected')
    and reviewed_by = auth.uid()
    and reviewed_at is not null
    and (public.umsa_is_manager() or public.umsa_card_section_scope(member_id, committee_id))
  );

drop policy if exists umsa_card_requests_delete on public.umsa_card_requests;
create policy umsa_card_requests_delete on public.umsa_card_requests
  for delete to authenticated using (
    public.umsa_is_manager() or public.umsa_card_section_scope(member_id, committee_id)
  );

-- Verification now reports the card's own section. Legacy general cards keep
-- the previous all-section label rather than losing their old meaning.
create or replace function public.umsa_verify_membership(p_code text)
returns table (
  code text, status text, expiry_date date, first_name text, last_name text,
  membership_number text, entry_year text, committee_name text, "position" text,
  member_active boolean
) language sql stable security definer set search_path = public, pg_temp as $$
  select mc.code, mc.status, mc.expiry_date, m.first_name, m.last_name,
         m.membership_number, m.entry_year,
         coalesce(
           case when card_committee.id is not null
                then card_committee.name || ' — ' || card_committee.name_fa
           end,
           member_committees.committee_name
         ) as committee_name,
         m.position, m.is_active
  from public.umsa_membership_cards mc
  join public.umsa_members m on m.id = mc.member_id
  left join public.umsa_committees card_committee on card_committee.id = mc.committee_id
  left join lateral (
    select string_agg(
      committee.name || ' — ' || committee.name_fa,
      '، ' order by committee.name
    ) as committee_name
    from unnest(public.umsa_with_legacy_committee(m.committee_ids, m.committee_id)) as ids(committee_id)
    join public.umsa_committees committee on committee.id = ids.committee_id
  ) member_committees on mc.committee_id is null
  where mc.code = p_code
  limit 1;
$$;

-- Update only the built-in certificate layouts. Custom backgrounds/templates
-- are deliberately untouched. The recipient is centered in the body column,
-- moved below the introduction, and kept clear of the following paragraph.
update public.umsa_certificate_templates as template
set layout = (
  select jsonb_set(
    template.layout,
    '{blocks}',
    (
      select jsonb_agg(
        case
          when item.block ->> 'text' in ('{{full_name}}', '{{full_name_en}}') then
            jsonb_set(item.block, '{text}', to_jsonb('{{full_name_en}}'::text), false)
            || jsonb_build_object(
                 'x', 3.3, 'y', 43.5, 'width', 84, 'font_size', 96,
                 'align', 'center', 'line_height', 1.25
               )
          else item.block
        end
        order by item.ordinality
      )
      from jsonb_array_elements(template.layout -> 'blocks') with ordinality
        as item(block, ordinality)
    ),
    false
  )
)
where template.is_default
  and template.background_url = ''
  and template.type in ('participant', 'executive', 'instructor')
  and jsonb_typeof(template.layout -> 'blocks') = 'array';

-- Keep section information when an administrator restores a support backup.
create or replace function public.umsa_restore_support_data(p_requests jsonb, p_messages jsonb)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if not public.umsa_has_role(array['super_admin']) then
    raise exception 'not allowed to restore support data';
  end if;
  if (p_requests is not null and jsonb_typeof(p_requests) <> 'array')
    or (p_messages is not null and jsonb_typeof(p_messages) <> 'array') then
    raise exception 'support backup must contain arrays';
  end if;

  insert into public.umsa_card_requests (
    id, member_id, committee_id, status, note, reviewed_by, reviewed_at, created_at
  )
  select
    (item.value ->> 'id')::uuid,
    (item.value ->> 'member_id')::uuid,
    nullif(item.value ->> 'committee_id', '')::uuid,
    item.value ->> 'status',
    coalesce(item.value ->> 'note', ''),
    (item.value ->> 'reviewed_by')::uuid,
    (item.value ->> 'reviewed_at')::timestamptz,
    (item.value ->> 'created_at')::timestamptz
  from jsonb_array_elements(coalesce(p_requests, '[]'::jsonb)) as item(value)
  on conflict do nothing;

  insert into public.umsa_messages (id, member_id, sender_profile_id, body, created_at)
  select
    (item.value ->> 'id')::uuid,
    (item.value ->> 'member_id')::uuid,
    (item.value ->> 'sender_profile_id')::uuid,
    item.value ->> 'body',
    (item.value ->> 'created_at')::timestamptz
  from jsonb_array_elements(coalesce(p_messages, '[]'::jsonb)) as item(value)
  on conflict do nothing;
end;
$$;

revoke all on function public.umsa_handle_new_user() from public, anon, authenticated, service_role;
revoke all on function public.umsa_update_own_member(uuid, jsonb) from public, anon;
grant execute on function public.umsa_update_own_member(uuid, jsonb) to authenticated;
revoke all on function public.umsa_guard_membership_card_section() from public, anon, authenticated, service_role;
revoke all on function public.umsa_guard_card_request_section() from public, anon, authenticated, service_role;
revoke all on function public.umsa_retire_section_data_on_committee_delete() from public, anon, authenticated, service_role;
-- The trigger is SECURITY DEFINER so a manager can retire section rows even
-- when the deleting committee is no longer in the caller's current scope.
revoke all on function public.umsa_card_section_scope(uuid, uuid) from public, anon;
grant execute on function public.umsa_card_section_scope(uuid, uuid) to authenticated;
revoke all on function public.umsa_review_card_request(uuid, text) from public, anon;
grant execute on function public.umsa_review_card_request(uuid, text) to authenticated;
revoke all on function public.umsa_restore_support_data(jsonb, jsonb) from public, anon;
grant execute on function public.umsa_restore_support_data(jsonb, jsonb) to authenticated;
revoke all on function public.umsa_verify_membership(text) from public;
grant execute on function public.umsa_verify_membership(text) to anon, authenticated;
