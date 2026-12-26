import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addActivityPerson,
  createCardRequest,
  deleteCommittee,
  getActivityEvaluation,
  getAllState,
  getCardByCode,
  getMemberCard,
  issueCard,
  listCards,
  listCardRequests,
  reviewCardRequest,
  saveEvaluationCriteria,
  saveEvaluationScores,
  seedDemoData,
  signIn,
  signOut,
  signUp,
  updateMember,
  updateOwnMember,
  verifyMembershipPublic,
} from '../src/lib/db';
import { committeeIdsOf } from '../src/lib/permissions';
import { loadLocalState, updateLocalState } from '../src/lib/localDb';

class MemoryStorage {
  private values = new Map<string, string>();
  get length() { return this.values.size; }
  clear() { this.values.clear(); }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  getItem(key: string) { return this.values.get(key) ?? null; }
  removeItem(key: string) { this.values.delete(key); }
  setItem(key: string, value: string) { this.values.set(key, String(value)); }
}

const storage = new MemoryStorage();
vi.stubGlobal('localStorage', storage);

beforeEach(() => {
  storage.clear();
});

describe('follow-up membership, names, and evaluations', () => {
  it('stores editable English names during registration and self-editing', async () => {
    await seedDemoData();
    const session = await signUp(
      'english.user@umsa.ir', 'newpass', 'کاربر جدید', '1400999998', 'New User',
    );
    let member = loadLocalState().members.find((item) => item.id === session.profile.member_id);
    expect(member).toMatchObject({ first_name_en: 'New', last_name_en: 'User' });

    await signOut();
    await signIn('member@umsa.ir', 'member123');
    const own = loadLocalState().profiles.find((profile) => profile.email === 'member@umsa.ir')!;
    await updateOwnMember(own.member_id!, { first_name_en: 'Monireh', last_name_en: 'Khodai' });
    member = loadLocalState().members.find((item) => item.id === own.member_id);
    expect(member).toMatchObject({ first_name_en: 'Monireh', last_name_en: 'Khodai' });

    await signOut();
    const latinSession = await signUp('latin.user@umsa.ir', 'newpass', 'Latin Person', '1400999999');
    member = loadLocalState().members.find((item) => item.id === latinSession.profile.member_id);
    expect(member).toMatchObject({ first_name_en: 'Latin', last_name_en: 'Person' });
  });

  it('issues independent cards for each committee and only reuses the same section', async () => {
    await seedDemoData();
    await signIn('admin@umsa.ir', 'admin123');
    const state = loadLocalState();
    const member = state.members[1];
    const [firstSection, secondSection] = committeeIdsOf(member);
    expect(secondSection).toBeTruthy();
    updateLocalState((current) => {
      current.cards = current.cards.filter((card) => card.member_id !== member.id);
    });

    const first = await issueCard(member.id, '2027-01-01', firstSection);
    const second = await issueCard(member.id, '2027-02-01', secondSection);
    expect(first.committee_id).toBe(firstSection);
    expect(second.committee_id).toBe(secondSection);
    expect(first.code).not.toBe(second.code);
    expect((await listCards()).filter((card) => card.member_id === member.id && card.status === 'active')).toHaveLength(2);

    const updated = await issueCard(member.id, '2028-01-01', firstSection);
    expect(updated.id).toBe(first.id);
    expect(updated.expiry_date).toBe('2028-01-01');
    expect((await listCards()).filter((card) => card.member_id === member.id && card.status === 'active')).toHaveLength(2);
    const firstVerification = await verifyMembershipPublic(first.code);
    const secondVerification = await verifyMembershipPublic(second.code);
    expect(firstVerification?.committee_name).toBe(`${state.committees.find((committee) => committee.id === firstSection)?.name} — ${state.committees.find((committee) => committee.id === firstSection)?.name_fa}`);
    expect(secondVerification?.committee_name).toBe(`${state.committees.find((committee) => committee.id === secondSection)?.name} — ${state.committees.find((committee) => committee.id === secondSection)?.name_fa}`);
    await expect(issueCard(member.id, '2027-01-01', state.committees[8].id)).rejects.toThrow('متصل');
  });

  it('allows a self-service request for another section without hiding an existing card', async () => {
    await seedDemoData();
    await signIn('member@umsa.ir', 'member123');
    const state = loadLocalState();
    const profile = state.profiles.find((item) => item.email === 'member@umsa.ir')!;
    const member = state.members.find((item) => item.id === profile.member_id)!;
    const sections = committeeIdsOf(member);
    const activeCard = state.cards.find((card) => card.member_id === member.id && card.status === 'active')!;
    const otherSection = sections.find((section) => section !== activeCard.committee_id)!;
    expect(otherSection).toBeTruthy();

    const request = await createCardRequest({
      member_id: member.id, committee_id: otherSection, note: 'درخواست کارت بخش دوم',
    });
    expect(request.committee_id).toBe(otherSection);
    await expect(createCardRequest({
      member_id: member.id, committee_id: otherSection, note: 'تکراری',
    })).rejects.toThrow('قبلاً');
    await expect(createCardRequest({
      member_id: member.id, committee_id: activeCard.committee_id, note: 'بخش فعال',
    })).rejects.toThrow('کارت فعال');
  });

  it('limits activity scoring to attendees and aggregates career totals without dropping anyone', async () => {
    await seedDemoData();
    await signIn('admin@umsa.ir', 'admin123');
    const state = loadLocalState();
    const [firstActivity, secondActivity] = state.activities;
    const firstMember = state.members[0];
    const ownMember = state.members[1];
    const formerlyAbsentMember = state.members[2];
    const criterion = { name: 'حضور و مشارکت', max_score: 10, kind: 'standard' as const, sort_order: 0 };
    await saveEvaluationCriteria(firstActivity.id, [criterion]);
    await saveEvaluationCriteria(secondActivity.id, [criterion]);
    const firstCriterion = (await getActivityEvaluation(firstActivity.id)).criteria[0];
    const secondCriterion = (await getActivityEvaluation(secondActivity.id)).criteria[0];

    let view = await getActivityEvaluation(firstActivity.id);
    expect(view.members.map((member) => member.id)).toEqual(
      expect.arrayContaining([firstMember.id, ownMember.id]),
    );
    expect(view.members.some((member) => member.id === formerlyAbsentMember.id)).toBe(false);
    await expect(saveEvaluationScores(firstActivity.id, [
      { criterion_id: firstCriterion.id, member_id: formerlyAbsentMember.id, score: 5 },
    ])).rejects.toThrow('حاضر');

    await saveEvaluationScores(firstActivity.id, [
      { criterion_id: firstCriterion.id, member_id: firstMember.id, score: 9 },
      { criterion_id: firstCriterion.id, member_id: ownMember.id, score: 7 },
    ]);
    await saveEvaluationScores(secondActivity.id, [
      { criterion_id: secondCriterion.id, member_id: firstMember.id, score: 8 },
    ]);
    view = await getActivityEvaluation(firstActivity.id);
    expect(view.overall_top10[0]).toMatchObject({
      member_id: firstMember.id, total_score: 17, activity_count: 2, rank: 1,
    });
    expect(view.own_all_time_total).toBe(17);
    expect(view.own_activity_totals).toHaveLength(2);

    // The explicitly included evaluator remains an evaluated person, not an
    // excluded administrator or a special-case omission.
    await updateMember(formerlyAbsentMember.id, { first_name: 'روژینا', last_name: 'پیروزمند' });
    await addActivityPerson({
      activity_id: firstActivity.id,
      member_id: formerlyAbsentMember.id,
      person_name: 'روژینا پیروزمند',
      person_type: 'participant',
      role_note: '',
      attended: true,
    });
    await saveEvaluationScores(firstActivity.id, [
      { criterion_id: firstCriterion.id, member_id: formerlyAbsentMember.id, score: 6 },
    ]);
    view = await getActivityEvaluation(firstActivity.id);
    expect(view.members.some((member) => member.name === 'روژینا پیروزمند')).toBe(true);
    expect(view.top10.some((entry) => entry.member_id === formerlyAbsentMember.id && entry.total_score === 6)).toBe(true);

    await signOut();
    await signIn('member@umsa.ir', 'member123');
    const memberView = await getActivityEvaluation(firstActivity.id);
    expect(memberView.own_all_time_total).toBe(7);
    expect(memberView.overall_top10[0].member_id).toBe(firstMember.id);
    expect(memberView.scores.every((score) => score.member_id === ownMember.id)).toBe(true);
  });

  it('hides and rejects review of a request outside a committee head\'s section', async () => {
    await seedDemoData();
    const state = loadLocalState();
    const headLogin = state.profiles.find((profile) => profile.email === 'member@umsa.ir')!;
    const headMember = state.members.find((member) => member.id === headLogin.member_id)!;
    const target = state.members[2];
    const [headSection, otherSection] = committeeIdsOf(headMember);
    const visibleRequest = {
      id: 'request-visible-section', member_id: target.id, committee_id: headSection,
      status: 'pending' as const, note: '', reviewed_by: null, reviewed_at: null,
      created_at: new Date().toISOString(),
    };
    const otherRequest = {
      ...visibleRequest, id: 'request-other-section', committee_id: otherSection,
    };
    updateLocalState((current) => {
      const profile = current.profiles.find((item) => item.id === headLogin.id)!;
      profile.role = 'committee_head';
      profile.committee_id = headSection;
      profile.committee_ids = [headSection];
      const member = current.members.find((item) => item.id === target.id)!;
      member.committee_id = headSection;
      member.committee_ids = [headSection, otherSection];
      current.card_requests.push(visibleRequest, otherRequest);
    });

    await signIn('member@umsa.ir', 'member123');
    const visible = await listCardRequests();
    expect(visible.some((request) => request.id === visibleRequest.id)).toBe(true);
    expect(visible.some((request) => request.id === otherRequest.id)).toBe(false);
    await expect(reviewCardRequest(otherRequest.id, 'approved')).rejects.toThrow('دسترسی');
    await reviewCardRequest(visibleRequest.id, 'approved');
    expect(loadLocalState().card_requests.find((request) => request.id === visibleRequest.id)?.status).toBe('approved');
  });

  it('upgrades only legacy built-in local certificate recipient blocks', async () => {
    await seedDemoData();
    updateLocalState((current) => {
      const template = current.templates[0]!;
      const recipient = template.layout.blocks.find((block) => block.text === '{{full_name_en}}')!;
      Object.assign(recipient, {
        text: '{{full_name}}', x: 7, y: 37.5, width: 65, font_size: 112, align: 'left',
      });
      const previousEnglishRecipient = current.templates[1]!.layout.blocks
        .find((block) => block.text === '{{full_name_en}}')!;
      Object.assign(previousEnglishRecipient, {
        x: 3.3, y: 43.5, width: 84, font_size: 96, align: 'center', line_height: 1.25,
      });
      current.templates.push({
        ...template, id: 'custom-legacy-template', name: 'Custom legacy', is_default: false,
      });
    });
    const loaded = loadLocalState();
    expect(loaded.templates[0]!.layout.blocks.find((block) => block.text === '{{full_name_en}}')).toMatchObject({
      x: 3.3, y: 45, width: 84, font_size: 84, align: 'center',
    });
    expect(loaded.templates[1]!.layout.blocks.find((block) => block.text === '{{full_name_en}}')).toMatchObject({
      x: 3.3, y: 45, width: 84, font_size: 84, align: 'center',
    });
    expect(loaded.templates.find((template) => template.id === 'custom-legacy-template')!.layout.blocks
      .some((block) => block.text === '{{full_name}}')).toBe(true);
  });

  it('upgrades legacy committee names and English descriptions without changing custom sections', async () => {
    await seedDemoData();
    updateLocalState((current) => {
      const scora = current.committees.find((committee) => committee.name === 'SCORA')!;
      const scorp = current.committees.find((committee) => committee.name === 'SCORP')!;
      const scor = current.committees.find((committee) => committee.name === 'SCOR')!;
      // SCORA already has the corrected Persian label but a stale English
      // description; the other two rows exercise the original legacy state.
      Object.assign(scora, {
        name_fa: 'سلامت جنسی',
        description: 'کمیته حقوق بشر و صلح (Standing Committee on Human Rights and Peace)',
      });
      Object.assign(scorp, {
        name_fa: 'پژوهش',
        description: 'کمیته پژوهش (Standing Committee on Research Exchange)',
      });
      Object.assign(scor, {
        name_fa: 'سلامت جنسی و باروری',
        description: 'کمیته سلامت جنسی و باروری (Standing Committee on Sexual and Reproductive Health)',
      });
      current.committees.push({
        ...scora, id: 'custom-committee', name: 'CUSTOM', name_fa: 'نام سفارشی', description: 'توضیح سفارشی',
      });
    });

    const loaded = loadLocalState();
    expect(loaded.committees.find((committee) => committee.name === 'SCORA')).toMatchObject({
      name_fa: 'سلامت جنسی',
      description: 'کمیته سلامت جنسی (Standing Committee on Sexual and Reproductive Health)',
    });
    expect(loaded.committees.find((committee) => committee.name === 'SCORP')).toMatchObject({
      name_fa: 'صلح',
      description: 'کمیته صلح (Standing Committee on Human Rights and Peace)',
    });
    expect(loaded.committees.find((committee) => committee.name === 'SCOR')).toMatchObject({
      name_fa: 'پژوهش',
      description: 'کمیته پژوهش (Standing Committee on Research Exchange)',
    });
    expect(loaded.committees.find((committee) => committee.id === 'custom-committee')).toMatchObject({
      name_fa: 'نام سفارشی', description: 'توضیح سفارشی',
    });
  });

  it('keeps internal card lookups scoped while public QR verification stays available', async () => {
    await seedDemoData();
    await signOut();
    const state = loadLocalState();
    const card = state.cards[0]!;
    expect(await getCardByCode(card.code)).toBeNull();
    expect(await getMemberCard(card.member_id)).toBeNull();
    expect((await getAllState()).cards).toEqual([]);
    expect((await getAllState()).card_requests).toEqual([]);
    expect((await verifyMembershipPublic(card.code))?.code).toBe(card.code);

    await signIn('admin@umsa.ir', 'admin123');
    expect((await getCardByCode(card.code))?.id).toBe(card.id);
    expect((await getMemberCard(card.member_id, card.committee_id ?? null))?.id).toBe(card.id);
  });

  it('retires section cards and pending requests instead of creating duplicate general cards', async () => {
    await seedDemoData();
    const state = loadLocalState();
    const committee = state.committees[0];
    const card = state.cards.find((item) => item.committee_id === committee.id && item.status === 'active')!;
    updateLocalState((current) => {
      current.cards.push({
        ...card, id: 'legacy-general-card', committee_id: null, code: 'CARD-LEGACY-GENERAL',
      });
      current.card_requests.push({
        id: 'request-delete-section', member_id: card.member_id, committee_id: committee.id,
        status: 'pending', note: '', reviewed_by: null, reviewed_at: null,
        created_at: new Date().toISOString(),
      });
    });

    await deleteCommittee(committee.id);
    const after = loadLocalState();
    expect(after.cards.find((item) => item.id === card.id)).toMatchObject({ status: 'revoked', committee_id: null });
    expect(after.cards.find((item) => item.id === 'legacy-general-card')).toMatchObject({ status: 'active', committee_id: null });
    expect(after.card_requests.find((item) => item.id === 'request-delete-section')).toMatchObject({
      status: 'rejected', committee_id: null,
    });
    expect(after.card_requests.find((item) => item.id === 'request-delete-section')?.reviewed_at).toBeTruthy();
  });
});
