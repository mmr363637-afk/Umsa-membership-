import type { Profile, Role } from './types';

export type Permission =
  | 'members.view'
  | 'members.manage'
  | 'activities.view'
  | 'activities.manage'
  | 'activities.photos.manage'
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
    'members.view', 'members.manage', 'activities.view', 'activities.manage', 'activities.photos.manage',
    'certificates.view', 'certificates.issue', 'templates.manage',
    'cards.view', 'cards.issue', 'committees.manage', 'users.manage', 'settings.manage', 'backup.manage',
    'messages.view', 'messages.send',
  ],
  secretary: [
    'members.view', 'members.manage', 'activities.view', 'activities.manage', 'activities.photos.manage',
    'certificates.view', 'certificates.issue', 'templates.manage',
    'cards.view', 'cards.issue', 'committees.manage', 'messages.view', 'messages.send',
  ],
  committee_head: [
    'members.view', 'members.manage', 'activities.view', 'activities.manage', 'activities.photos.manage',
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

/** Normal members may only open their own linked member profile. */
/** Committee heads can mutate only records in their own committee. */
export function canManageActivity(
  profile: Profile | null,
  activity: { committee_id: string | null },
): boolean {
  if (!can(profile, 'activities.manage')) return false;
  if (profile?.role === 'committee_head') {
    return Boolean(profile.committee_id) && activity.committee_id === profile.committee_id;
  }
  return true;
}

export function canManageActivityPhotos(
  profile: Profile | null,
  activity: { committee_id: string | null },
): boolean {
  if (!can(profile, 'activities.photos.manage')) return false;
  if (profile?.role === 'committee_head') {
    return Boolean(profile.committee_id) && activity.committee_id === profile.committee_id;
  }
  return true;
}

export function canManageMember(
  profile: Profile | null,
  member: { committee_id: string | null },
): boolean {
  if (!can(profile, 'members.manage')) return false;
  if (profile?.role === 'committee_head') {
    return Boolean(profile.committee_id) && member.committee_id === profile.committee_id;
  }
  return true;
}

export function canManageCertificate(
  profile: Profile | null,
  activity: { committee_id: string | null } | null,
): boolean {
  if (!can(profile, 'certificates.issue')) return false;
  if (profile?.role === 'committee_head') {
    return Boolean(profile.committee_id) && activity?.committee_id === profile.committee_id;
  }
  return true;
}

export function canViewMember(
  profile: Profile | null,
  member: { id: string; committee_id: string | null },
): boolean {
  if (!profile) return false;
  if (profile.role === 'member') return profile.member_id === member.id;
  if (profile.role === 'committee_head') {
    return Boolean(profile.committee_id) && member.committee_id === profile.committee_id;
  }
  return can(profile, 'members.view');
}
