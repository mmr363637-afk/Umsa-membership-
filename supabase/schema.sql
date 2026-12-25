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
  or (public.umsa_is_committee_head() and committee_id = public.umsa_current_committee_id())
  or (public.umsa_current_member_id() is not null and id = public.umsa_current_member_id())
);
drop policy if exists umsa_members_insert on public.umsa_members;
create policy umsa_members_insert on public.umsa_members for insert to authenticated with check (
  public.umsa_is_manager()
  or (public.umsa_is_committee_head() and committee_id = public.umsa_current_committee_id())
);
drop policy if exists umsa_members_update on public.umsa_members;
create policy umsa_members_update on public.umsa_members for update to authenticated using (
  public.umsa_is_manager()
  or (public.umsa_is_committee_head() and committee_id = public.umsa_current_committee_id())
) with check (
  public.umsa_is_manager()
  or (public.umsa_is_committee_head() and committee_id = public.umsa_current_committee_id())
);
drop policy if exists umsa_members_delete on public.umsa_members;
create policy umsa_members_delete on public.umsa_members for delete to authenticated using (
  public.umsa_is_manager()
  or (public.umsa_is_committee_head() and committee_id = public.umsa_current_committee_id())
);

-- Activities: event metadata is visible to signed-in members; people and
-- certificates remain scoped by the policies below.
drop policy if exists umsa_activities_select on public.umsa_activities;
create policy umsa_activities_select on public.umsa_activities for select to authenticated using (true);
drop policy if exists umsa_activities_insert on public.umsa_activities;
create policy umsa_activities_insert on public.umsa_activities for insert to authenticated with check (
  public.umsa_is_manager()
  or (public.umsa_is_committee_head() and committee_id = public.umsa_current_committee_id())
);
drop policy if exists umsa_activities_update on public.umsa_activities;
create policy umsa_activities_update on public.umsa_activities for update to authenticated using (
  public.umsa_is_manager()
  or (public.umsa_is_committee_head() and committee_id = public.umsa_current_committee_id())
) with check (
  public.umsa_is_manager()
  or (public.umsa_is_committee_head() and committee_id = public.umsa_current_committee_id())
);
drop policy if exists umsa_activities_delete on public.umsa_activities;
create policy umsa_activities_delete on public.umsa_activities for delete to authenticated using (
  public.umsa_is_manager()
  or (public.umsa_is_committee_head() and committee_id = public.umsa_current_committee_id())
);

-- Activity people
drop policy if exists umsa_activity_people_select on public.umsa_activity_people;
create policy umsa_activity_people_select on public.umsa_activity_people for select to authenticated using (
  public.umsa_is_manager() or public.umsa_is_pr()
  or (public.umsa_is_committee_head() and public.umsa_activity_committee(activity_id) = public.umsa_current_committee_id())
  or (public.umsa_current_member_id() is not null and member_id = public.umsa_current_member_id())
);
drop policy if exists umsa_activity_people_insert on public.umsa_activity_people;
create policy umsa_activity_people_insert on public.umsa_activity_people for insert to authenticated with check (
  public.umsa_is_manager()
  or (public.umsa_is_committee_head() and public.umsa_activity_committee(activity_id) = public.umsa_current_committee_id())
);
drop policy if exists umsa_activity_people_update on public.umsa_activity_people;
create policy umsa_activity_people_update on public.umsa_activity_people for update to authenticated using (
  public.umsa_is_manager()
  or (public.umsa_is_committee_head() and public.umsa_activity_committee(activity_id) = public.umsa_current_committee_id())
) with check (
  public.umsa_is_manager()
  or (public.umsa_is_committee_head() and public.umsa_activity_committee(activity_id) = public.umsa_current_committee_id())
);
drop policy if exists umsa_activity_people_delete on public.umsa_activity_people;
create policy umsa_activity_people_delete on public.umsa_activity_people for delete to authenticated using (
  public.umsa_is_manager()
  or (public.umsa_is_committee_head() and public.umsa_activity_committee(activity_id) = public.umsa_current_committee_id())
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
  or (public.umsa_is_committee_head() and public.umsa_activity_committee(activity_id) = public.umsa_current_committee_id())
  or (public.umsa_current_member_id() is not null and member_id = public.umsa_current_member_id())
);
drop policy if exists umsa_certificates_insert on public.umsa_certificates;
create policy umsa_certificates_insert on public.umsa_certificates for insert to authenticated with check (
  public.umsa_is_manager() or public.umsa_is_pr()
  or (public.umsa_is_committee_head() and public.umsa_activity_committee(activity_id) = public.umsa_current_committee_id())
);
drop policy if exists umsa_certificates_update on public.umsa_certificates;
create policy umsa_certificates_update on public.umsa_certificates for update to authenticated using (
  public.umsa_is_manager() or public.umsa_is_pr()
  or (public.umsa_is_committee_head() and public.umsa_activity_committee(activity_id) = public.umsa_current_committee_id())
) with check (
  public.umsa_is_manager() or public.umsa_is_pr()
  or (public.umsa_is_committee_head() and public.umsa_activity_committee(activity_id) = public.umsa_current_committee_id())
);
drop policy if exists umsa_certificates_delete on public.umsa_certificates;
create policy umsa_certificates_delete on public.umsa_certificates for delete to authenticated using (
  public.umsa_is_manager()
  or (public.umsa_is_committee_head() and public.umsa_activity_committee(activity_id) = public.umsa_current_committee_id())
);

