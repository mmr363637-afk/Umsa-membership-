import type { Profile, Role } from './types';

export type Permission =
  | 'members.view'
  | 'members.manage'
  | 'activities.view'
  | 'activities.manage'
  | 'activities.photos.manage'
  | 'evaluations.manage'
  | 'certificates.view'
  | 'certificates.issue'
  | 'templates.manage'
  | 'cards.view'
  | 'cards.issue'
  | 'committees.manage'
  | 'users.manage'
  | 'settings.manage'
  | 'backup.manage'
  | 'messages.view'
  | 'messages.send';

const MATRIX: Record<Role, Permission[]> = {
  super_admin: [
    'members.view', 'members.manage', 'activities.view', 'activities.manage', 'activities.photos.manage', 'evaluations.manage',
    'certificates.view', 'certificates.issue', 'templates.manage',
    'cards.view', 'cards.issue', 'committees.manage', 'users.manage', 'settings.manage', 'backup.manage',
    'messages.view', 'messages.send',
  ],
  secretary: [
    'members.view', 'members.manage', 'activities.view', 'activities.manage', 'activities.photos.manage', 'evaluations.manage',
    'certificates.view', 'certificates.issue', 'templates.manage',
    'cards.view', 'cards.issue', 'committees.manage', 'messages.view', 'messages.send',
  ],
  committee_head: [
    'members.view', 'members.manage', 'activities.view', 'activities.manage', 'activities.photos.manage', 'evaluations.manage',
    'certificates.view', 'certificates.issue', 'cards.view', 'cards.issue', 'messages.view', 'messages.send',
  ],
  pr: [
    'members.view', 'activities.view', 'activities.photos.manage', 'certificates.view', 'certificates.issue',
    'templates.manage', 'cards.view', 'messages.view', 'messages.send',
  ],
  member: ['members.view', 'activities.view', 'certificates.view', 'cards.view', 'messages.view', 'messages.send'],
};

export function can(profile: Profile | null, perm: Permission): boolean {
  if (!profile) return false;
  return MATRIX[profile.role]?.includes(perm) ?? false;
}

type CommitteeMembership = {
  committee_id?: string | null;
  committee_ids?: string[] | null;
};

/**
 * Read both the new multi-committee value and the legacy single value. The
 * latter is deliberately retained as a fallback for old local/remote rows.
 */
export function committeeIdsOf(value: CommitteeMembership | null | undefined): string[] {
  if (!value) return [];
  const ids = Array.isArray(value.committee_ids)
    ? value.committee_ids.filter((id): id is string => typeof id === 'string' && id.length > 0)
    : [];
  if (value.committee_id && !ids.includes(value.committee_id)) ids.push(value.committee_id);
  return [...new Set(ids)];
}

/** A committee head can act in any committee to which their profile belongs. */
export function sharesProfileCommittee(
  profile: Profile | null,
  target: CommitteeMembership | null | undefined,
): boolean {
  const profileIds = committeeIdsOf(profile);
  return profileIds.length > 0 && committeeIdsOf(target).some((id) => profileIds.includes(id));
}

/** Self-service is tied to the active profile's member link, not its job title. */
export function isOwnMemberProfile(profile: Profile | null, memberId: string): boolean {
  return Boolean(profile?.is_active && profile.member_id === memberId);
}

/** Committee heads can mutate only activities in one of their committees. */
export function canManageActivity(
  profile: Profile | null,
  activity: CommitteeMembership,
): boolean {
  if (!can(profile, 'activities.manage')) return false;
  if (profile?.role === 'committee_head') return sharesProfileCommittee(profile, activity);
  return true;
}

export function canManageActivityPhotos(
  profile: Profile | null,
  activity: CommitteeMembership,
): boolean {
  if (!can(profile, 'activities.photos.manage')) return false;
  if (profile?.role === 'committee_head') return sharesProfileCommittee(profile, activity);
  return true;
}

/** Only managers, secretaries and heads of the activity's committee may score. */
export function canManageEvaluation(
  profile: Profile | null,
  activity: CommitteeMembership,
): boolean {
  if (!can(profile, 'evaluations.manage')) return false;
  if (profile?.role === 'committee_head') return sharesProfileCommittee(profile, activity);
  return true;
}

export function canManageMember(
  profile: Profile | null,
  member: CommitteeMembership,
): boolean {
  if (!can(profile, 'members.manage')) return false;
  if (profile?.role === 'committee_head') return sharesProfileCommittee(profile, member);
  return true;
}

export function canManageCertificate(
  profile: Profile | null,
  activity: CommitteeMembership | null,
): boolean {
  if (!can(profile, 'certificates.issue')) return false;
  if (profile?.role === 'committee_head') return sharesProfileCommittee(profile, activity);
  return true;
}

export function canViewMember(
  profile: Profile | null,
  member: CommitteeMembership & { id: string },
): boolean {
  if (!profile) return false;
  if (isOwnMemberProfile(profile, member.id)) return true;
  // The member directory is read-only for ordinary members. Do not confuse
  // this read permission with members.manage, which remains false for them.
  if (profile.role === 'committee_head') return sharesProfileCommittee(profile, member);
  return can(profile, 'members.view');
}
