-- UMSA-only storage hardening. This migration never references another bucket.
-- Avatar paths are avatars/<committee>/<member>/<file>; backgrounds are separate.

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
