-- Multi-committee membership, role-independent linked-member self-service,
-- and reliable private avatar handling. This is the local counterpart of the
-- already-applied remote migration 20261225222822; do not replay it there.
-- Final scope reconciliation is in local migration 20261225273000 (the
-- Supabase connector recorded its remote version as 20261225223749).

alter table public.umsa_members
  add column if not exists committee_ids uuid[] not null default '{}'::uuid[];
alter table public.umsa_profiles
  add column if not exists committee_ids uuid[] not null default '{}'::uuid[];

-- Backfill old rows without overwriting an already configured set.
update public.umsa_members
set committee_ids = array[committee_id]
where committee_id is not null and committee_ids = '{}'::uuid[];
update public.umsa_profiles
set committee_ids = array[committee_id]
where committee_id is not null and committee_ids = '{}'::uuid[];

create index if not exists umsa_members_committee_ids_idx
  on public.umsa_members using gin (committee_ids);
create index if not exists umsa_profiles_committee_ids_idx
  on public.umsa_profiles using gin (committee_ids);

-- committee_id remains as the legacy/primary value. The array is the complete
-- set; this helper makes old rows and rows written by older clients equivalent.
create or replace function public.umsa_with_legacy_committee(p_ids uuid[], p_legacy uuid)
returns uuid[] language sql immutable set search_path = public, pg_temp as $$
  select coalesce(p_ids, '{}'::uuid[])
    || case
      when p_legacy is not null and not p_legacy = any(coalesce(p_ids, '{}'::uuid[]))
      then array[p_legacy]
      else '{}'::uuid[]
    end;
$$;

create or replace function public.umsa_current_committee_ids()
returns uuid[] language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(array_agg(distinct ids.committee_id), '{}'::uuid[])
  from public.umsa_profiles p
  cross join lateral unnest(public.umsa_with_legacy_committee(p.committee_ids, p.committee_id)) as ids(committee_id)
  where p.id = auth.uid() and p.is_active and ids.committee_id is not null;
$$;

create or replace function public.umsa_member_committee_ids(p_member_id uuid)
returns uuid[] language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(array_agg(distinct ids.committee_id), '{}'::uuid[])
  from public.umsa_members m
  cross join lateral unnest(public.umsa_with_legacy_committee(m.committee_ids, m.committee_id)) as ids(committee_id)
  where m.id = p_member_id and ids.committee_id is not null;
$$;

create or replace function public.umsa_member_in_current_committee(p_member_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from unnest(public.umsa_member_committee_ids(p_member_id)) as member_committee(id)
    where member_committee.id = any(public.umsa_current_committee_ids())
  );
$$;

create or replace function public.umsa_committee_ids_equal(p_left uuid[], p_right uuid[])
returns boolean language sql stable set search_path = public, pg_temp as $$
  select not exists (
    (select unnest(coalesce(p_left, '{}'::uuid[]))
     except
     select unnest(coalesce(p_right, '{}'::uuid[])))
    union
    (select unnest(coalesce(p_right, '{}'::uuid[]))
     except
     select unnest(coalesce(p_left, '{}'::uuid[])))
  );
$$;

-- Committee heads may create members in their own committees, but only
-- managers may change an existing member's committee assignments. Comparing
-- sets avoids rejecting a legacy primary-key rewrite that is otherwise equal.
create or replace function public.umsa_guard_member_committees()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if public.umsa_is_manager() or not public.umsa_is_committee_head() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if (new.committee_id is not null and not new.committee_id = any(public.umsa_current_committee_ids()))
      or not coalesce(new.committee_ids, '{}'::uuid[]) <@ public.umsa_current_committee_ids() then
      raise exception 'committee assignment is outside your scope';
    end if;
  elsif not public.umsa_committee_ids_equal(
    public.umsa_with_legacy_committee(new.committee_ids, new.committee_id),
    public.umsa_with_legacy_committee(old.committee_ids, old.committee_id)
  ) then
    raise exception 'committee assignment is admin managed';
  end if;
  return new;
end;
$$;

drop trigger if exists umsa_guard_member_committees on public.umsa_members;
create trigger umsa_guard_member_committees
  before insert or update on public.umsa_members
  for each row execute function public.umsa_guard_member_committees();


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


-- Public card verification keeps all committee names while retaining the
-- existing response shape for older clients.
create or replace function public.umsa_verify_membership(p_code text)
returns table (
  code text, status text, expiry_date date, first_name text, last_name text,
  membership_number text, entry_year text, committee_name text, "position" text,
  member_active boolean
) language sql stable security definer set search_path = public, pg_temp as $$
  select mc.code, mc.status, mc.expiry_date, m.first_name, m.last_name,
         m.membership_number, m.entry_year, cm.committee_name, m.position, m.is_active
  from public.umsa_membership_cards mc
  join public.umsa_members m on m.id = mc.member_id
  left join lateral (
    select string_agg(
      committee.name || ' — ' || committee.name_fa,
      '، ' order by committee.name
    ) as committee_name
    from unnest(public.umsa_with_legacy_committee(m.committee_ids, m.committee_id)) as ids(committee_id)
    join public.umsa_committees committee on committee.id = ids.committee_id
  ) cm on true
  where mc.code = p_code
  limit 1;
