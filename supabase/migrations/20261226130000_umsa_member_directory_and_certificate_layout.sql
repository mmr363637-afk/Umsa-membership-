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
