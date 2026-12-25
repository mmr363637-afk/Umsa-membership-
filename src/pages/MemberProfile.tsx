import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowRight, Award, CalendarDays, CreditCard, FileText, Plus, Trash2 } from 'lucide-react';
import { Avatar, Badge, Button, Card, CardHeader, EmptyState, Field, Input, Modal, Select, Spinner, toast } from '../components/ui';
import { addRecord, deleteRecord, getMember, issueCard, listActivities, listActivityPeople, listCertificates, listCommittees, listRecords, updateMember } from '../lib/db';
import type { Activity, Certificate, Committee, Member, MemberRecord } from '../lib/types';
import { RECIPIENT_TYPE_LABELS as RTL } from '../lib/types';
import { isoDateLocal, toFaDigits, toJalali, todayIso } from '../lib/utils';
import { useAuthStore } from '../store/authStore';
import { can, canViewMember } from '../lib/permissions';

export default function MemberProfile({ memberId }: { memberId?: string }) {
  const params = useParams<{ id: string }>();
  const id = memberId ?? params.id;
  const { profile } = useAuthStore();
  const canManage = can(profile, 'members.manage');
  const [member, setMember] = useState<Member | null>(null);
  const [committee, setCommittee] = useState<Committee | null>(null);
  const [records, setRecords] = useState<MemberRecord[]>([]);
  const [certificates, setCertificates] = useState<Certificate[]>([]);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [loading, setLoading] = useState(true);
  const [recordOpen, setRecordOpen] = useState(false);
  const [recordForm, setRecordForm] = useState({ type: 'participant' as MemberRecord['type'], note: '', date: '' });
  const [saving, setSaving] = useState(false);
  const [cardBusy, setCardBusy] = useState(false);

  const load = async () => {
    if (!id) return;
    setLoading(true);
    try {
      const [m, committees, recs, certs, acts] = await Promise.all([
        getMember(id),
        listCommittees(),
        listRecords(id),
        listCertificates(),
        listActivities(),
      ]);
      const people = (await Promise.all(acts.map((a) => listActivityPeople(a.id)))).flat();
      const linkedRecords: MemberRecord[] = people
        .filter((p) => p.member_id === id)
        .map((p) => ({
          id: `activity-${p.id}`,
          member_id: p.member_id ?? id ?? '',
          activity_id: p.activity_id,
          type: p.person_type,
          note: p.role_note || 'حضور در فعالیت انجمن',
          date: acts.find((a) => a.id === p.activity_id)?.date ?? p.created_at.slice(0, 10),
          created_at: p.created_at,
        }));
      const mergedRecords = [
        ...recs,
        ...linkedRecords.filter((linked) => !recs.some((r) => r.activity_id === linked.activity_id && r.type === linked.type)),
      ];
      if (m && !canViewMember(profile, m)) {
        setMember(null);
        return;
      }
      setMember(m);
      setCommittee(committees.find((c) => c.id === m?.committee_id) ?? null);
      setRecords(mergedRecords);
      setCertificates(certs.filter((c) => c.member_id === id));
      setActivities(acts);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در بارگذاری', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [id]);

  if (loading) return <div className="flex justify-center py-20"><Spinner /></div>;
  if (!member) return <EmptyState title="عضو یافت نشد" action={<Link to="/members"><Button variant="secondary">بازگشت به اعضا</Button></Link>} />;

  const participationCount = records.filter((r) => r.type === 'participant').length;
  const executiveCount = records.filter((r) => r.type === 'executive').length;
  const teachingCount = records.filter((r) => r.type === 'instructor').length;

  const addRecordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await addRecord({ member_id: member.id, activity_id: null, type: recordForm.type, note: recordForm.note, date: recordForm.date || todayIso() });
      toast('سابقه ثبت شد');
      setRecordOpen(false);
      setRecordForm({ type: 'participant', note: '', date: '' });
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در ثبت سابقه', 'error');
    } finally {
      setSaving(false);
    }
  };

  const issueCardForMember = async () => {
    setCardBusy(true);
    try {
      const expiry = new Date();
      expiry.setFullYear(expiry.getFullYear() + 1);
      await issueCard(member.id, isoDateLocal(expiry));
      toast('کارت عضویت صادر شد');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در صدور کارت', 'error');
    } finally {
      setCardBusy(false);
    }
  };

  const toggleActive = async () => {
    try {
      await updateMember(member.id, { is_active: !member.is_active });
      toast(member.is_active ? 'عضو غیرفعال شد' : 'عضو فعال شد');
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <Link to="/members" className="inline-flex items-center gap-1 text-sm font-medium text-umsa-teal hover:underline">
        <ArrowRight className="h-4 w-4" /> بازگشت به اعضا
      </Link>

      {/* Header */}
      <Card className="p-6">
        <div className="flex flex-wrap items-start gap-5">
          <Avatar name={`${member.first_name} ${member.last_name}`} src={member.avatar_url} size="lg" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-black text-umsa-navy">{member.first_name} {member.last_name}</h1>
              <Badge color={member.is_active ? '#059669' : '#94a3b8'}>{member.is_active ? 'فعال' : 'غیرفعال'}</Badge>
              {committee && <Badge color={committee.color}>{committee.name} — {committee.name_fa}</Badge>}
            </div>
            <p className="mt-1 text-sm text-slate-500">{member.position || 'بدون سمت'}</p>
            <div className="mt-4 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
              <div><span className="text-slate-400">شماره دانشجویی: </span><span className="font-medium text-slate-700">{member.student_number || '—'}</span></div>
              <div><span className="text-slate-400">شماره عضویت: </span><span className="font-mono text-xs font-medium text-slate-700" dir="ltr">{member.membership_number || '—'}</span></div>
              <div><span className="text-slate-400">ورودی: </span><span className="font-medium text-slate-700">{member.entry_year || '—'}</span></div>
              <div><span className="text-slate-400">تماس: </span><span className="font-medium text-slate-700">{member.phone || '—'}</span></div>
            </div>
            {member.bio && <p className="mt-3 text-sm leading-7 text-slate-600">{member.bio}</p>}
          </div>
          {canManage && (
            <div className="flex flex-col gap-2">
              <Button variant="secondary" size="sm" onClick={toggleActive}>
                {member.is_active ? 'غیرفعال کردن' : 'فعال کردن'}
              </Button>
              <Button variant="secondary" size="sm" onClick={issueCardForMember} loading={cardBusy}>
                <CreditCard className="h-4 w-4" /> صدور کارت عضویت
              </Button>
            </div>
          )}
        </div>
      </Card>

      {/* Participation stats */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {[
          { label: 'برنامه‌های شرکت‌کرده', value: participationCount, icon: CalendarDays, color: '#0e8fa8' },
          { label: 'فعالیت‌های اجرایی', value: executiveCount, icon: FileText, color: '#2a9d8f' },
          { label: 'سوابق تدریس', value: teachingCount, icon: Award, color: '#7c5cbf' },
          { label: 'گواهی‌های صادرشده', value: certificates.length, icon: Award, color: '#e76f51' },
        ].map((s) => (
          <Card key={s.label} className="p-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg" style={{ backgroundColor: `${s.color}1a` }}>
                <s.icon className="h-5 w-5" style={{ color: s.color }} />
              </div>
              <div>
                <div className="text-xl font-black text-slate-800">{toFaDigits(s.value)}</div>
                <div className="text-xs text-slate-500">{s.label}</div>
              </div>
            </div>
          </Card>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Records */}
        <Card>
          <CardHeader
            title="سوابق فعالیت"
            action={canManage ? <Button size="sm" onClick={() => setRecordOpen(true)}><Plus className="h-4 w-4" /> سابقه جدید</Button> : undefined}
          />
          <div className="divide-y divide-slate-50">
            {records.length === 0 && <p className="px-5 py-6 text-sm text-slate-400">سابقه‌ای ثبت نشده است.</p>}
            {records.map((r) => (
              <div key={r.id} className="flex items-center justify-between px-5 py-3">
                <div>
                  <div className="text-sm font-medium text-slate-800">{r.note || RTL[r.type as keyof typeof RTL] || r.type}</div>
                  <div className="mt-0.5 text-xs text-slate-400">{toJalali(r.date)}</div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge color="#0e8fa8">{RTL[r.type as keyof typeof RTL] ?? r.type}</Badge>
                  {canManage && !r.id.startsWith('activity-') && (
                    <button
                      onClick={async () => { await deleteRecord(r.id); load(); }}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>

        {/* Certificates */}
        <Card>
          <CardHeader title="گواهی‌های صادرشده" />
          <div className="divide-y divide-slate-50">
            {certificates.length === 0 && <p className="px-5 py-6 text-sm text-slate-400">گواهی‌ای برای این عضو صادر نشده است.</p>}
            {certificates.map((c) => {
              const act = activities.find((a) => a.id === c.activity_id);
              return (
                <div key={c.id} className="flex items-center justify-between px-5 py-3">
                  <div>
                    <div className="text-sm font-medium text-slate-800">{act?.title ?? c.role}</div>
                    <div className="mt-0.5 text-xs text-slate-400">{toJalali(c.issue_date)} — {c.role}</div>
                  </div>
                  <span className="font-mono text-xs text-umsa-tealDark" dir="ltr">{c.code}</span>
                </div>
              );
            })}
          </div>
        </Card>
      </div>

      {/* Add record modal */}
      <Modal open={recordOpen} onClose={() => setRecordOpen(false)} title="ثبت سابقه فعالیت">
        <form onSubmit={addRecordSubmit} className="space-y-4">
          <Field label="نوع سابقه">
            <Select value={recordForm.type} onChange={(e) => setRecordForm({ ...recordForm, type: e.target.value as MemberRecord['type'] })}>
              <option value="participant">شرکت در برنامه</option>
              <option value="executive">فعالیت اجرایی</option>
              <option value="instructor">تدریس</option>
              <option value="note">یادداشت</option>
            </Select>
          </Field>
          <Field label="توضیحات">
            <Input value={recordForm.note} onChange={(e) => setRecordForm({ ...recordForm, note: e.target.value })} placeholder="مثال: حضور در کارگاه تزریقات" />
          </Field>
          <Field label="تاریخ">
            <Input type="date" value={recordForm.date} onChange={(e) => setRecordForm({ ...recordForm, date: e.target.value })} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setRecordOpen(false)}>انصراف</Button>
            <Button type="submit" loading={saving}>ثبت سابقه</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