$$;

-- Recreate only policies affected by the new scope rules.

drop policy if exists umsa_members_select on public.umsa_members;
create policy umsa_members_select on public.umsa_members for select to authenticated using (
  public.umsa_is_manager() or public.umsa_is_pr()
  or (public.umsa_is_committee_head() and public.umsa_member_in_current_committee(id))
  or (public.umsa_current_member_id() is not null and id = public.umsa_current_member_id())
);

drop policy if exists umsa_members_insert on public.umsa_members;
create policy umsa_members_insert on public.umsa_members for insert to authenticated with check (
  public.umsa_is_manager()
  or (
    public.umsa_is_committee_head()
    and (committee_id is null or committee_id = any(public.umsa_current_committee_ids()))
    and coalesce(committee_ids, '{}'::uuid[]) <@ public.umsa_current_committee_ids()
    and (committee_id is not null or coalesce(array_length(committee_ids, 1), 0) > 0)
  )
);

drop policy if exists umsa_members_update on public.umsa_members;
create policy umsa_members_update on public.umsa_members for update to authenticated using (
  public.umsa_is_manager()
  or (public.umsa_is_committee_head() and public.umsa_member_in_current_committee(id))
) with check (
  -- The BEFORE UPDATE trigger rejects any committee-set change for a
  -- committee head; the row must still share at least one of their committees.
  public.umsa_is_manager()
  or (public.umsa_is_committee_head() and public.umsa_member_in_current_committee(id))
);

drop policy if exists umsa_members_delete on public.umsa_members;
create policy umsa_members_delete on public.umsa_members for delete to authenticated using (
  public.umsa_is_manager()
  or (public.umsa_is_committee_head() and public.umsa_member_in_current_committee(id))
);

drop policy if exists umsa_activities_insert on public.umsa_activities;
create policy umsa_activities_insert on public.umsa_activities for insert to authenticated with check (
  public.umsa_is_manager()
  or (public.umsa_is_committee_head() and committee_id = any(public.umsa_current_committee_ids()))
);

drop policy if exists umsa_activities_update on public.umsa_activities;
create policy umsa_activities_update on public.umsa_activities for update to authenticated using (
  public.umsa_is_manager()
  or (public.umsa_is_committee_head() and committee_id = any(public.umsa_current_committee_ids()))
) with check (
  public.umsa_is_manager()
  or (public.umsa_is_committee_head() and committee_id = any(public.umsa_current_committee_ids()))
);

drop policy if exists umsa_activities_delete on public.umsa_activities;
create policy umsa_activities_delete on public.umsa_activities for delete to authenticated using (
  public.umsa_is_manager()
  or (public.umsa_is_committee_head() and committee_id = any(public.umsa_current_committee_ids()))
);

drop policy if exists umsa_activity_people_select on public.umsa_activity_people;
create policy umsa_activity_people_select on public.umsa_activity_people for select to authenticated using (
  public.umsa_is_manager() or public.umsa_is_pr()
  or (public.umsa_is_committee_head() and public.umsa_activity_committee(activity_id) = any(public.umsa_current_committee_ids()))
  or (public.umsa_current_member_id() is not null and member_id = public.umsa_current_member_id())
);

drop policy if exists umsa_activity_people_insert on public.umsa_activity_people;
create policy umsa_activity_people_insert on public.umsa_activity_people for insert to authenticated with check (
  public.umsa_is_manager()
  or (public.umsa_is_committee_head() and public.umsa_activity_committee(activity_id) = any(public.umsa_current_committee_ids()))
);

drop policy if exists umsa_activity_people_update on public.umsa_activity_people;
create policy umsa_activity_people_update on public.umsa_activity_people for update to authenticated using (
  public.umsa_is_manager()
  or (public.umsa_is_committee_head() and public.umsa_activity_committee(activity_id) = any(public.umsa_current_committee_ids()))
) with check (
  public.umsa_is_manager()
  or (public.umsa_is_committee_head() and public.umsa_activity_committee(activity_id) = any(public.umsa_current_committee_ids()))
);

drop policy if exists umsa_activity_people_delete on public.umsa_activity_people;
create policy umsa_activity_people_delete on public.umsa_activity_people for delete to authenticated using (
  public.umsa_is_manager()
  or (public.umsa_is_committee_head() and public.umsa_activity_committee(activity_id) = any(public.umsa_current_committee_ids()))
);

