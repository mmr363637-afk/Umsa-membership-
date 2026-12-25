-- Member self-service, private activity photos, card requests and support chat.
-- This migration is UMSA-only and is safe to run after the earlier UMSA migrations.

alter table public.umsa_activities
  add column if not exists photo_urls text[] not null default '{}'::text[];

create table if not exists public.umsa_card_requests (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.umsa_members(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  note text not null default '' check (char_length(note) <= 1000),
  reviewed_by uuid references public.umsa_profiles(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists umsa_card_requests_one_pending_idx
  on public.umsa_card_requests (member_id) where status = 'pending';
create index if not exists umsa_card_requests_member_idx
  on public.umsa_card_requests (member_id, created_at desc);

create table if not exists public.umsa_messages (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.umsa_members(id) on delete cascade,
  sender_profile_id uuid references public.umsa_profiles(id) on delete set null,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists umsa_messages_member_idx
  on public.umsa_messages (member_id, created_at);

-- Rename the stored publication code, not just its label. PUB remains a
-- client-side legacy alias for old bookmarks and imported committee labels.
update public.umsa_committees
set name = 'AVECINA',
    name_fa = 'نشریه AVECINA',
    description = 'نشریه علمی انجمن (AVECINA)'
where name = 'PUB';

-- A narrowly scoped, security-definer RPC is required because members do not
-- have direct UPDATE access to umsa_members. Every column is allowlisted and
-- the caller must own the linked member record.
create or replace function public.umsa_update_own_member(p_member_id uuid, p_patch jsonb)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_profile public.umsa_profiles%rowtype;
  v_member public.umsa_members%rowtype;
  v_allowed text[] := array[
    'first_name', 'last_name', 'student_number', 'entry_year',
    'phone', 'email', 'avatar_url', 'bio'
  ];
begin
  if auth.uid() is null then
    raise exception 'authentication required';
  end if;
  select * into v_profile from public.umsa_profiles
    where id = auth.uid() and is_active;
  if not found or v_profile.role <> 'member' or v_profile.member_id is distinct from p_member_id then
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
    student_number = coalesce(p_patch ->> 'student_number', student_number),
    entry_year = coalesce(p_patch ->> 'entry_year', entry_year),
    phone = coalesce(p_patch ->> 'phone', phone),
    email = coalesce(p_patch ->> 'email', email),
    avatar_url = coalesce(p_patch ->> 'avatar_url', avatar_url),
    bio = coalesce(p_patch ->> 'bio', bio),
    updated_at = now()
  where id = p_member_id;

  -- Keep the login display name in sync without granting profile update access.
  update public.umsa_profiles set
    full_name = trim(
      coalesce(p_patch ->> 'first_name', v_member.first_name) || ' ' ||
      coalesce(p_patch ->> 'last_name', v_member.last_name)
    )
  where id = auth.uid() and member_id = p_member_id;
end;
$$;

-- Approval/rejection is a separate privileged operation. In particular, a
-- member cannot insert an already-approved request or update another member's.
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
    or (
      v_profile.role = 'committee_head'
      and v_profile.committee_id is not null
      and v_member.committee_id = v_profile.committee_id
    )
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

-- Backup restore is deliberately separate from member-facing table grants.
-- Only the bootstrap super admin can restore historical support rows, and
-- existing rows are never overwritten by this import operation.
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
    id, member_id, status, note, reviewed_by, reviewed_at, created_at
  )
  select
    (item.value ->> 'id')::uuid,
    (item.value ->> 'member_id')::uuid,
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

revoke all on function public.umsa_update_own_member(uuid, jsonb) from public, anon;
revoke all on function public.umsa_review_card_request(uuid, text) from public, anon;
revoke all on function public.umsa_restore_support_data(jsonb, jsonb) from public, anon;
grant execute on function public.umsa_update_own_member(uuid, jsonb) to authenticated;
grant execute on function public.umsa_review_card_request(uuid, text) to authenticated;
grant execute on function public.umsa_restore_support_data(jsonb, jsonb) to authenticated;

-- Row-level security for support data. Messages are append-only for members;
-- administrative roles can read their permitted conversations but cannot edit
-- message bodies through the table.
alter table public.umsa_card_requests enable row level security;
alter table public.umsa_messages enable row level security;

drop policy if exists umsa_card_requests_select on public.umsa_card_requests;
create policy umsa_card_requests_select on public.umsa_card_requests
  for select to authenticated using (
    (public.umsa_current_member_id() is not null and member_id = public.umsa_current_member_id())
    or public.umsa_is_manager()
    or public.umsa_is_pr()
    or (
      public.umsa_is_committee_head()
      and public.umsa_member_committee(member_id) = public.umsa_current_committee_id()
    )
  );

drop policy if exists umsa_card_requests_insert on public.umsa_card_requests;
create policy umsa_card_requests_insert on public.umsa_card_requests
  for insert to authenticated with check (
    status = 'pending'
    and reviewed_by is null
    and reviewed_at is null
    and public.umsa_has_role(array['member'])
    and public.umsa_current_member_id() is not null
    and member_id = public.umsa_current_member_id()
  );

drop policy if exists umsa_card_requests_update on public.umsa_card_requests;
create policy umsa_card_requests_update on public.umsa_card_requests
  for update to authenticated using (
    public.umsa_is_manager()
    or (
      public.umsa_is_committee_head()
      and public.umsa_member_committee(member_id) = public.umsa_current_committee_id()
    )
  ) with check (
    status in ('approved', 'rejected')
    and reviewed_by = auth.uid()
    and reviewed_at is not null
    and (
      public.umsa_is_manager()
      or (
        public.umsa_is_committee_head()
        and public.umsa_member_committee(member_id) = public.umsa_current_committee_id()
      )
    )
  );

drop policy if exists umsa_card_requests_delete on public.umsa_card_requests;
create policy umsa_card_requests_delete on public.umsa_card_requests
  for delete to authenticated using (
    public.umsa_is_manager()
    or (
      public.umsa_is_committee_head()
      and public.umsa_member_committee(member_id) = public.umsa_current_committee_id()
    )
  );

drop policy if exists umsa_messages_select on public.umsa_messages;
create policy umsa_messages_select on public.umsa_messages
  for select to authenticated using (
    (public.umsa_current_member_id() is not null and member_id = public.umsa_current_member_id())
    or public.umsa_is_manager()
    or public.umsa_is_pr()
    or (
      public.umsa_is_committee_head()
      and public.umsa_member_committee(member_id) = public.umsa_current_committee_id()
    )
  );

drop policy if exists umsa_messages_insert on public.umsa_messages;
create policy umsa_messages_insert on public.umsa_messages
  for insert to authenticated with check (
    sender_profile_id = auth.uid()
    and (
      (
        public.umsa_has_role(array['member'])
        and public.umsa_current_member_id() is not null
        and member_id = public.umsa_current_member_id()
      )
      or public.umsa_is_manager()
      or public.umsa_is_pr()
      or (
        public.umsa_is_committee_head()
        and public.umsa_member_committee(member_id) = public.umsa_current_committee_id()
      )
    )
  );

drop policy if exists umsa_messages_delete on public.umsa_messages;
create policy umsa_messages_delete on public.umsa_messages
  for delete to authenticated using (
    public.umsa_is_manager()
    or public.umsa_is_pr()
    or (
      public.umsa_is_committee_head()
      and public.umsa_member_committee(member_id) = public.umsa_current_committee_id()
    )
  );

-- Column privileges prevent direct edits to member_id, note, body, timestamps,
-- or sender identity even if a client constructs a crafted request.
revoke all on public.umsa_card_requests, public.umsa_messages from anon, authenticated;
grant select, insert, delete on public.umsa_card_requests, public.umsa_messages to authenticated;
grant update (status, reviewed_by, reviewed_at) on public.umsa_card_requests to authenticated;

-- Private storage: activity images are readable by every authenticated user,
-- while writes remain limited to activity managers and PR for held activities.
-- Avatar writes also include the member's own avatar path (the earlier policy
-- only allowed managers and committee heads).
drop policy if exists umsa_membership_storage_select on storage.objects;
create policy umsa_membership_storage_select on storage.objects
  for select to authenticated using (
    bucket_id = 'umsa-membership'
    and (
      public.umsa_is_manager()
      or public.umsa_is_pr()
      or (
        public.umsa_is_committee_head()
        and (string_to_array(name, '/'))[1] = 'avatars'
        and (string_to_array(name, '/'))[2] = public.umsa_current_committee_id()::text
      )
      or (
        public.umsa_current_member_id() is not null
        and (string_to_array(name, '/'))[1] = 'avatars'
        and (string_to_array(name, '/'))[3] = public.umsa_current_member_id()::text
      )
      or (string_to_array(name, '/'))[1] = 'activities'
    )
  );

drop policy if exists umsa_membership_storage_insert on storage.objects;
create policy umsa_membership_storage_insert on storage.objects
  for insert to authenticated with check (
    bucket_id = 'umsa-membership'
    and (
      (
        (string_to_array(name, '/'))[1] = 'activities'
        and exists (
          select 1 from public.umsa_activities a
          where a.id::text = (string_to_array(name, '/'))[2]
            and a.status = 'held'
            and (
              public.umsa_is_manager()
              or public.umsa_is_pr()
              or (
                public.umsa_is_committee_head()
                and a.committee_id = public.umsa_current_committee_id()
              )
            )
        )
      )
      or (
        (string_to_array(name, '/'))[1] <> 'activities'
        and (
          public.umsa_is_manager()
          or (
            public.umsa_is_pr()
            and (string_to_array(name, '/'))[1] = 'backgrounds'
          )
          or (
            public.umsa_is_committee_head()
            and (string_to_array(name, '/'))[1] = 'avatars'
            and (string_to_array(name, '/'))[2] = public.umsa_current_committee_id()::text
          )
          or (
            public.umsa_current_member_id() is not null
            and (string_to_array(name, '/'))[1] = 'avatars'
            and (string_to_array(name, '/'))[2] = coalesce(public.umsa_member_committee(public.umsa_current_member_id())::text, 'none')
            and (string_to_array(name, '/'))[3] = public.umsa_current_member_id()::text
          )
        )
      )
    )
  );

drop policy if exists umsa_membership_storage_update on storage.objects;
create policy umsa_membership_storage_update on storage.objects
  for update to authenticated using (
    bucket_id = 'umsa-membership'
    and (
      (
        (string_to_array(name, '/'))[1] = 'activities'
        and exists (
          select 1 from public.umsa_activities a
          where a.id::text = (string_to_array(name, '/'))[2]
            and a.status = 'held'
            and (
              public.umsa_is_manager()
              or public.umsa_is_pr()
              or (
                public.umsa_is_committee_head()
                and a.committee_id = public.umsa_current_committee_id()
              )
            )
        )
      )
      or (
        (string_to_array(name, '/'))[1] <> 'activities'
        and (
          public.umsa_is_manager()
          or (
            public.umsa_is_pr()
            and (string_to_array(name, '/'))[1] = 'backgrounds'
          )
          or (
            public.umsa_is_committee_head()
            and (string_to_array(name, '/'))[1] = 'avatars'
            and (string_to_array(name, '/'))[2] = public.umsa_current_committee_id()::text
          )
          or (
            public.umsa_current_member_id() is not null
            and (string_to_array(name, '/'))[1] = 'avatars'
            and (string_to_array(name, '/'))[2] = coalesce(public.umsa_member_committee(public.umsa_current_member_id())::text, 'none')
            and (string_to_array(name, '/'))[3] = public.umsa_current_member_id()::text
          )
        )
      )
    )
  ) with check (
    bucket_id = 'umsa-membership'
    and (
      (
        (string_to_array(name, '/'))[1] = 'activities'
        and exists (
          select 1 from public.umsa_activities a
          where a.id::text = (string_to_array(name, '/'))[2]
            and a.status = 'held'
            and (
              public.umsa_is_manager()
              or public.umsa_is_pr()
              or (
                public.umsa_is_committee_head()
                and a.committee_id = public.umsa_current_committee_id()
              )
            )
        )
      )
      or (
        (string_to_array(name, '/'))[1] <> 'activities'
        and (
          public.umsa_is_manager()
          or (
            public.umsa_is_pr()
            and (string_to_array(name, '/'))[1] = 'backgrounds'
          )
          or (
            public.umsa_is_committee_head()
            and (string_to_array(name, '/'))[1] = 'avatars'
            and (string_to_array(name, '/'))[2] = public.umsa_current_committee_id()::text
          )
          or (
            public.umsa_current_member_id() is not null
            and (string_to_array(name, '/'))[1] = 'avatars'
            and (string_to_array(name, '/'))[2] = coalesce(public.umsa_member_committee(public.umsa_current_member_id())::text, 'none')
            and (string_to_array(name, '/'))[3] = public.umsa_current_member_id()::text
          )
        )
      )
    )
  );

drop policy if exists umsa_membership_storage_delete on storage.objects;
create policy umsa_membership_storage_delete on storage.objects
  for delete to authenticated using (
    bucket_id = 'umsa-membership'
    and (
      (
        (string_to_array(name, '/'))[1] = 'activities'
        and exists (
          select 1 from public.umsa_activities a
          where a.id::text = (string_to_array(name, '/'))[2]
            and a.status = 'held'
            and (
              public.umsa_is_manager()
              or public.umsa_is_pr()
              or (
                public.umsa_is_committee_head()
                and a.committee_id = public.umsa_current_committee_id()
              )
            )
        )
      )
      or (
        (string_to_array(name, '/'))[1] <> 'activities'
        and (
          public.umsa_is_manager()
          or (
            public.umsa_is_pr()
            and (string_to_array(name, '/'))[1] = 'backgrounds'
          )
          or (
            public.umsa_is_committee_head()
            and (string_to_array(name, '/'))[1] = 'avatars'
            and (string_to_array(name, '/'))[2] = public.umsa_current_committee_id()::text
          )
          or (
            public.umsa_current_member_id() is not null
            and (string_to_array(name, '/'))[1] = 'avatars'
            and (string_to_array(name, '/'))[2] = coalesce(public.umsa_member_committee(public.umsa_current_member_id())::text, 'none')
            and (string_to_array(name, '/'))[3] = public.umsa_current_member_id()::text
          )
        )
      )
    )
  );
