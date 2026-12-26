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
