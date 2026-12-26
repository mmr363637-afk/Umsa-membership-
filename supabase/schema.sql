-- UMSA membership system — idempotent schema for a new Supabase project.
-- All application tables use the umsa_ prefix so other applications in the
-- same project are not changed. Run this in the Supabase SQL editor or as a
-- migration. No service-role key is stored in this file.

create extension if not exists pgcrypto;

create table if not exists public.umsa_committees (
  id uuid primary key,
  name text not null,
  name_fa text not null,
  description text not null default '',
  color text not null default '#0e8fa8',
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists umsa_committees_name_key on public.umsa_committees (name);

create table if not exists public.umsa_members (
  id uuid primary key,
  first_name text not null,
  last_name text not null,
  student_number text not null default '',
  membership_number text not null default '',
  entry_year text not null default '',
  phone text not null default '',
  email text not null default '',
  avatar_url text not null default '',
  committee_id uuid references public.umsa_committees(id) on delete set null,
  committee_ids uuid[] not null default '{}'::uuid[],
  position text not null default '',
  is_active boolean not null default true,
  bio text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists umsa_members_membership_number_key on public.umsa_members (membership_number) where membership_number <> '';
create unique index if not exists umsa_members_student_number_key on public.umsa_members (student_number) where student_number <> '';
-- Student numbers are compared after normalizing Persian/Arabic digits and
-- removing spaces/hyphens. This prevents logical duplicates across input
-- formats while leaving all unrelated tables untouched.
create unique index if not exists umsa_members_student_number_normalized_key on public.umsa_members (
  regexp_replace(
    translate(student_number, '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', '01234567890123456789'),
    '[[:space:]-]', '', 'g'
  )
) where student_number <> '';
create index if not exists umsa_members_committee_idx on public.umsa_members (committee_id);

create table if not exists public.umsa_activities (
  id uuid primary key,
  title text not null,
  description text not null default '',
  date date not null,
  end_date text not null default '',
  location text not null default '',
  committee_id uuid references public.umsa_committees(id) on delete set null,
  responsible_member_id uuid references public.umsa_members(id) on delete set null,
  status text not null default 'planned' check (status in ('planned', 'held', 'cancelled')),
  duration_hours text not null default '',
  created_by uuid,
  created_at timestamptz not null default now()
);
create index if not exists umsa_activities_committee_idx on public.umsa_activities (committee_id);
create index if not exists umsa_activities_date_idx on public.umsa_activities (date desc);

create table if not exists public.umsa_activity_people (
  id uuid primary key,
  activity_id uuid not null references public.umsa_activities(id) on delete cascade,
  member_id uuid references public.umsa_members(id) on delete set null,
  person_name text not null,
  person_type text not null check (person_type in ('participant', 'executive', 'instructor')),
  role_note text not null default '',
  attended boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists umsa_activity_people_activity_idx on public.umsa_activity_people (activity_id);
create index if not exists umsa_activity_people_member_idx on public.umsa_activity_people (member_id);

create table if not exists public.umsa_certificate_templates (
  id uuid primary key,
  name text not null,
  type text not null default 'custom' check (type in ('participant', 'executive', 'instructor', 'custom')),
  background_url text not null default '',
  layout jsonb not null default '{}'::jsonb,
  is_default boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.umsa_certificates (
  id uuid primary key,
  code text not null unique,
  letter_number text not null default '',
  activity_id uuid references public.umsa_activities(id) on delete cascade,
  member_id uuid references public.umsa_members(id) on delete set null,
  person_name text not null,
  template_id uuid references public.umsa_certificate_templates(id) on delete set null,
  recipient_type text not null check (recipient_type in ('participant', 'executive', 'instructor')),
  role text not null default '',
  issue_date date not null,
  status text not null default 'issued' check (status in ('issued', 'void')),
  created_by uuid,
  created_at timestamptz not null default now()
);
create index if not exists umsa_certificates_activity_idx on public.umsa_certificates (activity_id);
create index if not exists umsa_certificates_member_idx on public.umsa_certificates (member_id);

-- Private certificate branding. The signature bytea is deliberately not
-- exposed through a table grant; the RPC below checks the caller's UMSA role.
create table if not exists public.umsa_certificate_branding (
  id boolean primary key default true check (id),
  secretary_signature bytea,
  updated_at timestamptz not null default now()
);

create table if not exists public.umsa_member_records (
  id uuid primary key,
  member_id uuid not null references public.umsa_members(id) on delete cascade,
  activity_id uuid references public.umsa_activities(id) on delete cascade,
  type text not null check (type in ('participant', 'executive', 'instructor', 'note')),
  note text not null default '',
  date date not null,
  created_at timestamptz not null default now()
);
create index if not exists umsa_member_records_member_idx on public.umsa_member_records (member_id);

create table if not exists public.umsa_membership_cards (
  id uuid primary key,
  member_id uuid not null references public.umsa_members(id) on delete cascade,
  code text not null unique,
  expiry_date date not null,
  issued_at timestamptz not null default now(),
  status text not null default 'active' check (status in ('active', 'expired', 'revoked'))
);
create index if not exists umsa_membership_cards_member_idx on public.umsa_membership_cards (member_id);

create table if not exists public.umsa_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  full_name text not null default '',
  role text not null default 'member' check (role in ('super_admin', 'secretary', 'committee_head', 'pr', 'member')),
  committee_id uuid references public.umsa_committees(id) on delete set null,
  committee_ids uuid[] not null default '{}'::uuid[],
  member_id uuid references public.umsa_members(id) on delete set null,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists umsa_profiles_member_idx on public.umsa_profiles (member_id);

-- ─── Role helpers (security definer avoids recursive RLS lookups) ───────────
create or replace function public.umsa_current_member_id()
returns uuid language sql stable security definer set search_path = public, pg_temp as $$
  select member_id from public.umsa_profiles where id = auth.uid() and is_active limit 1;
$$;

create or replace function public.umsa_current_committee_id()
returns uuid language sql stable security definer set search_path = public, pg_temp as $$
  select committee_id from public.umsa_profiles where id = auth.uid() and is_active limit 1;
$$;

create or replace function public.umsa_has_role(roles text[])
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.umsa_profiles
    where id = auth.uid() and is_active and role = any(roles)
  );
$$;

create or replace function public.umsa_is_manager()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select public.umsa_has_role(array['super_admin', 'secretary']);
$$;

create or replace function public.umsa_is_pr()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select public.umsa_has_role(array['pr']);
$$;

create or replace function public.umsa_is_committee_head()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select public.umsa_has_role(array['committee_head']);
$$;

create or replace function public.umsa_activity_committee(p_activity_id uuid)
returns uuid language sql stable security definer set search_path = public, pg_temp as $$
  select committee_id from public.umsa_activities where id = p_activity_id;
$$;

create or replace function public.umsa_member_committee(p_member_id uuid)
returns uuid language sql stable security definer set search_path = public, pg_temp as $$
  select committee_id from public.umsa_members where id = p_member_id;
$$;

-- Automatically create a safe default profile for a new auth user. Public
-- signup is always member-only; bootstrap super admin is explicit SQL.
-- Multi-committee membership, role-independent linked-member self-service,
-- and reliable private avatar handling. This migration is idempotent and does
-- not reapply any earlier UMSA migration.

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

create or replace function public.umsa_member_in_current_committee_text(p_member_id text)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1
    from public.umsa_members m
    cross join lateral unnest(public.umsa_with_legacy_committee(m.committee_ids, m.committee_id)) as member_committee(id)
    where m.id::text = p_member_id
      and member_committee.id = any(public.umsa_current_committee_ids())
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



create or replace function public.umsa_handle_new_user()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_member_id uuid;
  v_student_number text;
  v_full_name text;
  v_first_name text;
  v_last_name text;
begin
  if coalesce(new.raw_user_meta_data ->> 'app', '') <> 'umsa' then
    return new;
  end if;

  v_full_name := trim(coalesce(new.raw_user_meta_data ->> 'full_name', ''));
  v_first_name := split_part(v_full_name, ' ', 1);
  v_last_name := trim(substr(v_full_name, length(v_first_name) + 1));
  v_student_number := regexp_replace(
    translate(
      coalesce(new.raw_user_meta_data ->> 'student_number', ''),
      '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩',
      '01234567890123456789'
    ),
    '[[:space:]-]', '', 'g'
  );

  -- The registration UI requires a student number. Keeping this optional in
  -- the trigger preserves compatibility with admin-created users and older
  -- clients, while always creating a new member rather than linking an
  -- arbitrary existing member supplied by the browser.
  if v_student_number <> '' then
    insert into public.umsa_members (
      id, first_name, last_name, student_number, email
    ) values (
      gen_random_uuid(), v_first_name, v_last_name, v_student_number,
      coalesce(new.email, '')
    ) returning id into v_member_id;
  end if;

  -- Public signup can never grant an administrative role. The initial
  -- super admin is provisioned explicitly by the association in SQL.
  insert into public.umsa_profiles (id, email, full_name, role, member_id)
  values (
    new.id,
    coalesce(new.email, ''),
    v_full_name,
    'member',
    v_member_id
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists umsa_on_auth_user_created on auth.users;
create trigger umsa_on_auth_user_created
  after insert on auth.users
  for each row execute function public.umsa_handle_new_user();

-- ─── Row-level security ─────────────────────────────────────────────────────
alter table public.umsa_committees enable row level security;
alter table public.umsa_members enable row level security;
alter table public.umsa_activities enable row level security;
alter table public.umsa_activity_people enable row level security;
alter table public.umsa_certificate_templates enable row level security;
alter table public.umsa_certificates enable row level security;
alter table public.umsa_certificate_branding enable row level security;
alter table public.umsa_member_records enable row level security;
alter table public.umsa_membership_cards enable row level security;
alter table public.umsa_profiles enable row level security;

-- Committees
drop policy if exists umsa_committees_select on public.umsa_committees;
create policy umsa_committees_select on public.umsa_committees for select to authenticated using (true);
drop policy if exists umsa_committees_insert on public.umsa_committees;
create policy umsa_committees_insert on public.umsa_committees for insert to authenticated with check (public.umsa_is_manager());
drop policy if exists umsa_committees_update on public.umsa_committees;
create policy umsa_committees_update on public.umsa_committees for update to authenticated using (public.umsa_is_manager()) with check (public.umsa_is_manager());
drop policy if exists umsa_committees_delete on public.umsa_committees;
create policy umsa_committees_delete on public.umsa_committees for delete to authenticated using (public.umsa_is_manager());

-- Members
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

-- Activities: event metadata is visible to signed-in members; people and
-- certificates remain scoped by the policies below.
drop policy if exists umsa_activities_select on public.umsa_activities;
create policy umsa_activities_select on public.umsa_activities for select to authenticated using (true);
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

-- Activity people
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

-- Certificate templates
drop policy if exists umsa_templates_select on public.umsa_certificate_templates;
create policy umsa_templates_select on public.umsa_certificate_templates for select to authenticated using (true);
drop policy if exists umsa_templates_insert on public.umsa_certificate_templates;
create policy umsa_templates_insert on public.umsa_certificate_templates for insert to authenticated with check (public.umsa_is_manager() or public.umsa_is_pr());
drop policy if exists umsa_templates_update on public.umsa_certificate_templates;
create policy umsa_templates_update on public.umsa_certificate_templates for update to authenticated using (public.umsa_is_manager() or public.umsa_is_pr()) with check (public.umsa_is_manager() or public.umsa_is_pr());
drop policy if exists umsa_templates_delete on public.umsa_certificate_templates;
create policy umsa_templates_delete on public.umsa_certificate_templates for delete to authenticated using (public.umsa_is_manager() or public.umsa_is_pr());

-- Certificates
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

-- Member records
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

-- Membership cards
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

-- Profiles: users can read their own profile; only a super admin can change
-- roles or account status. The auth trigger performs the initial insert.
drop policy if exists umsa_profiles_select on public.umsa_profiles;
create policy umsa_profiles_select on public.umsa_profiles for select to authenticated using (id = auth.uid() or public.umsa_has_role(array['super_admin']));
drop policy if exists umsa_profiles_update on public.umsa_profiles;
create policy umsa_profiles_update on public.umsa_profiles for update to authenticated using (public.umsa_has_role(array['super_admin'])) with check (public.umsa_has_role(array['super_admin']));

-- Private branding is available only to active UMSA roles that can view
-- certificates. The table itself has no direct grant to anon/authenticated.
create or replace function public.umsa_certificate_signature()
returns text language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when public.umsa_has_role(array['super_admin', 'secretary', 'committee_head', 'pr', 'member'])
    then (select encode(secretary_signature, 'base64')
          from public.umsa_certificate_branding where id = true)
  end;
$$;

-- Public verification functions expose only the fields needed by the public
-- pages. They do not grant anonymous access to the underlying tables.
create or replace function public.umsa_verify_certificate(p_code text)
returns table (
  code text, person_name text, recipient_type text, role text, issue_date date,
  status text, activity_title text, committee_name text
) language sql stable security definer set search_path = public, pg_temp as $$
  select c.code, c.person_name, c.recipient_type, c.role, c.issue_date, c.status,
         a.title, cm.name
  from public.umsa_certificates c
  left join public.umsa_activities a on a.id = c.activity_id
  left join public.umsa_committees cm on cm.id = a.committee_id
  where c.code = p_code
  limit 1;
$$;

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

-- Privileges for the prefixed tables only. Existing application tables are
-- deliberately untouched.
revoke all on public.umsa_committees, public.umsa_members, public.umsa_activities,
  public.umsa_activity_people, public.umsa_certificate_templates,
  public.umsa_certificates, public.umsa_member_records,
  public.umsa_membership_cards, public.umsa_profiles from anon;
revoke all on public.umsa_certificate_branding from anon, authenticated;
grant select, insert, update, delete on public.umsa_committees, public.umsa_members,
  public.umsa_activities, public.umsa_activity_people,
  public.umsa_certificate_templates, public.umsa_certificates,
  public.umsa_member_records, public.umsa_membership_cards, public.umsa_profiles
  to authenticated;
-- Role/relationship helpers are used inside RLS policies, so authenticated
-- users need execute privilege. They must not be callable by anonymous users;
-- in particular, the relationship helpers must not become a free lookup API.
revoke all on function public.umsa_current_member_id() from public, anon;
revoke all on function public.umsa_current_committee_id() from public, anon;
revoke all on function public.umsa_has_role(text[]) from public, anon;
revoke all on function public.umsa_is_manager() from public, anon;
revoke all on function public.umsa_is_pr() from public, anon;
revoke all on function public.umsa_is_committee_head() from public, anon;
revoke all on function public.umsa_activity_committee(uuid) from public, anon;
revoke all on function public.umsa_member_committee(uuid) from public, anon;
grant execute on function public.umsa_current_member_id() to authenticated;
grant execute on function public.umsa_current_committee_id() to authenticated;
grant execute on function public.umsa_has_role(text[]) to authenticated;
grant execute on function public.umsa_is_manager() to authenticated;
grant execute on function public.umsa_is_pr() to authenticated;
grant execute on function public.umsa_is_committee_head() to authenticated;
grant execute on function public.umsa_activity_committee(uuid) to authenticated;
grant execute on function public.umsa_member_committee(uuid) to authenticated;
-- Trigger functions cannot be called directly. PostgreSQL checks EXECUTE when
-- CREATE TRIGGER runs, not when an existing trigger fires, so keep this
-- SECURITY DEFINER trigger owner-only rather than granting PUBLIC execute.
revoke all on function public.umsa_handle_new_user() from public, anon, authenticated, service_role;

revoke all on function public.umsa_certificate_signature() from public, anon;
grant execute on function public.umsa_certificate_signature() to authenticated;
revoke all on function public.umsa_verify_certificate(text) from public;
revoke all on function public.umsa_verify_membership(text) from public;
grant execute on function public.umsa_verify_certificate(text) to anon, authenticated;
grant execute on function public.umsa_verify_membership(text) to anon, authenticated;

-- UMSA-only private storage. The pre-existing generic `umsa` bucket belongs to
-- another application and is deliberately not referenced or modified here.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('umsa-membership', 'umsa-membership', false, 5242880, array['image/jpeg', 'image/png'])
on conflict (id) do update set
  public = false,
  file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg', 'image/png'];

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
        and public.umsa_member_in_current_committee_text((string_to_array(name, '/'))[3])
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
            and public.umsa_member_in_current_committee_text((string_to_array(name, '/'))[3])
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
            and public.umsa_member_in_current_committee_text((string_to_array(name, '/'))[3])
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
            and public.umsa_member_in_current_committee_text((string_to_array(name, '/'))[3])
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
            and public.umsa_member_in_current_committee_text((string_to_array(name, '/'))[3])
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

-- Helpful integrity checks for future migrations.
-- The unique code indexes above are the final guard against duplicate QR codes.


-- ─── Member self-service, activity photos and support (kept in sync with migration 20261225243000) ───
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
-- The legacy one-pending-request-per-member index is intentionally not
-- recreated here. The section-aware follow-up below creates its replacement;
-- this also keeps schema.sql rerunnable after multiple section requests exist.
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
      and public.umsa_member_in_current_committee(v_request.member_id)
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
        and public.umsa_member_in_current_committee_text((string_to_array(name, '/'))[3])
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
            and public.umsa_member_in_current_committee_text((string_to_array(name, '/'))[3])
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
            and public.umsa_member_in_current_committee_text((string_to_array(name, '/'))[3])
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
            and public.umsa_member_in_current_committee_text((string_to_array(name, '/'))[3])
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
            and public.umsa_member_in_current_committee_text((string_to_array(name, '/'))[3])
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


-- Follow-up multi-committee helper privileges.
revoke all on function public.umsa_with_legacy_committee(uuid[], uuid) from public, anon, authenticated;
revoke all on function public.umsa_member_committee_ids(uuid) from public, anon, authenticated;
revoke all on function public.umsa_committee_ids_equal(uuid[], uuid[]) from public, anon, authenticated;
revoke all on function public.umsa_guard_member_committees() from public, anon, authenticated;
grant execute on function public.umsa_current_committee_ids() to authenticated;
grant execute on function public.umsa_member_in_current_committee(uuid) to authenticated;
revoke all on function public.umsa_member_in_current_committee_text(text) from public, anon, authenticated;
grant execute on function public.umsa_member_in_current_committee_text(text) to authenticated;
revoke all on function public.umsa_update_own_member(uuid, jsonb) from public, anon;
grant execute on function public.umsa_update_own_member(uuid, jsonb) to authenticated;

-- Narrow activity-photo updates and final helper ACLs (migration
-- 20261225274500). PR can change only photo_urls, not the activity row.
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

  update public.umsa_activities
  set photo_urls = p_photo_urls
  where id = p_activity_id;
end;
$$;

revoke all on function public.umsa_update_activity_photos(uuid, text[]) from public, anon;
grant execute on function public.umsa_update_activity_photos(uuid, text[]) to authenticated;

-- Authenticated execution is required by RLS. Remove only the default
-- PUBLIC/anon privileges; revoking authenticated would break policy checks.
revoke all on function public.umsa_current_committee_ids() from public, anon;
revoke all on function public.umsa_member_in_current_committee(uuid) from public, anon;
grant execute on function public.umsa_current_committee_ids() to authenticated;
grant execute on function public.umsa_member_in_current_committee(uuid) to authenticated;


-- Activity performance evaluations: editable per-activity criteria and
-- per-member scores. Browser writes are RPC-only; read access is scoped by
-- RLS in the following migration.

create table if not exists public.umsa_evaluation_criteria (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null references public.umsa_activities(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 200),
  max_score numeric(8,2) not null check (max_score >= 0 and max_score <= 100000),
  kind text not null default 'standard' check (kind in ('standard', 'idea', 'attendance', 'bonus')),
  sort_order integer not null default 0,
  created_by uuid references public.umsa_profiles(id) on delete set null,
  updated_by uuid references public.umsa_profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.umsa_evaluation_scores (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null references public.umsa_activities(id) on delete cascade,
  criterion_id uuid not null references public.umsa_evaluation_criteria(id) on delete cascade,
  member_id uuid not null references public.umsa_members(id) on delete cascade,
  score numeric(8,2) not null check (score >= 0),
  note text not null default '' check (char_length(note) <= 2000),
  evaluated_by uuid references public.umsa_profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint umsa_evaluation_scores_unique unique (activity_id, criterion_id, member_id)
);

create index if not exists umsa_evaluation_criteria_activity_idx
  on public.umsa_evaluation_criteria (activity_id, sort_order);
create index if not exists umsa_evaluation_scores_activity_member_idx
  on public.umsa_evaluation_scores (activity_id, member_id);

alter table public.umsa_evaluation_criteria enable row level security;
alter table public.umsa_evaluation_scores enable row level security;
-- Writes are RPC-only. The following read-policy migration grants only
-- RLS-scoped SELECT access needed by dashboards and backups.
revoke all on public.umsa_evaluation_criteria, public.umsa_evaluation_scores from public, anon, authenticated;
grant select, insert, update, delete on public.umsa_evaluation_criteria, public.umsa_evaluation_scores to service_role;

create or replace function public.umsa_evaluation_can_manage(p_activity_id uuid)
returns boolean
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  v_profile public.umsa_profiles%rowtype;
  v_activity public.umsa_activities%rowtype;
begin
  select * into v_profile from public.umsa_profiles where id = auth.uid() and is_active;
  if not found then
    return false;
  end if;
  if v_profile.role in ('super_admin', 'secretary') then
    return true;
  end if;
  if v_profile.role = 'committee_head' then
    select * into v_activity from public.umsa_activities where id = p_activity_id;
    return found and coalesce(v_activity.committee_id = any(public.umsa_current_committee_ids()), false);
  end if;
  return false;
end;
$$;

create or replace function public.umsa_evaluation_member_in_scope(p_activity_id uuid, p_member_id uuid)
returns boolean
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  v_profile public.umsa_profiles%rowtype;
  v_activity public.umsa_activities%rowtype;
  v_member public.umsa_members%rowtype;
begin
  select * into v_profile from public.umsa_profiles where id = auth.uid() and is_active;
  if not found then
    return false;
  end if;
  if v_profile.role in ('super_admin', 'secretary') then
    select * into v_member from public.umsa_members where id = p_member_id and is_active;
    return found;
  end if;
  if v_profile.role <> 'committee_head' then
    return false;
  end if;

  select * into v_activity from public.umsa_activities where id = p_activity_id;
  if not found or not coalesce(v_activity.committee_id = any(public.umsa_current_committee_ids()), false) then
    return false;
  end if;
  select * into v_member from public.umsa_members where id = p_member_id and is_active;
  if not found then
    return false;
  end if;

  return (
    v_member.id = v_profile.member_id
    or public.umsa_member_in_current_committee(v_member.id)
    or exists (
      select 1 from public.umsa_activity_people ap
      where ap.activity_id = p_activity_id and ap.member_id = v_member.id
    )
  );
end;
$$;

create or replace function public.umsa_guard_evaluation_score()
returns trigger
language plpgsql set search_path = public, pg_temp
as $$
declare
  v_activity_id uuid;
  v_max_score numeric;
begin
  select activity_id, max_score into v_activity_id, v_max_score
  from public.umsa_evaluation_criteria where id = new.criterion_id;
  if not found or v_activity_id is distinct from new.activity_id then
    raise exception 'criterion does not belong to this activity';
  end if;
  if new.score is null or new.score < 0 or new.score > v_max_score then
    raise exception 'score is outside the criterion maximum';
  end if;
  return new;
end;
$$;

drop trigger if exists umsa_guard_evaluation_score on public.umsa_evaluation_scores;
create trigger umsa_guard_evaluation_score
  before insert or update on public.umsa_evaluation_scores
  for each row execute function public.umsa_guard_evaluation_score();

-- Replace the complete criterion list for one activity. IDs are supplied by
-- the client so retained criteria keep their scores; omitted criteria and
-- their scores are removed. Existing scores cannot exceed a reduced maximum.
create or replace function public.umsa_save_evaluation_criteria(p_activity_id uuid, p_criteria jsonb)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_item jsonb;
  v_id uuid;
  v_existing_activity uuid;
  v_name text;
  v_max numeric;
  v_kind text;
  v_sort integer;
  v_keep uuid[] := '{}'::uuid[];
  v_count integer := 0;
begin
  if auth.uid() is null then
    raise exception 'authentication required';
  end if;
  if not public.umsa_evaluation_can_manage(p_activity_id) then
    raise exception 'not allowed to manage evaluations for this activity';
  end if;
  if jsonb_typeof(p_criteria) is distinct from 'array' then
    raise exception 'criteria must be an array';
  end if;
  if jsonb_array_length(p_criteria) > 200 then
    raise exception 'too many evaluation criteria';
  end if;

  for v_item in
    select value from jsonb_array_elements(p_criteria) as input(value)
  loop
    v_count := v_count + 1;
    if jsonb_typeof(v_item) is distinct from 'object' then
      raise exception 'invalid criterion';
    end if;
    v_id := nullif(btrim(v_item->>'id'), '')::uuid;
    if v_id is not null and coalesce(v_id = any(v_keep), false) then
      raise exception 'duplicate criterion id';
    end if;
    v_name := btrim(coalesce(v_item->>'name', ''));
    v_max := (v_item->>'max_score')::numeric;
    v_kind := coalesce(v_item->>'kind', 'standard');
    v_sort := coalesce((v_item->>'sort_order')::integer, v_count - 1);
    if v_name = '' or char_length(v_name) > 200 then
      raise exception 'invalid criterion name';
    end if;
    if v_max is null or v_max < 0 or v_max > 100000 then
      raise exception 'invalid criterion maximum';
    end if;
    if v_kind not in ('standard', 'idea', 'attendance', 'bonus') then
      raise exception 'invalid criterion kind';
    end if;
    if v_sort < 0 then
      raise exception 'invalid criterion order';
    end if;
    if v_id is null then
      v_id := gen_random_uuid();
    end if;

    select activity_id into v_existing_activity
    from public.umsa_evaluation_criteria where id = v_id;
    if found then
      if v_existing_activity is distinct from p_activity_id then
        raise exception 'criterion belongs to another activity';
      end if;
      if exists (
        select 1 from public.umsa_evaluation_scores
        where criterion_id = v_id and score > v_max
      ) then
        raise exception 'maximum score cannot be lower than an existing score';
      end if;
      update public.umsa_evaluation_criteria set
        name = v_name,
        max_score = v_max,
        kind = v_kind,
        sort_order = v_sort,
        updated_by = auth.uid(),
        updated_at = now()
      where id = v_id;
    else
      insert into public.umsa_evaluation_criteria (
        id, activity_id, name, max_score, kind, sort_order, created_by, updated_by
      ) values (
        v_id, p_activity_id, v_name, v_max, v_kind, v_sort, auth.uid(), auth.uid()
      );
    end if;
    v_keep := array_append(v_keep, v_id);
  end loop;

  if v_count = 0 then
    delete from public.umsa_evaluation_criteria where activity_id = p_activity_id;
  else
    delete from public.umsa_evaluation_criteria
    where activity_id = p_activity_id and not (id = any(v_keep));
  end if;
end;
$$;

-- Batch upsert/clear scores for one member or several members. A null/empty
-- score clears that cell; every other value is checked against its criterion.
create or replace function public.umsa_save_evaluation_scores(p_activity_id uuid, p_scores jsonb)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_item jsonb;
  v_criterion_id uuid;
  v_member_id uuid;
  v_activity_id uuid;
  v_max numeric;
  v_score numeric;
  v_note text;
begin
  if auth.uid() is null then
    raise exception 'authentication required';
  end if;
  if not public.umsa_evaluation_can_manage(p_activity_id) then
    raise exception 'not allowed to manage evaluations for this activity';
  end if;
  if jsonb_typeof(p_scores) is distinct from 'array' then
    raise exception 'scores must be an array';
  end if;
  if jsonb_array_length(p_scores) > 5000 then
    raise exception 'too many score rows';
  end if;

  for v_item in
    select value from jsonb_array_elements(p_scores) as input(value)
  loop
    if jsonb_typeof(v_item) is distinct from 'object' then
      raise exception 'invalid score row';
    end if;
    v_criterion_id := (v_item->>'criterion_id')::uuid;
    v_member_id := (v_item->>'member_id')::uuid;
    if v_criterion_id is null or v_member_id is null then
      raise exception 'criterion and member are required';
    end if;
    select activity_id, max_score into v_activity_id, v_max
    from public.umsa_evaluation_criteria where id = v_criterion_id;
    if not found or v_activity_id is distinct from p_activity_id then
      raise exception 'criterion does not belong to this activity';
    end if;
    if not public.umsa_evaluation_member_in_scope(p_activity_id, v_member_id) then
      raise exception 'member is outside your evaluation scope';
    end if;
    v_note := coalesce(v_item->>'note', '');
    if char_length(v_note) > 2000 then
      raise exception 'score note is too long';
    end if;

    if v_item->>'score' is null or btrim(v_item->>'score') = '' then
      delete from public.umsa_evaluation_scores
      where activity_id = p_activity_id and criterion_id = v_criterion_id and member_id = v_member_id;
    else
      v_score := (v_item->>'score')::numeric;
      if v_score is null or v_score < 0 or v_score > v_max then
        raise exception 'score is outside the criterion maximum';
      end if;
      insert into public.umsa_evaluation_scores (
        activity_id, criterion_id, member_id, score, note, evaluated_by
      ) values (
        p_activity_id, v_criterion_id, v_member_id, v_score, v_note, auth.uid()
      )
      on conflict (activity_id, criterion_id, member_id) do update set
        score = excluded.score,
        note = excluded.note,
        evaluated_by = excluded.evaluated_by,
        updated_at = now();
    end if;
  end loop;
end;
$$;

-- Return only the evaluation data visible to the caller. Non-managers receive
-- their own detail rows plus a Top 10 summary; other members' cell-level scores
-- never leave the database. Committee heads are limited to their scope.
create or replace function public.umsa_get_evaluation(p_activity_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  v_profile public.umsa_profiles%rowtype;
  v_activity public.umsa_activities%rowtype;
  v_can_manage boolean;
  v_result jsonb;
begin
  select * into v_profile from public.umsa_profiles where id = auth.uid() and is_active;
  if not found then
    raise exception 'authentication required';
  end if;
  select * into v_activity from public.umsa_activities where id = p_activity_id;
  if not found then
    raise exception 'activity not found';
  end if;
  v_can_manage := coalesce(public.umsa_evaluation_can_manage(p_activity_id), false);
  if v_profile.role = 'committee_head' and not v_can_manage then
    raise exception 'not allowed to view evaluations for this activity';
  end if;

  with eligible as (
    select m.id, m.first_name, m.last_name
    from public.umsa_members m
    where m.is_active and (
      v_profile.role <> 'committee_head'
      or public.umsa_evaluation_member_in_scope(p_activity_id, m.id)
    )
  ), totals as (
    select s.member_id, sum(s.score) as total_score
    from public.umsa_evaluation_scores s
    join eligible e on e.id = s.member_id
    where s.activity_id = p_activity_id
    group by s.member_id
  ), ranked as (
    select e.id, e.first_name, e.last_name, t.total_score,
      row_number() over (
        order by t.total_score desc, e.first_name, e.last_name, e.id
      ) as position
    from eligible e
    join totals t on t.member_id = e.id
  )
  select jsonb_build_object(
    'activity_id', p_activity_id,
    'can_manage', v_can_manage,
    'criteria', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'activity_id', c.activity_id, 'name', c.name,
        'max_score', c.max_score, 'kind', c.kind, 'sort_order', c.sort_order,
        'created_at', c.created_at, 'updated_at', c.updated_at
      ) order by c.sort_order, c.name, c.id)
      from public.umsa_evaluation_criteria c where c.activity_id = p_activity_id
    ), '[]'::jsonb),
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'name', trim(m.first_name || ' ' || m.last_name)
      ) order by m.first_name, m.last_name, m.id)
      from public.umsa_members m
      where m.is_active and (
        v_profile.role in ('super_admin', 'secretary')
        or public.umsa_evaluation_member_in_scope(p_activity_id, m.id)
      )
    ), '[]'::jsonb),
    'own_member', coalesce((
      select jsonb_build_object('id', m.id, 'name', trim(m.first_name || ' ' || m.last_name))
      from public.umsa_members m where m.id = v_profile.member_id
    ), 'null'::jsonb),
    'scores', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'activity_id', s.activity_id, 'criterion_id', s.criterion_id,
        'member_id', s.member_id, 'member_name', trim(m.first_name || ' ' || m.last_name),
        'score', s.score, 'note', s.note, 'evaluated_by', s.evaluated_by,
        'created_at', s.created_at, 'updated_at', s.updated_at
      ) order by s.updated_at desc, s.id)
      from public.umsa_evaluation_scores s
      join public.umsa_members m on m.id = s.member_id
      where s.activity_id = p_activity_id and (
        s.member_id = v_profile.member_id
        or (v_can_manage and public.umsa_evaluation_member_in_scope(p_activity_id, s.member_id))
      )
    ), '[]'::jsonb),
    'top10', coalesce((
      select jsonb_agg(jsonb_build_object(
        'member_id', r.id,
        'member_name', trim(r.first_name || ' ' || r.last_name),
        'total_score', r.total_score,
        'rank', r.position
      ) order by r.position)
      from ranked r where r.position <= 10
    ), '[]'::jsonb),
    'own_total', coalesce((
      select sum(s.score) from public.umsa_evaluation_scores s
      where s.activity_id = p_activity_id and s.member_id = v_profile.member_id
    ), 0),
    'own_rank', (select r.position from ranked r where r.id = v_profile.member_id),
    'max_total', coalesce((
      select sum(c.max_score) from public.umsa_evaluation_criteria c
      where c.activity_id = p_activity_id
    ), 0)
  ) into v_result;
  return v_result;
