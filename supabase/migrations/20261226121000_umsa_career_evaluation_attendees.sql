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
