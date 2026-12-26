import { useEffect, useMemo, useState } from 'react';
import { FileText, Pencil, Plus, Save, Trash2, Trophy } from 'lucide-react';
import {
  Badge, Button, Card, CardHeader, ConfirmDialog, EmptyState, Field, Input, Modal,
  Select, Spinner, Textarea, toast,
} from './ui';
import {
  getActivityEvaluation, saveEvaluationCriteria, saveEvaluationScores,
} from '../lib/db';
import { formatScore, pdfEvaluationTemplateInput } from '../lib/evaluations';
import type {
  Activity, ActivityEvaluation, EvaluationCriterionInput, EvaluationCriterionKind,
  EvaluationScoreInput,
} from '../lib/types';
import { EVALUATION_KIND_LABELS } from '../lib/types';
import { toFaDigits } from '../lib/utils';

type CellDraft = { score: string; note: string };

const cellKey = (criterionId: string, memberId: string) => `${criterionId}:${memberId}`;

export default function ActivityEvaluation({ activity }: { activity: Activity }) {
  const [evaluation, setEvaluation] = useState<ActivityEvaluation | null>(null);
  const [loading, setLoading] = useState(true);
  const [criteriaOpen, setCriteriaOpen] = useState(false);
  const [criteriaDraft, setCriteriaDraft] = useState<EvaluationCriterionInput[]>([]);
  const [cells, setCells] = useState<Record<string, CellDraft>>({});
  const [criteriaSaving, setCriteriaSaving] = useState(false);
  const [scoresSaving, setScoresSaving] = useState(false);
  const [confirmCriteria, setConfirmCriteria] = useState(false);

  const applyEvaluation = (data: ActivityEvaluation) => {
    setEvaluation(data);
    setCriteriaDraft(data.criteria.map((criterion) => ({
      id: criterion.id,
      name: criterion.name,
      max_score: Number(criterion.max_score),
      kind: criterion.kind,
      sort_order: criterion.sort_order,
    })));
    const nextCells: Record<string, CellDraft> = {};
    for (const score of data.scores) {
      nextCells[cellKey(score.criterion_id, score.member_id)] = {
        score: String(score.score), note: score.note ?? '',
      };
    }
    setCells(nextCells);
  };

  const load = async () => {
    setLoading(true);
    try {
      applyEvaluation(await getActivityEvaluation(activity.id));
    } catch (error) {
      toast(error instanceof Error ? error.message : 'خطا در بارگذاری ارزیابی', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setEvaluation(null);
    void load();
  }, [activity.id]);

  const criteriaById = useMemo(() => {
    const result = new Map<string, EvaluationCriterionInput>();
    (evaluation?.criteria ?? []).forEach((criterion) => result.set(criterion.id, criterion));
    return result;
  }, [evaluation]);

  const openCriteriaEditor = () => {
    setCriteriaDraft((evaluation?.criteria ?? []).map((criterion, index) => ({
      id: criterion.id,
      name: criterion.name,
      max_score: Number(criterion.max_score),
      kind: criterion.kind,
      sort_order: criterion.sort_order ?? index,
    })));
    setCriteriaOpen(true);
  };

  const loadPdfTemplate = () => {
    setCriteriaDraft(pdfEvaluationTemplateInput());
    setCriteriaOpen(true);
  };

  const updateCriterion = (index: number, patch: Partial<EvaluationCriterionInput>) => {
    setCriteriaDraft((current) => current.map((criterion, i) => i === index ? { ...criterion, ...patch } : criterion));
  };

  const saveCriteriaNow = async () => {
    if (!evaluation) return;
    setCriteriaSaving(true);
    try {
      const cleaned = criteriaDraft.map((criterion, index) => ({
        ...criterion,
        name: criterion.name.trim(),
        max_score: Number(criterion.max_score),
        sort_order: criterion.sort_order ?? index,
      }));
      if (cleaned.some((criterion) => !criterion.name || !Number.isFinite(criterion.max_score)
        || criterion.max_score < 0 || criterion.max_score > 100000)) {
        throw new Error('نام و سقف معتبر برای هر معیار وارد کنید.');
      }
      await saveEvaluationCriteria(activity.id, cleaned);
      setCriteriaOpen(false);
      setConfirmCriteria(false);
      toast('معیارهای ارزیابی ذخیره شد');
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'خطا در ذخیره معیارها', 'error');
    } finally {
      setCriteriaSaving(false);
    }
  };

  const requestCriteriaSave = () => {
    if (!criteriaDraft.every((criterion) => criterion.name.trim() && Number(criterion.max_score) >= 0)) {
      toast('برای همه معیارها نام و سقف معتبر وارد کنید.', 'error');
      return;
    }
    setConfirmCriteria(true);
  };

  const saveScores = async () => {
    if (!evaluation?.can_manage) return;
    const inputs: EvaluationScoreInput[] = [];
    for (const criterion of evaluation.criteria) {
      for (const member of evaluation.members) {
        const draft = cells[cellKey(criterion.id, member.id)] ?? { score: '', note: '' };
        const raw = draft.score.trim();
        const score = raw === '' ? null : Number(raw);
        if (score !== null && (!Number.isFinite(score) || score < 0 || score > Number(criterion.max_score))) {
          toast(`امتیاز ${criterion.name} باید بین صفر و ${formatScore(Number(criterion.max_score))} باشد.`, 'error');
          return;
        }
        inputs.push({ criterion_id: criterion.id, member_id: member.id, score, note: draft.note.trim() });
      }
    }
    setScoresSaving(true);
    try {
      await saveEvaluationScores(activity.id, inputs);
      toast('امتیازات اعضا ذخیره شد');
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'خطا در ذخیره امتیازات', 'error');
    } finally {
      setScoresSaving(false);
    }
  };

  if (loading) return <div className="flex justify-center py-10"><Spinner /></div>;
  if (!evaluation) {
    return <Card className="p-6"><EmptyState title="ارزیابی در دسترس نیست" description="امکان دارد دسترسی شما به این فعالیت محدود باشد." /></Card>;
  }

  const canManage = evaluation.can_manage;
  const ownScores = evaluation.own_member
    ? evaluation.scores.filter((score) => score.member_id === evaluation.own_member?.id)
    : [];

  return (
    <Card>
      <CardHeader
        title="ارزیابی عملکرد اعضا"
        action={canManage ? (
          <div className="flex flex-wrap justify-end gap-2">
            {evaluation.criteria.length === 0 && (
              <Button size="sm" variant="secondary" onClick={loadPdfTemplate}>
                <FileText className="h-4 w-4" /> الگوی PDF
              </Button>
            )}
            <Button size="sm" variant="secondary" onClick={openCriteriaEditor}>
              <Pencil className="h-4 w-4" /> مدیریت معیارها
            </Button>
            {evaluation.criteria.length > 0 && (
              <Button size="sm" onClick={saveScores} loading={scoresSaving}>
                <Save className="h-4 w-4" /> ذخیره امتیازات
              </Button>
            )}
          </div>
        ) : undefined}
      />

      <div className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg bg-slate-50 p-4">
          <div className="text-xs text-slate-400">امتیاز شما در این برنامه</div>
          <div className="mt-1 text-2xl font-black text-umsa-navy">
            {toFaDigits(formatScore(evaluation.own_total))}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {evaluation.own_rank ? `رتبهٔ این برنامه: ${toFaDigits(evaluation.own_rank)}` : 'هنوز امتیازی ثبت نشده است'}
          </div>
        </div>
        <div className="rounded-lg bg-slate-50 p-4">
          <div className="text-xs text-slate-400">امتیاز شما در تمام دوران</div>
          <div className="mt-1 text-2xl font-black text-umsa-navy">
            {toFaDigits(formatScore(evaluation.own_all_time_total))}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {evaluation.own_all_time_rank ? `رتبهٔ کلی: ${toFaDigits(evaluation.own_all_time_rank)}` : 'جمع تمام برنامه‌ها'}
          </div>
        </div>
        <div className="rounded-lg bg-slate-50 p-4">
          <div className="text-xs text-slate-400">سقف معیارها</div>
          <div className="mt-1 text-2xl font-black text-umsa-navy">{toFaDigits(formatScore(evaluation.max_total))}</div>
          <div className="mt-1 text-xs text-slate-500">شامل امتیازات مازاد</div>
        </div>
        <div className="rounded-lg bg-slate-50 p-4">
          <div className="text-xs text-slate-400">معیارها</div>
          <div className="mt-1 text-2xl font-black text-umsa-navy">{toFaDigits(evaluation.criteria.length)}</div>
          <div className="mt-1 text-xs text-slate-500">قابل ویرایش برای هر فعالیت</div>
        </div>
      </div>

      <div className="border-t border-slate-100 p-5">
        <div className="mb-3 flex items-center gap-2">
          <Trophy className="h-5 w-5 text-amber-500" />
          <h3 className="font-bold text-slate-800">Top 10 فعالیت</h3>
        </div>
        {evaluation.top10.length === 0 ? (
          <p className="text-sm text-slate-400">هنوز امتیازی برای رتبه‌بندی ثبت نشده است.</p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
            {evaluation.top10.map((entry) => (
              <div key={entry.member_id} className="flex items-center gap-3 rounded-lg border border-slate-100 p-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-amber-50 text-xs font-black text-amber-700">
                  {toFaDigits(entry.rank)}
                </span>
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-slate-700">{entry.member_name}</div>
                  <div className="text-xs text-slate-400">{toFaDigits(formatScore(entry.total_score))} امتیاز</div>
                </div>
              </div>
            ))}
          </div>
        )}
        <p className="mt-3 text-xs leading-5 text-slate-400">رتبه‌بندی فقط اعضای با حداقل یک امتیاز ثبت‌شده را شامل می‌شود.</p>
      </div>

      <div className="border-t border-slate-100 p-5">
        <div className="mb-3 flex items-center gap-2">
          <Trophy className="h-5 w-5 text-amber-500" />
          <h3 className="font-bold text-slate-800">Top 10 همه برنامه‌ها — امتیازات تمام دوران</h3>
        </div>
        {(evaluation.overall_top10 ?? []).length === 0 ? (
          <p className="text-sm text-slate-400">هنوز امتیازی برای رتبه‌بندی کلی ثبت نشده است.</p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
            {(evaluation.overall_top10 ?? []).map((entry) => (
              <div key={entry.member_id} className="flex items-center gap-3 rounded-lg border border-amber-100 bg-amber-50/40 p-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-amber-100 text-xs font-black text-amber-700">
                  {toFaDigits(entry.rank)}
                </span>
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-slate-700">{entry.member_name}</div>
                  <div className="text-xs text-slate-500">
                    {toFaDigits(formatScore(entry.total_score))} امتیاز
                    {entry.activity_count != null && ` · ${toFaDigits(entry.activity_count)} برنامه`}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
        <p className="mt-3 text-xs leading-5 text-slate-400">جمع امتیازات هر نفر در همه فعالیت‌های امتیازده‌شده محاسبه می‌شود؛ جزئیات معیارهای دیگر اعضا نمایش داده نمی‌شود.</p>
      </div>

      {evaluation.own_activity_totals.length > 0 && (
        <div className="border-t border-slate-100 p-5">
          <h3 className="mb-3 font-bold text-slate-800">امتیازات من در تمام برنامه‌ها</h3>
          <div className="space-y-2">
            {evaluation.own_activity_totals.map((entry) => (
              <div key={entry.activity_id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-4 py-3 text-sm">
                <span className="font-medium text-slate-700">{entry.activity_title}</span>
                <Badge color="#0e8fa8">{toFaDigits(formatScore(entry.total_score))} امتیاز</Badge>
              </div>
            ))}
          </div>
        </div>
      )}

      {!canManage && (
        <div className="border-t border-slate-100 p-5">
          <h3 className="mb-3 font-bold text-slate-800">جزئیات امتیازات من</h3>
          {!evaluation.own_member ? (
            <p className="text-sm text-slate-400">حساب شما به پروندهٔ عضوی متصل نیست.</p>
          ) : ownScores.length === 0 ? (
            <p className="text-sm text-slate-400">امتیازی برای شما ثبت نشده است.</p>
          ) : (
            <div className="space-y-2">
              {ownScores.map((score) => {
                const criterion = criteriaById.get(score.criterion_id);
                return (
                  <div key={score.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-4 py-3 text-sm">
                    <div>
                      <div className="font-medium text-slate-700">{criterion?.name ?? 'معیار حذف‌شده'}</div>
                      {score.note && <div className="mt-1 text-xs text-slate-400">{score.note}</div>}
                    </div>
                    <Badge color="#0e8fa8">{toFaDigits(formatScore(Number(score.score)))} امتیاز</Badge>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {canManage && evaluation.criteria.length === 0 && (
        <div className="border-t border-slate-100 p-5">
          <EmptyState
            title="هنوز معیاری ساخته نشده است"
            description="الگوی استخراج‌شده از PDF را بارگذاری کنید یا معیارهای دلخواه خود را اضافه کنید."
            action={<Button onClick={loadPdfTemplate}><FileText className="h-4 w-4" /> بارگذاری الگوی PDF</Button>}
          />
        </div>
      )}

      {canManage && evaluation.criteria.length > 0 && (
        <div className="border-t border-slate-100 p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-bold text-slate-800">ماتریس امتیاز اعضا</h3>
              <p className="mt-1 text-xs text-slate-400">فقط افراد حاضر در این برنامه نمایش داده می‌شوند. برای هر حاضر و هر معیار جداگانه امتیاز و توضیح ثبت کنید؛ برای حذف امتیاز، خانه را خالی کنید.</p>
            </div>
            <Badge color="#0e8fa8">{toFaDigits(evaluation.members.length)} عضو</Badge>
          </div>
          {evaluation.members.length === 0 ? (
            <p className="text-sm text-slate-400">فرد حاضری با پروندهٔ عضو در این برنامه ثبت نشده است. ابتدا در بخش افراد فعالیت، حاضران و عضو مرتبط آن‌ها را مشخص کنید.</p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full min-w-[900px] border-collapse text-right text-sm">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="sticky right-0 z-10 min-w-44 border-b border-slate-200 bg-slate-50 px-3 py-3">عضو</th>
                    {evaluation.criteria.map((criterion) => (
                      <th key={criterion.id} className="min-w-36 border-b border-slate-200 px-3 py-3 align-top">
                        <div className="font-medium leading-5 text-slate-700">{criterion.name}</div>
                        <div className="mt-1 text-xs font-normal text-slate-400">
                          سقف {toFaDigits(formatScore(Number(criterion.max_score)))} · {EVALUATION_KIND_LABELS[criterion.kind]}
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {evaluation.members.map((member) => (
                    <tr key={member.id} className="border-b border-slate-100 last:border-0">
                      <th className="sticky right-0 z-10 bg-white px-3 py-3 text-right font-medium text-slate-700">{member.name}</th>
                      {evaluation.criteria.map((criterion) => {
                        const key = cellKey(criterion.id, member.id);
                        const draft = cells[key] ?? { score: '', note: '' };
                        return (
                          <td key={criterion.id} className="px-2 py-2 align-top">
                            <Input
                              type="number"
                              min="0"
                              max={Number(criterion.max_score)}
                              step="0.01"
                              dir="ltr"
                              value={draft.score}
                              onChange={(event) => setCells((current) => ({
                                ...current,
                                [key]: { ...draft, score: event.target.value },
                              }))}
                              className="min-w-24 px-2 text-center"
                              placeholder="—"
                              aria-label={`امتیاز ${member.name} در ${criterion.name}`}
                            />
                            <Textarea
                              value={draft.note}
                              onChange={(event) => setCells((current) => ({
                                ...current,
                                [key]: { ...draft, note: event.target.value },
                              }))}
                              className="mt-1 min-h-10 px-2 py-1 text-xs"
                              placeholder="دلیل امتیاز (اختیاری)"
                              aria-label={`توضیح امتیاز ${member.name} در ${criterion.name}`}
                            />
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <Modal open={criteriaOpen} onClose={() => setCriteriaOpen(false)} title="مدیریت معیارهای فعالیت" wide>
        <div className="space-y-4">
          <p className="text-xs leading-6 text-slate-500">
            نام، سقف امتیاز و نوع هر معیار را تغییر دهید. معیار را حذف یا اضافه کنید. با ذخیره، معیار حذف‌شده و امتیازات مربوط به آن پاک می‌شوند.
          </p>
          <div className="max-h-[55vh] space-y-3 overflow-y-auto pl-1">
            {criteriaDraft.map((criterion, index) => (
              <div key={criterion.id ?? `new-${index}`} className="rounded-lg border border-slate-200 p-3">
                <div className="grid gap-3 sm:grid-cols-[1fr_110px_150px_36px] sm:items-end">
                  <Field label="نام معیار">
                    <Input
                      aria-label={`نام معیار ${index + 1}`}
                      value={criterion.name}
                      onChange={(event) => updateCriterion(index, { name: event.target.value })}
                    />
                  </Field>
                  <Field label="سقف امتیاز">
                    <Input
                      type="number" min="0" max="100000" step="0.01" dir="ltr"
                      aria-label={`سقف امتیاز ${index + 1}`}
                      value={String(criterion.max_score)}
                      onChange={(event) => updateCriterion(index, { max_score: Number(event.target.value) })}
                    />
                  </Field>
                  <Field label="نوع">
                    <Select
                      aria-label={`نوع معیار ${index + 1}`}
                      value={criterion.kind}
                      onChange={(event) => updateCriterion(index, { kind: event.target.value as EvaluationCriterionKind })}
                    >
                      {Object.entries(EVALUATION_KIND_LABELS).map(([value, label]) => (
                        <option key={value} value={value}>{label}</option>
                      ))}
                    </Select>
                  </Field>
                  <button
                    type="button"
                    onClick={() => setCriteriaDraft((current) => current.filter((_, i) => i !== index))}
                    className="mb-1 rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600"
                    aria-label="حذف معیار"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
            {criteriaDraft.length === 0 && <p className="py-5 text-center text-sm text-slate-400">همه معیارها حذف شده‌اند.</p>}
          </div>
          <Button
            type="button" variant="secondary"
            onClick={() => setCriteriaDraft((current) => [...current, {
              name: '', max_score: 10, kind: 'standard', sort_order: current.length,
            }])}
          >
            <Plus className="h-4 w-4" /> افزودن معیار
          </Button>
          <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
            <Button variant="secondary" onClick={() => setCriteriaOpen(false)}>انصراف</Button>
            <Button onClick={requestCriteriaSave} loading={criteriaSaving}><Save className="h-4 w-4" /> ذخیره معیارها</Button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={confirmCriteria}
        onClose={() => setConfirmCriteria(false)}
        onConfirm={() => { void saveCriteriaNow(); }}
        title="ذخیره تغییرات معیارها"
        message="معیارهای حذف‌شده و امتیازات مربوط به آن‌ها پاک می‌شوند. سقف جدید نمی‌تواند از امتیاز ثبت‌شده کمتر باشد. ادامه می‌دهید؟"
        confirmLabel="ذخیره و اعمال"
        loading={criteriaSaving}
      />
    </Card>
  );
}
