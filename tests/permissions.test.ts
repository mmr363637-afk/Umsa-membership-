import { describe, expect, it } from 'vitest';
import { canManageActivity, canManageActivityPhotos, canManageCertificate, canManageEvaluation, canManageMember, canViewMember, committeeIdsOf, isOwnMemberProfile, sharesProfileCommittee } from '../src/lib/permissions';
import type { Profile } from '../src/lib/types';

function profile(role: Profile['role'], committee_id: string | null = 'committee-a', member_id: string | null = null): Profile {
  return {
    id: 'auth-user', email: 'user@example.com', full_name: 'کاربر آزمایشی', role,
    committee_id, member_id, is_active: true, created_at: '2026-01-01T00:00:00Z',
  };
}

describe('role scope', () => {
  it('limits committee heads to their own committee', () => {
    const head = profile('committee_head', 'committee-a');
    expect(canManageActivity(head, { committee_id: 'committee-a' })).toBe(true);
    expect(canManageActivity(head, { committee_id: 'committee-b' })).toBe(false);
    expect(canManageActivity(head, { committee_id: null })).toBe(false);
    expect(canManageMember(head, { committee_id: 'committee-a' })).toBe(true);
    expect(canManageMember(head, { committee_id: 'committee-b' })).toBe(false);
    expect(canManageActivity(profile('committee_head', null), { committee_id: null })).toBe(false);
  });

  it('allows managers and PR to manage certificates but not ordinary members', () => {
    const activity = { committee_id: 'committee-a' };
    expect(canManageCertificate(profile('super_admin', null), activity)).toBe(true);
    expect(canManageCertificate(profile('secretary', null), activity)).toBe(true);
    expect(canManageCertificate(profile('pr', 'committee-b'), activity)).toBe(true);
    expect(canManageCertificate(profile('member', 'committee-a'), activity)).toBe(false);
    expect(canManageCertificate(profile('committee_head', 'committee-a'), activity)).toBe(true);
    expect(canManageCertificate(profile('committee_head', 'committee-b'), activity)).toBe(false);
  });

  it('allows PR and managers to manage held-activity photos without full activity management', () => {
    const activity = { committee_id: 'committee-b' };
    const pr = profile('pr', 'committee-a');
    expect(canManageActivityPhotos(pr, activity)).toBe(true);
    expect(canManageActivity(pr, activity)).toBe(false);
    expect(canManageActivityPhotos(profile('member', 'committee-b'), activity)).toBe(false);
    expect(canManageActivityPhotos(profile('committee_head', 'committee-b'), activity)).toBe(true);
    expect(canManageActivityPhotos(profile('committee_head', 'committee-a'), activity)).toBe(false);
  });

  it('limits evaluation writes to managers and the relevant committee head', () => {
    const activity = { committee_id: 'committee-a' };
    expect(canManageEvaluation(profile('super_admin', null), activity)).toBe(true);
    expect(canManageEvaluation(profile('secretary', null), activity)).toBe(true);
    expect(canManageEvaluation(profile('committee_head', 'committee-a'), activity)).toBe(true);
    expect(canManageEvaluation(profile('committee_head', 'committee-b'), activity)).toBe(false);
    expect(canManageEvaluation(profile('pr', 'committee-a'), activity)).toBe(false);
    expect(canManageEvaluation(profile('member', 'committee-a'), activity)).toBe(false);
  });

  it('allows ordinary members to read the directory without granting management', () => {
    const member = profile('member', 'committee-a', 'member-a');
    expect(canViewMember(member, { id: 'member-a', committee_id: 'committee-a' })).toBe(true);
    expect(canViewMember(member, { id: 'member-b', committee_id: 'committee-a' })).toBe(true);
    expect(canManageMember(member, { id: 'member-b', committee_id: 'committee-a' })).toBe(false);
  });

  it('supports multiple committees and keeps legacy rows readable', () => {
    const head = { ...profile('committee_head', 'committee-a'), committee_ids: ['committee-a', 'committee-b'] };
    const member = { committee_id: 'committee-c', committee_ids: ['committee-b', 'committee-c'] };
    expect(sharesProfileCommittee(head, member)).toBe(true);
    expect(canManageMember(head, member)).toBe(true);
    expect(committeeIdsOf({ committee_id: 'legacy-committee' })).toEqual(['legacy-committee']);
    expect(committeeIdsOf(member)).toEqual(['committee-b', 'committee-c']);
  });

  it('keeps self-service tied to the member link after a role change', () => {
    const linked = profile('committee_head', null, 'member-a');
    expect(isOwnMemberProfile(linked, 'member-a')).toBe(true);
    expect(canViewMember(linked, { id: 'member-a', committee_id: null })).toBe(true);
    expect(canManageMember(linked, { committee_id: null })).toBe(false);
    expect(isOwnMemberProfile({ ...linked, is_active: false }, 'member-a')).toBe(false);
    expect(isOwnMemberProfile(linked, 'member-b')).toBe(false);
  });
});
