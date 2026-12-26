import type { EvaluationCriterionInput, EvaluationCriterionKind, EvaluationScore } from './types';

/**
 * Initial criteria read from فرم_ارزیابی_عملکرد_انجمن_ها_HPV_نهایی2.pdf.
 * This is a template, not imported sample results. Managers can rename these
 * rows, change their caps/kinds, add rows, or remove them per activity.
 */
export const PDF_EVALUATION_CRITERIA: ReadonlyArray<{
  name: string;
  max_score: number;
  kind: EvaluationCriterionKind;
}> = [
  { name: 'حضور منظم و به موقع', max_score: 10, kind: 'standard' },
  { name: 'پذیرش مسئولیت و پایبندی به وظایف', max_score: 10, kind: 'standard' },
  { name: 'مشارکت فعال در آماده‌سازی کارگاه', max_score: 10, kind: 'standard' },
  { name: 'مشارکت قبل از اجرا (ایده و ارائه مطالب)', max_score: 10, kind: 'standard' },
  { name: 'تهیه گزارش', max_score: 10, kind: 'standard' },
  { name: 'آماده‌سازی گرافیکی', max_score: 10, kind: 'standard' },
  { name: 'رعایت سر وقت بودن', max_score: 10, kind: 'standard' },
  { name: 'همکاری مؤثر در روز برگزاری کارگاه', max_score: 10, kind: 'standard' },
  { name: 'انجام صحیح مسئولیت محول‌شده', max_score: 10, kind: 'standard' },
  { name: 'رعایت نظم و استانداردهای اجرایی', max_score: 10, kind: 'standard' },
  { name: 'تحویل به موقع و کامل خروجی کار', max_score: 10, kind: 'standard' },
  { name: 'توانایی مدیریت مشکلات', max_score: 10, kind: 'standard' },
  { name: 'همکاری و هماهنگی با سایر اعضا', max_score: 10, kind: 'standard' },
  { name: 'ارائه پیشنهادهای کاربردی', max_score: 10, kind: 'standard' },
  { name: 'ارتباط و رفتار حرفه‌ای با همکاران', max_score: 10, kind: 'standard' },
  { name: 'برخورد مناسب با شرکت‌کنندگان', max_score: 10, kind: 'standard' },
  { name: 'حضور اعضای ظرفیت‌سازی (امتیاز مازاد)', max_score: 5, kind: 'bonus' },
];

export function pdfEvaluationTemplateInput(): EvaluationCriterionInput[] {
  return PDF_EVALUATION_CRITERIA.map((criterion, index) => ({
    ...criterion,
    sort_order: index,
  }));
}

export function evaluationTotal(scores: Array<Pick<EvaluationScore, 'score'>>): number {
  return scores.reduce((sum, score) => sum + Number(score.score || 0), 0);
}

export function evaluationPercentage(total: number, maximum: number): number {
  if (!maximum) return 0;
  return Math.round((total / maximum) * 1000) / 10;
}

export function formatScore(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Math.round(value * 100) / 100);
}