end;
$$;

revoke all on function public.umsa_evaluation_can_manage(uuid) from public, anon, authenticated;
revoke all on function public.umsa_evaluation_member_in_scope(uuid, uuid) from public, anon, authenticated;
revoke all on function public.umsa_guard_evaluation_score() from public, anon, authenticated;
revoke all on function public.umsa_save_evaluation_criteria(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.umsa_save_evaluation_scores(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.umsa_get_evaluation(uuid) from public, anon, authenticated;
grant execute on function public.umsa_evaluation_can_manage(uuid) to authenticated, service_role;
grant execute on function public.umsa_evaluation_member_in_scope(uuid, uuid) to authenticated, service_role;
grant execute on function public.umsa_save_evaluation_criteria(uuid, jsonb) to authenticated, service_role;
grant execute on function public.umsa_save_evaluation_scores(uuid, jsonb) to authenticated, service_role;
grant execute on function public.umsa_get_evaluation(uuid) to authenticated, service_role;


-- Read-only companion to umsa_activity_evaluations.
-- Keep writes RPC-only, but let the existing getAllState dashboard/backup
-- queries read exactly the rows visible to the caller through RLS.

revoke insert, update, delete on public.umsa_evaluation_criteria, public.umsa_evaluation_scores from authenticated;
grant select on public.umsa_evaluation_criteria, public.umsa_evaluation_scores to authenticated;

-- Criteria are visible to managers and to heads of the activity's committee.
-- Ordinary members receive criteria through umsa_get_evaluation instead.
drop policy if exists umsa_evaluation_criteria_select on public.umsa_evaluation_criteria;
create policy umsa_evaluation_criteria_select on public.umsa_evaluation_criteria
  for select to authenticated using (
    public.umsa_is_manager()
    or public.umsa_evaluation_can_manage(activity_id)
  );

-- Managers can read all score rows. Other linked members can read only their
-- own rows; committee heads are additionally limited to their evaluation
-- scope. This mirrors umsa_get_evaluation without exposing other members'
-- cell-level scores to ordinary members or PR users.
drop policy if exists umsa_evaluation_scores_select on public.umsa_evaluation_scores;
create policy umsa_evaluation_scores_select on public.umsa_evaluation_scores
  for select to authenticated using (
    public.umsa_is_manager()
    or member_id = public.umsa_current_member_id()
    or (
      public.umsa_evaluation_can_manage(activity_id)
      and public.umsa_evaluation_member_in_scope(activity_id, member_id)
    )
  );

revoke all on function public.umsa_evaluation_can_manage(uuid) from public, anon;
revoke all on function public.umsa_evaluation_member_in_scope(uuid, uuid) from public, anon;
grant execute on function public.umsa_evaluation_can_manage(uuid) to authenticated, service_role;
grant execute on function public.umsa_evaluation_member_in_scope(uuid, uuid) to authenticated, service_role;

-- ─── Follow-up English names, section cards, and career evaluations ───

-- Source: supabase/migrations/20261226120000_umsa_english_names_and_section_cards.sql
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

-- Source: supabase/migrations/20261226121000_umsa_career_evaluation_attendees.sql
-- Follow-up evaluation rules: attendee-only activity matrices and a
-- career-wide aggregate Top 10. Existing criteria, caps and write roles remain.

create or replace function public.umsa_save_evaluation_scores(p_activity_id uuid, p_scores jsonb)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_item jsonb;
  v_criterion_id uuid;
  v_member_id uuid;
  v_activity_id uuid;
  v_max numeric;
  v_score numeric;
  v_note text;
begin
  if auth.uid() is null then
    raise exception 'authentication required';
  end if;
  if not public.umsa_evaluation_can_manage(p_activity_id) then
    raise exception 'not allowed to manage evaluations for this activity';
  end if;
  if jsonb_typeof(p_scores) is distinct from 'array' then
    raise exception 'scores must be an array';
  end if;
  if jsonb_array_length(p_scores) > 5000 then
    raise exception 'too many score rows';
  end if;

  for v_item in
    select value from jsonb_array_elements(p_scores) as input(value)
  loop
    if jsonb_typeof(v_item) is distinct from 'object' then
      raise exception 'invalid score row';
    end if;
    v_criterion_id := (v_item->>'criterion_id')::uuid;
    v_member_id := (v_item->>'member_id')::uuid;
    if v_criterion_id is null or v_member_id is null then
      raise exception 'criterion and member are required';
    end if;
    select activity_id, max_score into v_activity_id, v_max
    from public.umsa_evaluation_criteria where id = v_criterion_id;
    if not found or v_activity_id is distinct from p_activity_id then
      raise exception 'criterion does not belong to this activity';
    end if;
    if not public.umsa_evaluation_member_in_scope(p_activity_id, v_member_id) then
      raise exception 'member is outside your evaluation scope';
    end if;

    -- An active association member is not automatically an attendee. New
    -- scores require a linked activity person with attended = true. Clearing
    -- an old cell remains possible if attendance was corrected later.
    if not exists (
      select 1 from public.umsa_activity_people
      where activity_id = p_activity_id and member_id = v_member_id and attended
    ) and not (
      (v_item->>'score' is null or btrim(v_item->>'score') = '')
      and exists (
        select 1 from public.umsa_evaluation_scores
        where activity_id = p_activity_id and criterion_id = v_criterion_id and member_id = v_member_id
      )
    ) then
      raise exception 'only attended people can receive scores for this activity';
    end if;

    v_note := coalesce(v_item->>'note', '');
    if char_length(v_note) > 2000 then
      raise exception 'score note is too long';
    end if;

    if v_item->>'score' is null or btrim(v_item->>'score') = '' then
      delete from public.umsa_evaluation_scores
      where activity_id = p_activity_id and criterion_id = v_criterion_id and member_id = v_member_id;
    else
      v_score := (v_item->>'score')::numeric;
      if v_score is null or v_score < 0 or v_score > v_max then
        raise exception 'score is outside the criterion maximum';
      end if;
      insert into public.umsa_evaluation_scores (
        activity_id, criterion_id, member_id, score, note, evaluated_by
      ) values (
        p_activity_id, v_criterion_id, v_member_id, v_score, v_note, auth.uid()
      )
      on conflict (activity_id, criterion_id, member_id) do update set
        score = excluded.score,
        note = excluded.note,
        evaluated_by = excluded.evaluated_by,
        updated_at = now();
    end if;
  end loop;
end;
$$;

-- Return the existing activity view plus aggregate career information. Cell
-- scores remain private; the career leaderboard exposes only names and totals.
create or replace function public.umsa_get_evaluation(p_activity_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  v_profile public.umsa_profiles%rowtype;
  v_activity public.umsa_activities%rowtype;
  v_can_manage boolean;
  v_result jsonb;
begin
  select * into v_profile from public.umsa_profiles where id = auth.uid() and is_active;
  if not found then
    raise exception 'authentication required';
  end if;
  select * into v_activity from public.umsa_activities where id = p_activity_id;
  if not found then
    raise exception 'activity not found';
  end if;
  v_can_manage := coalesce(public.umsa_evaluation_can_manage(p_activity_id), false);
  if v_profile.role = 'committee_head' and not v_can_manage then
    raise exception 'not allowed to view evaluations for this activity';
  end if;

  with attended_members as (
    select m.id, m.first_name, m.last_name
    from public.umsa_members m
    where m.is_active
      and exists (
        select 1 from public.umsa_activity_people ap
        where ap.activity_id = p_activity_id and ap.member_id = m.id and ap.attended
      )
      and (
        v_profile.role <> 'committee_head'
        or public.umsa_evaluation_member_in_scope(p_activity_id, m.id)
      )
  ), totals as (
    select s.member_id, sum(s.score) as total_score
    from public.umsa_evaluation_scores s
    join attended_members e on e.id = s.member_id
    where s.activity_id = p_activity_id
    group by s.member_id
  ), ranked as (
    select e.id, e.first_name, e.last_name, t.total_score,
      row_number() over (
        order by t.total_score desc, e.first_name, e.last_name, e.id
      ) as position
    from attended_members e
    join totals t on t.member_id = e.id
  ), career_totals as (
    select s.member_id, sum(s.score) as total_score,
      count(distinct s.activity_id) as activity_count
    from public.umsa_evaluation_scores s
    group by s.member_id
  ), career_ranked as (
    select m.id, m.first_name, m.last_name, ct.total_score, ct.activity_count,
      row_number() over (
        order by ct.total_score desc, m.first_name, m.last_name, m.id
      ) as position
    from career_totals ct
    join public.umsa_members m on m.id = ct.member_id
  )
  select jsonb_build_object(
    'activity_id', p_activity_id,
    'can_manage', v_can_manage,
    'criteria', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'activity_id', c.activity_id, 'name', c.name,
        'max_score', c.max_score, 'kind', c.kind, 'sort_order', c.sort_order,
        'created_at', c.created_at, 'updated_at', c.updated_at
      ) order by c.sort_order, c.name, c.id)
      from public.umsa_evaluation_criteria c where c.activity_id = p_activity_id
    ), '[]'::jsonb),
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'name', trim(m.first_name || ' ' || m.last_name)
      ) order by m.first_name, m.last_name, m.id)
      from attended_members m
      where v_can_manage
    ), '[]'::jsonb),
    'own_member', coalesce((
      select jsonb_build_object('id', m.id, 'name', trim(m.first_name || ' ' || m.last_name))
      from public.umsa_members m where m.id = v_profile.member_id
    ), 'null'::jsonb),
    'scores', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'activity_id', s.activity_id, 'criterion_id', s.criterion_id,
        'member_id', s.member_id, 'member_name', trim(m.first_name || ' ' || m.last_name),
        'score', s.score, 'note', s.note, 'evaluated_by', s.evaluated_by,
        'created_at', s.created_at, 'updated_at', s.updated_at
      ) order by s.updated_at desc, s.id)
      from public.umsa_evaluation_scores s
      join public.umsa_members m on m.id = s.member_id
      where s.activity_id = p_activity_id and (
        s.member_id = v_profile.member_id
        or (
          v_can_manage
          and public.umsa_evaluation_member_in_scope(p_activity_id, s.member_id)
          and exists (
            select 1 from public.umsa_activity_people ap
            where ap.activity_id = p_activity_id and ap.member_id = s.member_id and ap.attended
          )
        )
      )
    ), '[]'::jsonb),
    'top10', coalesce((
      select jsonb_agg(jsonb_build_object(
        'member_id', r.id,
        'member_name', trim(r.first_name || ' ' || r.last_name),
        'total_score', r.total_score,
        'rank', r.position
      ) order by r.position)
      from ranked r where r.position <= 10
    ), '[]'::jsonb),
    'overall_top10', coalesce((
      select jsonb_agg(jsonb_build_object(
        'member_id', r.id,
        'member_name', trim(r.first_name || ' ' || r.last_name),
        'total_score', r.total_score,
        'rank', r.position,
        'activity_count', r.activity_count
      ) order by r.position)
      from career_ranked r where r.position <= 10
    ), '[]'::jsonb),
    'own_total', coalesce((
      select sum(s.score) from public.umsa_evaluation_scores s
      where s.activity_id = p_activity_id and s.member_id = v_profile.member_id
    ), 0),
    'own_rank', (select r.position from ranked r where r.id = v_profile.member_id),
    'max_total', coalesce((
      select sum(c.max_score) from public.umsa_evaluation_criteria c
      where c.activity_id = p_activity_id
    ), 0),
    'own_all_time_total', coalesce((
      select sum(s.score) from public.umsa_evaluation_scores s
      where s.member_id = v_profile.member_id
    ), 0),
    'own_all_time_rank', (select r.position from career_ranked r where r.id = v_profile.member_id),
    'own_activity_totals', coalesce((
      select jsonb_agg(jsonb_build_object(
        'activity_id', own.activity_id,
        'activity_title', coalesce(a.title, 'برنامه حذف‌شده'),
        'total_score', own.total_score
      ) order by a.date desc, coalesce(a.title, ''), own.activity_id)
      from (
        select s.activity_id, sum(s.score) as total_score
        from public.umsa_evaluation_scores s
        where s.member_id = v_profile.member_id
        group by s.activity_id
      ) own
      left join public.umsa_activities a on a.id = own.activity_id
    ), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;

revoke all on function public.umsa_save_evaluation_scores(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.umsa_get_evaluation(uuid) from public, anon, authenticated;
grant execute on function public.umsa_save_evaluation_scores(uuid, jsonb) to authenticated, service_role;
grant execute on function public.umsa_get_evaluation(uuid) to authenticated, service_role;

-- Ordinary association members may read the member directory. This is a read
-- grant only: the insert, update and delete policies remain manager scoped.
drop policy if exists umsa_members_select on public.umsa_members;
create policy umsa_members_select on public.umsa_members for select to authenticated using (
  public.umsa_is_manager() or public.umsa_is_pr()
  or (public.umsa_is_committee_head() and public.umsa_member_in_current_committee(id))
  or public.umsa_has_role(array['member'])
  or (public.umsa_current_member_id() is not null and id = public.umsa_current_member_id())
);

-- Lower the recipient in the built-in English certificate layouts without
-- touching custom templates/backgrounds or manually repositioned blocks.
-- The first branch upgrades the legacy Persian variable; the second recognizes
-- only the exact layout emitted by the previous built-in migration.
update public.umsa_certificate_templates as template
set layout = (
  select jsonb_set(
    template.layout,
    '{blocks}',
    (
      select jsonb_agg(
        case
          when item.block ->> 'text' = '{{full_name}}'
            or (
              item.block ->> 'text' = '{{full_name_en}}'
              and item.block ->> 'x' = '3.3'
              and item.block ->> 'y' = '43.5'
              and item.block ->> 'width' = '84'
              and item.block ->> 'font_size' = '96'
              and item.block ->> 'align' = 'center'
              and item.block ->> 'line_height' = '1.25'
            ) then
            jsonb_set(item.block, '{text}', to_jsonb('{{full_name_en}}'::text), false)
            || jsonb_build_object(
                 'x', 3.3, 'y', 45, 'width', 84, 'font_size', 84,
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

-- Correct the official English committee names without overwriting custom
-- committee rows or custom descriptions on already-correct rows.
update public.umsa_committees
set name_fa = 'سلامت جنسی',
    description = 'کمیته سلامت جنسی (Standing Committee on Sexual and Reproductive Health)'
where name = 'SCORA'
  and (
    name_fa = 'حقوق بشر و صلح'
    or description = 'کمیته حقوق بشر و صلح (Standing Committee on Human Rights and Peace)'
  );

update public.umsa_committees
set name_fa = 'صلح',
    description = 'کمیته صلح (Standing Committee on Human Rights and Peace)'
where name = 'SCORP'
  and (
    name_fa = 'پژوهش'
    or description = 'کمیته پژوهش (Standing Committee on Research Exchange)'
  );

update public.umsa_committees
set name_fa = 'پژوهش',
    description = 'کمیته پژوهش (Standing Committee on Research Exchange)'
where name = 'SCOR'
  and (
    name_fa = 'سلامت جنسی و باروری'
    or description = 'کمیته سلامت جنسی و باروری (Standing Committee on Sexual and Reproductive Health)'
  );
