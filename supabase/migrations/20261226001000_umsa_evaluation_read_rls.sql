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
