-- Reconcile the applied multi-committee migration with the final scope rules.
-- This follow-up is safe to run after remote migration 20261225222822 and does
-- not replay any earlier UMSA migration. The local filename keeps this follow-up
-- after the older local migration files; the connector recorded the applied
-- remote version as 20261225223749.

-- Storage object names are text. Resolve the member id in the avatar path
-- without an unsafe uuid cast, then apply the same array-aware member scope as
-- the table policies. This also covers avatars stored under "none" or a
-- different primary committee after a member's committees change.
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

-- Support requests and conversations use the same linked-member and
-- multi-committee scope as the member tables.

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



-- Private storage: avatar access follows the member, not a stale path
-- committee; activity-photo rules remain unchanged.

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


-- Internal scope helpers are available only where RLS needs them.
revoke all on function public.umsa_member_in_current_committee_text(text) from public, anon, authenticated;
grant execute on function public.umsa_member_in_current_committee_text(text) to authenticated;
revoke all on function public.umsa_review_card_request(uuid, text) from public, anon;
grant execute on function public.umsa_review_card_request(uuid, text) to authenticated;