-- Member records
drop policy if exists umsa_records_select on public.umsa_member_records;
create policy umsa_records_select on public.umsa_member_records for select to authenticated using (
  public.umsa_is_manager()
  or (public.umsa_is_committee_head() and public.umsa_member_committee(member_id) = public.umsa_current_committee_id())
  or (public.umsa_current_member_id() is not null and member_id = public.umsa_current_member_id())
);
drop policy if exists umsa_records_insert on public.umsa_member_records;
create policy umsa_records_insert on public.umsa_member_records for insert to authenticated with check (
  public.umsa_is_manager()
  or (public.umsa_is_committee_head() and public.umsa_member_committee(member_id) = public.umsa_current_committee_id())
);
drop policy if exists umsa_records_update on public.umsa_member_records;
create policy umsa_records_update on public.umsa_member_records for update to authenticated using (
  public.umsa_is_manager()
  or (public.umsa_is_committee_head() and public.umsa_member_committee(member_id) = public.umsa_current_committee_id())
) with check (
  public.umsa_is_manager()
  or (public.umsa_is_committee_head() and public.umsa_member_committee(member_id) = public.umsa_current_committee_id())
);
drop policy if exists umsa_records_delete on public.umsa_member_records;
create policy umsa_records_delete on public.umsa_member_records for delete to authenticated using (
  public.umsa_is_manager()
  or (public.umsa_is_committee_head() and public.umsa_member_committee(member_id) = public.umsa_current_committee_id())
);

-- Membership cards
drop policy if exists umsa_cards_select on public.umsa_membership_cards;
create policy umsa_cards_select on public.umsa_membership_cards for select to authenticated using (
  public.umsa_is_manager() or public.umsa_is_pr()
  or (public.umsa_is_committee_head() and public.umsa_member_committee(member_id) = public.umsa_current_committee_id())
  or (public.umsa_current_member_id() is not null and member_id = public.umsa_current_member_id())
);
drop policy if exists umsa_cards_insert on public.umsa_membership_cards;
create policy umsa_cards_insert on public.umsa_membership_cards for insert to authenticated with check (
  public.umsa_is_manager()
  or (public.umsa_is_committee_head() and public.umsa_member_committee(member_id) = public.umsa_current_committee_id())
);
drop policy if exists umsa_cards_update on public.umsa_membership_cards;
create policy umsa_cards_update on public.umsa_membership_cards for update to authenticated using (
  public.umsa_is_manager()
  or (public.umsa_is_committee_head() and public.umsa_member_committee(member_id) = public.umsa_current_committee_id())
) with check (
  public.umsa_is_manager()
  or (public.umsa_is_committee_head() and public.umsa_member_committee(member_id) = public.umsa_current_committee_id())
);
drop policy if exists umsa_cards_delete on public.umsa_membership_cards;
create policy umsa_cards_delete on public.umsa_membership_cards for delete to authenticated using (
  public.umsa_is_manager()
  or (public.umsa_is_committee_head() and public.umsa_member_committee(member_id) = public.umsa_current_committee_id())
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
         m.membership_number, m.entry_year, cm.name, m.position, m.is_active
  from public.umsa_membership_cards mc
  join public.umsa_members m on m.id = mc.member_id
  left join public.umsa_committees cm on cm.id = m.committee_id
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
        and (string_to_array(name, '/'))[2] = public.umsa_current_committee_id()::text
      )
      or (
        public.umsa_current_member_id() is not null
        and (string_to_array(name, '/'))[1] = 'avatars'
        and (string_to_array(name, '/'))[3] = public.umsa_current_member_id()::text
      )
    )
  );
drop policy if exists umsa_membership_storage_insert on storage.objects;
create policy umsa_membership_storage_insert on storage.objects
  for insert to authenticated with check (
    bucket_id = 'umsa-membership'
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
    )
  );
drop policy if exists umsa_membership_storage_update on storage.objects;
create policy umsa_membership_storage_update on storage.objects
  for update to authenticated using (
    bucket_id = 'umsa-membership'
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
    )
  ) with check (
    bucket_id = 'umsa-membership'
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
    )
  );
drop policy if exists umsa_membership_storage_delete on storage.objects;
create policy umsa_membership_storage_delete on storage.objects
  for delete to authenticated using (
    bucket_id = 'umsa-membership'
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
    )
  );

-- Helpful integrity checks for future migrations.
-- The unique code indexes above are the final guard against duplicate QR codes.
