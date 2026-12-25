-- Official membership-card section configuration only.
-- No member, profile, activity, certificate, role, RLS, or storage objects are changed.

-- Keep SPARK and Capacity Building as separate sections, as required by the
-- owner. Re-running this migration does not duplicate CAPACITY. Artwork and
-- palette mappings other than the explicitly confirmed ones remain candidates.
update public.umsa_committees
set name_fa = 'کارگروه SPARK',
    description = 'کارگروه SPARK — UMSA Working Group',
    color = '#714DFF'
where upper(name) = 'SPARKS';

insert into public.umsa_committees (id, name, name_fa, description, color, is_active)
select gen_random_uuid(),
       'CAPACITY',
       'کارگروه ظرفیت‌سازی',
       'کارگروه Capacity Building — UMSA Working Group',
       '#1E9E6B',
       true
where not exists (
  select 1 from public.umsa_committees
  where upper(name) in ('CAPACITY', 'CAPACITY BUILDING', 'CB')
);

-- Keep the stored palette consistent with the candidate Drive colors used by
-- the card renderer. Only explicitly confirmed mappings are owner-approved;
-- these updates affect configuration rows only.
update public.umsa_committees as committee
set color = palette.color
from (values
  ('SCOME', '#101175'),
  ('SCOPH', '#F67C3D'),
  ('SCORA', '#BD222A'),
  ('SCORP', '#5F903F'),
  ('SCOR', '#1EC9E7'),
  ('PR', '#FF6B57'),
  ('SPARKS', '#714DFF'),
  ('CAPACITY', '#1E9E6B'),
  ('PUB', '#0B1C30')
) as palette(name, color)
where upper(committee.name) = palette.name;