drop policy if exists umsa_certificates_select on public.umsa_certificates;
create policy umsa_certificates_select on public.umsa_certificates for select to authenticated using (
  public.umsa_is_manager() or public.umsa_is_pr()
  or (public.umsa_is_committee_head() and public.umsa_activity_committee(activity_id) = any(public.umsa_current_committee_ids()))
  or (public.umsa_current_member_id() is not null and member_id = public.umsa_current_member_id())
);

drop policy if exists umsa_certificates_insert on public.umsa_certificates;
create policy umsa_certificates_insert on public.umsa_certificates for insert to authenticated with check (
  public.umsa_is_manager() or public.umsa_is_pr()
  or (public.umsa_is_committee_head() and public.umsa_activity_committee(activity_id) = any(public.umsa_current_committee_ids()))
);

drop policy if exists umsa_certificates_update on public.umsa_certificates;
create policy umsa_certificates_update on public.umsa_certificates for update to authenticated using (
  public.umsa_is_manager() or public.umsa_is_pr()
  or (public.umsa_is_committee_head() and public.umsa_activity_committee(activity_id) = any(public.umsa_current_committee_ids()))
) with check (
  public.umsa_is_manager() or public.umsa_is_pr()
  or (public.umsa_is_committee_head() and public.umsa_activity_committee(activity_id) = any(public.umsa_current_committee_ids()))
);

drop policy if exists umsa_certificates_delete on public.umsa_certificates;
create policy umsa_certificates_delete on public.umsa_certificates for delete to authenticated using (
  public.umsa_is_manager()
  or (public.umsa_is_committee_head() and public.umsa_activity_committee(activity_id) = any(public.umsa_current_committee_ids()))
);

drop policy if exists umsa_records_select on public.umsa_member_records;
create policy umsa_records_select on public.umsa_member_records for select to authenticated using (
  public.umsa_is_manager()
  or (public.umsa_is_committee_head() and public.umsa_member_in_current_committee(member_id))
  or (public.umsa_current_member_id() is not null and member_id = public.umsa_current_member_id())
);

drop policy if exists umsa_records_insert on public.umsa_member_records;
create policy umsa_records_insert on public.umsa_member_records for insert to authenticated with check (
  public.umsa_is_manager()
  or (public.umsa_is_committee_head() and public.umsa_member_in_current_committee(member_id))
);

drop policy if exists umsa_records_update on public.umsa_member_records;
create policy umsa_records_update on public.umsa_member_records for update to authenticated using (
  public.umsa_is_manager()
  or (public.umsa_is_committee_head() and public.umsa_member_in_current_committee(member_id))
) with check (
  public.umsa_is_manager()
  or (public.umsa_is_committee_head() and public.umsa_member_in_current_committee(member_id))
);

drop policy if exists umsa_records_delete on public.umsa_member_records;
create policy umsa_records_delete on public.umsa_member_records for delete to authenticated using (
  public.umsa_is_manager()
  or (public.umsa_is_committee_head() and public.umsa_member_in_current_committee(member_id))
);

drop policy if exists umsa_cards_select on public.umsa_membership_cards;
create policy umsa_cards_select on public.umsa_membership_cards for select to authenticated using (
  public.umsa_is_manager() or public.umsa_is_pr()
  or (public.umsa_is_committee_head() and public.umsa_member_in_current_committee(member_id))
  or (public.umsa_current_member_id() is not null and member_id = public.umsa_current_member_id())
);

drop policy if exists umsa_cards_insert on public.umsa_membership_cards;
create policy umsa_cards_insert on public.umsa_membership_cards for insert to authenticated with check (
  public.umsa_is_manager()
  or (public.umsa_is_committee_head() and public.umsa_member_in_current_committee(member_id))
);

drop policy if exists umsa_cards_update on public.umsa_membership_cards;
create policy umsa_cards_update on public.umsa_membership_cards for update to authenticated using (
  public.umsa_is_manager()
  or (public.umsa_is_committee_head() and public.umsa_member_in_current_committee(member_id))
) with check (
  public.umsa_is_manager()
  or (public.umsa_is_committee_head() and public.umsa_member_in_current_committee(member_id))
);

