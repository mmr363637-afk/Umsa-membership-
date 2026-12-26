import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowRight, Award, CalendarDays, MapPin, Trash2, UserPlus } from 'lucide-react';
import { Badge, Button, Card, CardHeader, EmptyState, Field, Input, Modal, Select, Spinner, toast } from '../components/ui';
import {
  addActivityPerson, getActivity, issueCertificate, listActivityPeople,
  listCertificates, listCommittees, listMembers, listTemplates, removeActivityPerson, updateActivityPerson,
} from '../lib/db';
import type { Activity, ActivityPerson, Certificate, CertificateTemplate, Committee, Member, RecipientType } from '../lib/types';
import { RECIPIENT_TYPE_LABELS } from '../lib/types';
import { toFaDigits, toJalali, todayIso } from '../lib/utils';
import { useAuthStore } from '../store/authStore';
import { can, canManageActivity as canManageActivityRecord, canManageActivityPhotos, committeeIdsOf, sharesProfileCommittee } from '../lib/permissions';
import ActivityGallery from '../components/ActivityGallery';
import ActivityEvaluation from '../components/ActivityEvaluation';

const TYPE_COLORS: Record<RecipientType, string> = {
  participant: '#0e8fa8',
  executive: '#2a9d8f',
  instructor: '#7c5cbf',
};

