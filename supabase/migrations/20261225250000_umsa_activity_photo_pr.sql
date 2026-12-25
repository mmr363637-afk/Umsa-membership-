-- Allow the explicitly selected PR role to upload/delete held-activity photos.
-- Managers and committee heads retain their existing committee scope.
-- This follow-up only replaces UMSA storage policies; it does not touch data.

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
