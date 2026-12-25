-- UMSA registration creates a new member and links only the new auth user's
-- profile to it. No existing member can be selected or linked by the browser.
-- The normalized unique index also prevents duplicates across Persian, Arabic,
-- and Latin digits, spaces, and hyphens.

create unique index if not exists umsa_members_student_number_normalized_key on public.umsa_members (
  regexp_replace(
    translate(student_number, '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', '01234567890123456789'),
    '[[:space:]-]', '', 'g'
  )
) where student_number <> '';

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

  -- Optional here for compatibility with admin-created users and older
  -- clients. The registration UI requires a student number.
  if v_student_number <> '' then
    insert into public.umsa_members (
      id, first_name, last_name, student_number, email
    ) values (
      gen_random_uuid(), v_first_name, v_last_name, v_student_number,
      coalesce(new.email, '')
    ) returning id into v_member_id;
  end if;

  -- Public signup can never grant an administrative role.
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

-- Trigger functions must remain owner-only; never grant direct execution.
revoke all on function public.umsa_handle_new_user()
  from public, anon, authenticated, service_role;