export default function ActivityDetail() {
  const { id } = useParams<{ id: string }>();
  const { profile } = useAuthStore();
  const canIssue = can(profile, 'certificates.issue')
    && (profile?.role !== 'committee_head' || committeeIdsOf(profile).length > 0);

  const [activity, setActivity] = useState<Activity | null>(null);
  const [people, setPeople] = useState<ActivityPerson[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [committees, setCommittees] = useState<Committee[]>([]);
  const [templates, setTemplates] = useState<CertificateTemplate[]>([]);
  const [certificates, setCertificates] = useState<Certificate[]>([]);
  const [certCount, setCertCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const [personOpen, setPersonOpen] = useState(false);
  const [personForm, setPersonForm] = useState({ member_id: '', person_name: '', person_type: 'participant' as RecipientType, role_note: '' });
  const [savingPerson, setSavingPerson] = useState(false);

  const [issueOpen, setIssueOpen] = useState(false);
  const [issueForm, setIssueForm] = useState({ template_id: '', person_ids: [] as string[], letter_numbers: {} as Record<string, string> });
  const [issuing, setIssuing] = useState(false);

  const load = async () => {
    if (!id) return;
    setLoading(true);
    try {
      const [act, p, m, c, t, certs] = await Promise.all([
        getActivity(id),
        listActivityPeople(id),
        listMembers(),
        listCommittees(),
        listTemplates(),
        listCertificates(),
      ]);
      if (act && profile?.role === 'committee_head' && !sharesProfileCommittee(profile, act)) {
        setActivity(null);
        return;
      }
      const visiblePeople = profile?.role === 'member'
        ? p.filter((person) => person.member_id === profile.member_id)
        : p;
      const visibleMembers = profile?.role === 'committee_head'
        ? m.filter((member) => member.id === profile.member_id || sharesProfileCommittee(profile, member))
        : profile?.role === 'member'
          ? m.filter((member) => member.id === profile.member_id)
          : m;
      const visibleCertificates = certs.filter((cert) =>
        cert.activity_id === id
        && (profile?.role !== 'member' || cert.member_id === profile.member_id),
      );
      setActivity(act);
      setPeople(visiblePeople);
      setMembers(visibleMembers);
      setCommittees(c);
      setTemplates(t);
      setCertificates(visibleCertificates);
      setCertCount(visibleCertificates.length);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در بارگذاری', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [id]);

  const grouped = useMemo(() => {
    const g: Record<RecipientType, ActivityPerson[]> = { participant: [], executive: [], instructor: [] };
    people.forEach((p) => g[p.person_type].push(p));
    return g;
  }, [people]);

  if (loading) return <div className="flex justify-center py-20"><Spinner /></div>;
  if (!activity) return <EmptyState title="فعالیت یافت نشد" action={<Link to="/activities"><Button variant="secondary">بازگشت</Button></Link>} />;

  const managesActivity = canManageActivityRecord(profile, activity);
  const managesPhotos = canManageActivityPhotos(profile, activity);
  const issuesActivity = canIssue
    && (profile?.role !== 'committee_head' || sharesProfileCommittee(profile, activity));
  const committee = committees.find((c) => c.id === activity.committee_id);
  const responsible = members.find((m) => m.id === activity.responsible_member_id);

  const addPerson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!managesActivity) return;
    setSavingPerson(true);
    try {
      const member = members.find((m) => m.id === personForm.member_id);
      const name = personForm.person_name.trim() || (member ? `${member.first_name} ${member.last_name}` : '');
      if (!name) {
        toast('نام فرد را وارد کنید یا از اعضا انتخاب کنید', 'error');
        return;
      }
      await addActivityPerson({
        activity_id: activity.id,
        member_id: personForm.member_id || null,
        person_name: name,
        person_type: personForm.person_type,
        role_note: personForm.role_note,
        attended: true,
      });
      toast('فرد اضافه شد');
      setPersonOpen(false);
      setPersonForm({ member_id: '', person_name: '', person_type: 'participant', role_note: '' });
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در افزودن', 'error');
    } finally {
      setSavingPerson(false);
    }
  };

  const toggleAttended = async (p: ActivityPerson) => {
    if (!managesActivity) return;
    try {
      await updateActivityPerson(p.id, { attended: !p.attended });
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا', 'error');
    }
  };

  const removePerson = async (p: ActivityPerson) => {
    if (!managesActivity) return;
    try {
      await removeActivityPerson(p.id);
      toast('حذف شد');
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در حذف', 'error');
    }
  };

  const doIssue = async () => {
    if (!issuesActivity) return;
    const template = templates.find((t) => t.id === issueForm.template_id);
    if (!template) {
      toast('قالب گواهی را انتخاب کنید', 'error');
      return;
    }
    if (issueForm.person_ids.length === 0) {
      toast('حداقل یک فرد را انتخاب کنید', 'error');
      return;
    }
    if (issueForm.person_ids.some((pid) => !issueForm.letter_numbers[pid]?.trim())) {
      toast('برای هر فرد انتخاب‌شده شمارهٔ نامه را وارد کنید', 'error');
      return;
    }
    setIssuing(true);
    try {
      let issued = 0;
      let skipped = 0;
      for (const pid of issueForm.person_ids) {
        const person = people.find((p) => p.id === pid);
        if (!person || !person.attended) continue;
        const alreadyIssued = certificates.some((cert) =>
          cert.activity_id === activity.id &&
          cert.recipient_type === person.person_type &&
          (person.member_id
            ? cert.member_id === person.member_id
            : cert.person_name === person.person_name),
        );
        if (alreadyIssued) {
          skipped++;
          continue;
        }
        const linkedMember = members.find((member) => member.id === person.member_id);
        const memberEnglishName = linkedMember
          ? [linkedMember.first_name_en, linkedMember.last_name_en].filter(Boolean).join(' ').trim()
          : '';
        const englishName = memberEnglishName
          || (!/[\u0600-\u06FF]/.test(person.person_name) ? person.person_name : '');
        await issueCertificate({
          activity_id: activity.id,
          member_id: person.member_id,
          person_name: person.person_name,
          person_name_en: englishName,
          letter_number: issueForm.letter_numbers[pid].trim(),
          template_id: template.id,
          recipient_type: person.person_type,
          role: RECIPIENT_TYPE_LABELS[person.person_type],
          issue_date: todayIso(),
          created_by: profile?.id ?? null,
        });
        issued++;
      }
      toast(skipped > 0
        ? `${toFaDigits(issued)} گواهی صادر شد؛ ${toFaDigits(skipped)} گواهی قبلاً برای همین فرد صادر شده بود`
        : `${toFaDigits(issued)} گواهی صادر شد`);
      setIssueOpen(false);
      setIssueForm({ template_id: '', person_ids: [], letter_numbers: {} });
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در صدور گواهی', 'error');
    } finally {
      setIssuing(false);
    }
  };

  return (
    <div className="space-y-6">
      <Link to="/activities" className="inline-flex items-center gap-1 text-sm font-medium text-umsa-teal hover:underline">
        <ArrowRight className="h-4 w-4" /> بازگشت به فعالیت‌ها
      </Link>

      {/* Activity header */}
      <Card className="p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-black text-umsa-navy">{activity.title}</h1>
            <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-500">
              <span className="flex items-center gap-1.5"><CalendarDays className="h-4 w-4" /> {toJalali(activity.date)}</span>
              <span className="flex items-center gap-1.5"><MapPin className="h-4 w-4" /> {activity.location || '—'}</span>
              {committee && <span>کمیته: <Badge color={committee.color}>{committee.name}</Badge></span>}
              {responsible && <span>مسئول: {responsible.first_name} {responsible.last_name}</span>}
              {activity.duration_hours && <span>مدت: {activity.duration_hours} ساعت</span>}
            </div>
            {activity.description && <p className="mt-3 max-w-3xl text-sm leading-7 text-slate-600">{activity.description}</p>}
          </div>
          {issuesActivity && (
            <Button onClick={() => setIssueOpen(true)} disabled={!people.some((p) => p.attended)}>
              <Award className="h-4 w-4" /> صدور گواهی
            </Button>
          )}
        </div>
        <div className="mt-4 flex gap-4 border-t border-slate-100 pt-4 text-sm text-slate-500">
          <span>{toFaDigits(people.length)} فرد ثبت‌شده</span>
          <span>{toFaDigits(certCount)} گواهی صادرشده</span>
        </div>
      </Card>

      <ActivityGallery activity={activity} canManage={managesPhotos} onChanged={load} />

      <ActivityEvaluation activity={activity} />

      {/* People groups */}
      {(['participant', 'executive', 'instructor'] as RecipientType[]).map((type) => (
        <Card key={type}>
          <CardHeader
            title={`${RECIPIENT_TYPE_LABELS[type]} (${toFaDigits(grouped[type].length)})`}
            action={
              managesActivity ? (
                <Button size="sm" variant="secondary" onClick={() => { setPersonForm({ member_id: '', person_name: '', person_type: type, role_note: '' }); setPersonOpen(true); }}>
                  <UserPlus className="h-4 w-4" /> افزودن
                </Button>
              ) : undefined
            }
          />
          <div className="divide-y divide-slate-50">
            {grouped[type].length === 0 && <p className="px-5 py-5 text-sm text-slate-400">فردی ثبت نشده است.</p>}
            {grouped[type].map((p) => (
              <div key={p.id} className="flex items-center justify-between px-5 py-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-full font-bold" style={{ backgroundColor: `${TYPE_COLORS[type]}1a`, color: TYPE_COLORS[type] }}>
                    {p.person_name?.[0] ?? '?'}
                  </div>
                  <div>
                    <div className="text-sm font-bold text-slate-800">{p.person_name}</div>
                    {p.role_note && <div className="text-xs text-slate-400">{p.role_note}</div>}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {managesActivity ? (
                    <button
                      onClick={() => toggleAttended(p)}
                      className={`rounded-full px-3 py-1 text-xs font-medium ${p.attended ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}
                      title="تغییر وضعیت حضور"
                    >
                      {p.attended ? 'حاضر' : 'غایب'}
                    </button>
                  ) : (
                    <Badge color={p.attended ? '#059669' : '#94a3b8'}>{p.attended ? 'حاضر' : 'غایب'}</Badge>
                  )}
                  {managesActivity && (
                    <button onClick={() => removePerson(p)} className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>
      ))}

      {/* Add person modal */}
      <Modal open={personOpen} onClose={() => setPersonOpen(false)} title="افزودن فرد به فعالیت">
        <form onSubmit={addPerson} className="space-y-4">
          <Field label="نوع">
            <Select value={personForm.person_type} onChange={(e) => setPersonForm({ ...personForm, person_type: e.target.value as RecipientType })}>
              <option value="participant">شرکت‌کننده</option>
              <option value="executive">عوامل اجرایی</option>
              <option value="instructor">مدرس</option>
            </Select>
          </Field>
          <Field label="انتخاب از اعضا (اختیاری)">
            <Select value={personForm.member_id} onChange={(e) => setPersonForm({ ...personForm, member_id: e.target.value })}>
              <option value="">فرد خارج از اعضا</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>{m.first_name} {m.last_name}</option>
              ))}
            </Select>
          </Field>
          <Field label="نام فرد (برای افراد خارج از اعضا)">
            <Input value={personForm.person_name} onChange={(e) => setPersonForm({ ...personForm, person_name: e.target.value })} placeholder="مثال: Dr. Parivash Karimi" />
          </Field>
          <Field label="نقش / توضیح">
            <Input value={personForm.role_note} onChange={(e) => setPersonForm({ ...personForm, role_note: e.target.value })} placeholder="مثال: مدرس کارگاه، هماهنگی" />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setPersonOpen(false)}>انصراف</Button>
            <Button type="submit" loading={savingPerson}>افزودن</Button>
          </div>
        </form>
      </Modal>

      {/* Issue certificates modal */}
      <Modal open={issueOpen} onClose={() => setIssueOpen(false)} title="صدور گواهی برای افراد این فعالیت" wide>
        <div className="space-y-4">
          <Field label="قالب گواهی">
            <Select value={issueForm.template_id} onChange={(e) => setIssueForm({ ...issueForm, template_id: e.target.value })}>
              <option value="">انتخاب کنید</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </Select>
          </Field>
          {issueForm.person_ids.length > 0 && (
            <Field label="شمارهٔ نامه برای هر فرد انتخاب‌شده *">
              <div className="max-h-56 space-y-2 overflow-y-auto rounded-lg border border-slate-200 p-3">
                {people.filter((p) => issueForm.person_ids.includes(p.id)).map((p) => (
                  <div key={p.id} className="grid gap-2 sm:grid-cols-[1fr_180px] sm:items-center">
                    <span className="text-sm font-medium text-slate-700">{p.person_name}</span>
                    <Input
                      dir="ltr"
                      value={issueForm.letter_numbers[p.id] ?? ''}
                      onChange={(e) => setIssueForm({
                        ...issueForm,
                        letter_numbers: { ...issueForm.letter_numbers, [p.id]: e.target.value },
                      })}
                      placeholder="مثال: 49055"
                    />
                  </div>
                ))}
              </div>
            </Field>
          )}
          <Field label="افراد (انتخاب چندتایی)">
            <div className="max-h-64 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2">
              {people.filter((p) => p.attended).map((p) => (
                <label key={p.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 hover:bg-slate-50">
                  <input
                    type="checkbox"
                    checked={issueForm.person_ids.includes(p.id)}
                    onChange={(e) => {
                      setIssueForm({
                        ...issueForm,
                        person_ids: e.target.checked
                          ? [...issueForm.person_ids, p.id]
                          : issueForm.person_ids.filter((x) => x !== p.id),
                      });
                    }}
                    className="h-4 w-4 accent-umsa-teal"
                  />
                  <span className="text-sm font-medium text-slate-700">{p.person_name}</span>
                  <Badge color={TYPE_COLORS[p.person_type]}>{RECIPIENT_TYPE_LABELS[p.person_type]}</Badge>
                </label>
              ))}
            </div>
          </Field>
          <p className="text-xs leading-6 text-slate-400">
            برای هر فرد یک گواهی با کد اعتبارسنجی اختصاصی و QR Code صادر می‌شود. فایل PDF هر گواهی را می‌توانید از بخش «گواهی‌ها» دانلود کنید.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setIssueOpen(false)}>انصراف</Button>
            <Button onClick={doIssue} loading={issuing}>
              <Award className="h-4 w-4" /> صدور {toFaDigits(issueForm.person_ids.length)} گواهی
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