drop policy if exists umsa_cards_delete on public.umsa_membership_cards;
create policy umsa_cards_delete on public.umsa_membership_cards for delete to authenticated using (
  public.umsa_is_manager()
  or (public.umsa_is_committee_head() and public.umsa_member_in_current_committee(member_id))
);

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
        and exists (select 1 from unnest(public.umsa_current_committee_ids()) as current_committee(id) where current_committee.id::text = (string_to_array(name, '/'))[2])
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
                and a.committee_id = any(public.umsa_current_committee_ids())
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
            and exists (select 1 from unnest(public.umsa_current_committee_ids()) as current_committee(id) where current_committee.id::text = (string_to_array(name, '/'))[2])
          )
          or (
            public.umsa_current_member_id() is not null
            and (string_to_array(name, '/'))[1] = 'avatars'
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
                and a.committee_id = any(public.umsa_current_committee_ids())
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
            and exists (select 1 from unnest(public.umsa_current_committee_ids()) as current_committee(id) where current_committee.id::text = (string_to_array(name, '/'))[2])
          )
          or (
            public.umsa_current_member_id() is not null
            and (string_to_array(name, '/'))[1] = 'avatars'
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
                and a.committee_id = any(public.umsa_current_committee_ids())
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
            and exists (select 1 from unnest(public.umsa_current_committee_ids()) as current_committee(id) where current_committee.id::text = (string_to_array(name, '/'))[2])
          )
          or (
            public.umsa_current_member_id() is not null
            and (string_to_array(name, '/'))[1] = 'avatars'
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
                and a.committee_id = any(public.umsa_current_committee_ids())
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
            and exists (select 1 from unnest(public.umsa_current_committee_ids()) as current_committee(id) where current_committee.id::text = (string_to_array(name, '/'))[2])
          )
          or (
            public.umsa_current_member_id() is not null
            and (string_to_array(name, '/'))[1] = 'avatars'
            and (string_to_array(name, '/'))[3] = public.umsa_current_member_id()::text
          )
        )
      )
    )
  );

drop policy if exists umsa_card_requests_select on public.umsa_card_requests;
create policy umsa_card_requests_select on public.umsa_card_requests
  for select to authenticated using (
    (public.umsa_current_member_id() is not null and member_id = public.umsa_current_member_id())
    or public.umsa_is_manager()
    or public.umsa_is_pr()
    or (
      public.umsa_is_committee_head()
      and public.umsa_member_in_current_committee(member_id)
    )
  );

drop policy if exists umsa_card_requests_insert on public.umsa_card_requests;
create policy umsa_card_requests_insert on public.umsa_card_requests
  for insert to authenticated with check (
    status = 'pending'
    and reviewed_by is null
    and reviewed_at is null
    and public.umsa_current_member_id() is not null
    and member_id = public.umsa_current_member_id()
  );

drop policy if exists umsa_card_requests_update on public.umsa_card_requests;
create policy umsa_card_requests_update on public.umsa_card_requests
  for update to authenticated using (
    public.umsa_is_manager()
    or (
      public.umsa_is_committee_head()
      and public.umsa_member_in_current_committee(member_id)
    )
  ) with check (
    status in ('approved', 'rejected')
    and reviewed_by = auth.uid()
    and reviewed_at is not null
    and (
      public.umsa_is_manager()
      or (
        public.umsa_is_committee_head()
        and public.umsa_member_in_current_committee(member_id)
      )
    )
  );

drop policy if exists umsa_card_requests_delete on public.umsa_card_requests;
create policy umsa_card_requests_delete on public.umsa_card_requests
  for delete to authenticated using (
    public.umsa_is_manager()
    or (
      public.umsa_is_committee_head()
      and public.umsa_member_in_current_committee(member_id)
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
      and public.umsa_member_in_current_committee(member_id)
    )
  );

drop policy if exists umsa_messages_insert on public.umsa_messages;
create policy umsa_messages_insert on public.umsa_messages
  for insert to authenticated with check (
    sender_profile_id = auth.uid()
    and (
      (
        public.umsa_current_member_id() is not null
        and member_id = public.umsa_current_member_id()
      )
      or public.umsa_is_manager()
      or public.umsa_is_pr()
      or (
        public.umsa_is_committee_head()
        and public.umsa_member_in_current_committee(member_id)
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
      and public.umsa_member_in_current_committee(member_id)
    )
  );


-- Internal helpers are not a general-purpose data API. The current-user
-- helper and the boolean scope check remain available to authenticated RLS.
revoke all on function public.umsa_with_legacy_committee(uuid[], uuid) from public, anon, authenticated;
revoke all on function public.umsa_member_committee_ids(uuid) from public, anon, authenticated;
revoke all on function public.umsa_committee_ids_equal(uuid[], uuid[]) from public, anon, authenticated;
revoke all on function public.umsa_guard_member_committees() from public, anon, authenticated;
grant execute on function public.umsa_current_committee_ids() to authenticated;
grant execute on function public.umsa_member_in_current_committee(uuid) to authenticated;
revoke all on function public.umsa_update_own_member(uuid, jsonb) from public, anon;
grant execute on function public.umsa_update_own_member(uuid, jsonb) to authenticated;
