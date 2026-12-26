import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getActivityEvaluation, getAllState, saveEvaluationCriteria, saveEvaluationScores, seedDemoData, signIn, signOut,
} from '../src/lib/db';
import { pdfEvaluationTemplateInput } from '../src/lib/evaluations';
import { loadLocalState } from '../src/lib/localDb';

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

describe('activity evaluations', () => {
  it('uses the PDF as an editable template with 16 ordinary rows and one bonus row', async () => {
    const template = pdfEvaluationTemplateInput();
    expect(template).toHaveLength(17);
    expect(template.filter((row) => row.kind === 'bonus')).toHaveLength(1);
    expect(template.filter((row) => row.kind !== 'bonus').every((row) => row.max_score === 10)).toBe(true);
    expect(template.at(-1)?.max_score).toBe(5);

    await seedDemoData();
    await signIn('admin@umsa.ir', 'admin123');
    const activity = loadLocalState().activities[0];
    await saveEvaluationCriteria(activity.id, template);
    const view = await getActivityEvaluation(activity.id);
    expect(view.criteria).toHaveLength(17);
    expect(view.max_total).toBe(165);
    expect(view.can_manage).toBe(true);
  });

  it('stores member-activity cells, enforces caps, and exposes only own detail plus Top 10 to members', async () => {
    await seedDemoData();
    await signIn('admin@umsa.ir', 'admin123');
    const state = loadLocalState();
    const activity = state.activities[0];
    const firstMember = state.members[0];
    const ownMember = state.members[1];
    await saveEvaluationCriteria(activity.id, pdfEvaluationTemplateInput());
    let view = await getActivityEvaluation(activity.id);
    const ordinary = view.criteria[0];
    const bonus = view.criteria.at(-1)!;
    await saveEvaluationScores(activity.id, [
      { criterion_id: ordinary.id, member_id: firstMember.id, score: 9, note: 'حضور منظم' },
      { criterion_id: bonus.id, member_id: firstMember.id, score: 5, note: 'امتیاز مازاد' },
      { criterion_id: ordinary.id, member_id: ownMember.id, score: 7 },
    ]);
    await expect(saveEvaluationScores(activity.id, [
      { criterion_id: ordinary.id, member_id: firstMember.id, score: 11 },
    ])).rejects.toThrow('صفر');

    view = await getActivityEvaluation(activity.id);
    expect(view.top10[0]).toMatchObject({ member_id: firstMember.id, total_score: 14, rank: 1 });
    expect(view.scores.find((score) => score.member_id === firstMember.id && score.criterion_id === ordinary.id)?.note)
      .toBe('حضور منظم');

    await signOut();
    await signIn('member@umsa.ir', 'member123');
    const memberView = await getActivityEvaluation(activity.id);
    expect(memberView.can_manage).toBe(false);
    expect(memberView.scores.length).toBeGreaterThan(0);
    expect(memberView.scores.every((score) => score.member_id === ownMember.id)).toBe(true);
    expect(memberView.top10.some((entry) => entry.member_id === firstMember.id)).toBe(true);
    expect(memberView.own_total).toBe(7);
    const allState = await getAllState();
    expect(allState.evaluation_criteria).toHaveLength(0);
    expect(allState.evaluation_scores.length).toBeGreaterThan(0);
    expect(allState.evaluation_scores.every((score) => score.member_id === ownMember.id)).toBe(true);
    await expect(saveEvaluationScores(activity.id, [
      { criterion_id: ordinary.id, member_id: ownMember.id, score: 8 },
    ])).rejects.toThrow('اجازه');
  });

  it('keeps retained criterion IDs and removes scores with removed criteria', async () => {
    await seedDemoData();
    await signIn('admin@umsa.ir', 'admin123');
    const state = loadLocalState();
    const activity = state.activities[0];
    const member = state.members[0];
    await saveEvaluationCriteria(activity.id, pdfEvaluationTemplateInput());
    let view = await getActivityEvaluation(activity.id);
    const [removed, retained] = view.criteria;
    await saveEvaluationScores(activity.id, [
      { criterion_id: removed.id, member_id: member.id, score: 8 },
      { criterion_id: retained.id, member_id: member.id, score: 6 },
    ]);
    await saveEvaluationCriteria(activity.id, view.criteria.slice(1).map((criterion) => ({
      id: criterion.id, name: criterion.name, max_score: Number(criterion.max_score),
      kind: criterion.kind, sort_order: criterion.sort_order,
    })));
    view = await getActivityEvaluation(activity.id);
    expect(view.criteria.some((criterion) => criterion.id === removed.id)).toBe(false);
    expect(loadLocalState().evaluation_scores.some((score) => score.criterion_id === removed.id)).toBe(false);
    expect(loadLocalState().evaluation_scores.some((score) => score.criterion_id === retained.id)).toBe(true);
  });
});
