import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowRight, Award, CalendarDays, CreditCard, FileText, Pencil, Plus, Trash2 } from 'lucide-react';
import { Avatar, Badge, Button, Card, CardHeader, EmptyState, Field, Input, Modal, Select, Spinner, Textarea, toast } from '../components/ui';
import { addRecord, createCardRequest, deleteRecord, getMember, listActivities, listActivityPeople, listCards, listCertificates, listCommittees, listRecords, updateMember, updateOwnMember } from '../lib/db';
import type { Activity, Certificate, Committee, Member, MemberRecord, MembershipCard } from '../lib/types';
import { RECIPIENT_TYPE_LABELS as RTL } from '../lib/types';
import { toFaDigits, toJalali, todayIso } from '../lib/utils';
import { useAuthStore } from '../store/authStore';
import { canManageMember, canViewMember, committeeIdsOf, isOwnMemberProfile } from '../lib/permissions';
import { uploadImage } from '../lib/storage';

export default function MemberProfile({ memberId }: { memberId?: string }) {
  const params = useParams<{ id: string }>();
  const id = memberId ?? params.id;
  const { profile, setProfile } = useAuthStore();
  const [member, setMember] = useState<Member | null>(null);
  const [memberCommittees, setMemberCommittees] = useState<Committee[]>([]);
  const [memberCards, setMemberCards] = useState<MembershipCard[]>([]);
  const [records, setRecords] = useState<MemberRecord[]>([]);
  const [certificates, setCertificates] = useState<Certificate[]>([]);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [loading, setLoading] = useState(true);
  const [recordOpen, setRecordOpen] = useState(false);
  const [recordForm, setRecordForm] = useState({ type: 'participant' as MemberRecord['type'], note: '', date: '' });
  const [saving, setSaving] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editSaving, setEditSaving] = useState(false);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState('');
  const [editForm, setEditForm] = useState({
    first_name: '', last_name: '', first_name_en: '', last_name_en: '', student_number: '', entry_year: '',
    phone: '', email: '', bio: '',
  });
  const [requestOpen, setRequestOpen] = useState(false);
  const [requestCommitteeId, setRequestCommitteeId] = useState('');
  const [requestNote, setRequestNote] = useState('');
  const [requestSaving, setRequestSaving] = useState(false);
  // Viewing a linked own profile does not grant committee-head management
  // rights. Keep every mutation behind the same row-level scope as RLS.
  const canManage = member ? canManageMember(profile, member) : false;

  useEffect(() => () => {
    if (avatarPreview.startsWith('blob:')) URL.revokeObjectURL(avatarPreview);
  }, [avatarPreview]);

  const load = async (showSpinner = true) => {
    if (!id) return;
    if (showSpinner) setLoading(true);
    try {
      const [m, committees, recs, certs, acts, cards] = await Promise.all([
        getMember(id),
        listCommittees(),
        listRecords(id),
        listCertificates(),
        listActivities(),
        listCards(),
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
      if (!m || !canViewMember(profile, m)) {
        setMember(null);
        setMemberCommittees([]);
        setMemberCards([]);
        setRecords([]);
        setCertificates([]);
        setActivities([]);
        return;
      }
      setMember(m);
      setMemberCommittees(committeeIdsOf(m)
        .map((committeeId) => committees.find((committee) => committee.id === committeeId))
        .filter((committee): committee is Committee => Boolean(committee)));
      setMemberCards(cards.filter((card) => card.member_id === id));
      setRecords(mergedRecords);
      setCertificates(certs.filter((c) => c.member_id === id));
      setActivities(acts);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در بارگذاری', 'error');
    } finally {
      if (showSpinner) setLoading(false);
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
    if (!canManage) return;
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

  const toggleActive = async () => {
    if (!canManage) return;
    try {
      await updateMember(member.id, { is_active: !member.is_active });
      toast(member.is_active ? 'عضو غیرفعال شد' : 'عضو فعال شد');
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا', 'error');
    }
  };

  const isOwnProfile = isOwnMemberProfile(profile, member.id);

  const openEditor = () => {
    setEditForm({
      first_name: member.first_name,
      last_name: member.last_name,
      first_name_en: member.first_name_en ?? '',
      last_name_en: member.last_name_en ?? '',
      student_number: member.student_number,
      entry_year: member.entry_year,
      phone: member.phone,
      email: member.email,
      bio: member.bio,
    });
    setAvatarFile(null);
    setAvatarPreview('');
    setEditOpen(true);
  };

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwnProfile) return;
    setEditSaving(true);
    try {
      const patchWithoutAvatar = {
        first_name: editForm.first_name.trim(),
        last_name: editForm.last_name.trim(),
        first_name_en: editForm.first_name_en.trim(),
        last_name_en: editForm.last_name_en.trim(),
        student_number: editForm.student_number.trim(),
        entry_year: editForm.entry_year.trim(),
        phone: editForm.phone.trim(),
        email: editForm.email.trim(),
        bio: editForm.bio.trim(),
      };
      if (!patchWithoutAvatar.first_name || !patchWithoutAvatar.last_name || !patchWithoutAvatar.student_number) {
        throw new Error('نام، نام خانوادگی و شماره دانشجویی الزامی هستند.');
      }
      const avatarUrl = avatarFile
        ? await uploadImage(avatarFile, 'avatars', {
          memberId: member.id,
          committeeId: committeeIdsOf(member)[0] ?? null,
        })
        : null;
      const patch = avatarUrl ? { ...patchWithoutAvatar, avatar_url: avatarUrl } : patchWithoutAvatar;
      await updateOwnMember(member.id, patch);
      // Update the rendered row before refreshing it. This avoids a spinner or
      // a stale signed URL hiding a successfully uploaded avatar.
      setMember({ ...member, ...patch, avatar_url: avatarUrl ?? member.avatar_url });
      if (profile) setProfile({ ...profile, full_name: `${patch.first_name} ${patch.last_name}` });
      toast('اطلاعات شخصی شما به‌روزرسانی شد');
      setEditOpen(false);
      setAvatarFile(null);
      setAvatarPreview('');
      await load(false);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در ذخیره اطلاعات', 'error');
    } finally {
      setEditSaving(false);
    }
  };

  const sectionHasActiveCard = (committeeId: string) => memberCards.some((card) =>
    card.committee_id === committeeId && card.status === 'active');
  const availableRequestSections = memberCommittees.filter((committee) => !sectionHasActiveCard(committee.id));
  const openCardRequest = () => {
    setRequestCommitteeId(availableRequestSections[0]?.id ?? memberCommittees[0]?.id ?? '');
    setRequestOpen(true);
  };

  const submitCardRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwnProfile) return;
    if (memberCommittees.length > 0 && !requestCommitteeId) {
      toast('کمیته، کارگروه یا نشریهٔ موردنظر را انتخاب کنید', 'error');
      return;
    }
    setRequestSaving(true);
    try {
      await createCardRequest({
        member_id: member.id,
        committee_id: memberCommittees.length > 0 ? requestCommitteeId : null,
        note: requestNote,
      });
      toast('درخواست کارت عضویت ثبت شد و برای بررسی مدیر ارسال شد.');
      setRequestOpen(false);
      setRequestCommitteeId('');
      setRequestNote('');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در ثبت درخواست', 'error');
    } finally {
      setRequestSaving(false);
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
          <Avatar name={`${member.first_name} ${member.last_name}`} src={avatarPreview || member.avatar_url} size="lg" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-black text-umsa-navy">{member.first_name} {member.last_name}</h1>
              {(member.first_name_en || member.last_name_en) && (
                <span className="text-sm font-medium text-slate-500" dir="ltr">{`${member.first_name_en ?? ''} ${member.last_name_en ?? ''}`.trim()}</span>
              )}
              <Badge color={member.is_active ? '#059669' : '#94a3b8'}>{member.is_active ? 'فعال' : 'غیرفعال'}</Badge>
              {memberCommittees.map((committee) => (
                <Badge key={committee.id} color={committee.color}>{committee.name} — {committee.name_fa}</Badge>
              ))}
            </div>
            <p className="mt-1 text-sm text-slate-500">{member.position || 'بدون سمت'}</p>
            {isOwnProfile && (
              <p className="mt-2 text-xs leading-5 text-slate-400">
                کد عضویت، کمیته، سمت و وضعیت فعال توسط مدیر انجمن مدیریت می‌شود.
              </p>
            )}
            <div className="mt-4 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
              <div><span className="text-slate-400">شماره دانشجویی: </span><span className="font-medium text-slate-700">{member.student_number || '—'}</span></div>
              <div><span className="text-slate-400">شماره عضویت: </span><span className="font-mono text-xs font-medium text-slate-700" dir="ltr">{member.membership_number || '—'}</span></div>
              <div><span className="text-slate-400">ورودی: </span><span className="font-medium text-slate-700">{member.entry_year || '—'}</span></div>
              <div><span className="text-slate-400">تماس: </span><span className="font-medium text-slate-700">{member.phone || '—'}</span></div>
            </div>
            {member.bio && <p className="mt-3 text-sm leading-7 text-slate-600">{member.bio}</p>}
          </div>
          {isOwnProfile && (
            <div className="flex flex-col gap-2">
              <Button variant="secondary" size="sm" onClick={openEditor}><Pencil className="h-4 w-4" /> ویرایش اطلاعات</Button>
              <Button variant="secondary" size="sm" onClick={openCardRequest}><CreditCard className="h-4 w-4" /> درخواست کارت عضویت</Button>
              <Link to="/messages"><Button variant="ghost" size="sm">پیام با مدیر انجمن</Button></Link>
            </div>
          )}
          {canManage && (
            <div className="flex flex-col gap-2">
              <Button variant="secondary" size="sm" onClick={toggleActive}>
                {member.is_active ? 'غیرفعال کردن' : 'فعال کردن'}
              </Button>
              <Link to={`/cards?member=${member.id}`}>
                <Button variant="secondary" size="sm">
                  <CreditCard className="h-4 w-4" /> صدور کارت برای هر بخش
                </Button>
              </Link>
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
                      onClick={async () => {
                        if (!canManage) return;
                        try {
                          await deleteRecord(r.id);
                          await load(false);
                        } catch (err) {
                          toast(err instanceof Error ? err.message : 'خطا در حذف سابقه', 'error');
                        }
                      }}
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

      {/* Own-profile editor: only personal fields are sent to updateOwnMember. */}
      <Modal open={editOpen} onClose={() => setEditOpen(false)} title="ویرایش اطلاعات شخصی" wide>
        <form onSubmit={saveProfile} className="space-y-4">
          <div className="flex items-center gap-4 rounded-lg bg-slate-50 p-4">
            <Avatar name={`${editForm.first_name} ${editForm.last_name}`} src={avatarPreview || member.avatar_url} size="lg" />
            <div>
              <div className="text-sm font-bold text-slate-700">عکس پروفایل</div>
              <p className="mt-1 text-xs leading-5 text-slate-500">JPG یا PNG، حداکثر ۵ مگابایت</p>
              <input
                type="file"
                accept="image/jpeg,image/png"
                className="mt-2 block w-full text-xs"
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  e.target.value = '';
                  if (!file) {
                    setAvatarFile(null);
                    setAvatarPreview('');
                    return;
                  }
                  if (file.size > 5 * 1024 * 1024 || !['image/jpeg', 'image/png'].includes(file.type)) {
                    setAvatarFile(null);
                    setAvatarPreview('');
                    toast(file.size > 5 * 1024 * 1024
                      ? 'حجم تصویر باید کمتر از ۵ مگابایت باشد'
                      : 'فقط تصویر JPG یا PNG مجاز است', 'error');
                    return;
                  }
                  setAvatarFile(file);
                  setAvatarPreview(URL.createObjectURL(file));
                }}
              />
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="نام *"><Input required value={editForm.first_name} onChange={(e) => setEditForm({ ...editForm, first_name: e.target.value })} /></Field>
            <Field label="نام خانوادگی *"><Input required value={editForm.last_name} onChange={(e) => setEditForm({ ...editForm, last_name: e.target.value })} /></Field>
            <Field label="نام انگلیسی" hint="برای گواهی انگلیسی"><Input dir="ltr" value={editForm.first_name_en} onChange={(e) => setEditForm({ ...editForm, first_name_en: e.target.value })} placeholder="Mahdi" /></Field>
            <Field label="نام خانوادگی انگلیسی" hint="برای گواهی انگلیسی"><Input dir="ltr" value={editForm.last_name_en} onChange={(e) => setEditForm({ ...editForm, last_name_en: e.target.value })} placeholder="Mohammad Rahimi" /></Field>
            <Field label="شماره دانشجویی *"><Input required dir="ltr" value={editForm.student_number} onChange={(e) => setEditForm({ ...editForm, student_number: e.target.value })} /></Field>
            <Field label="سال ورود"><Input dir="ltr" value={editForm.entry_year} onChange={(e) => setEditForm({ ...editForm, entry_year: e.target.value })} /></Field>
            <Field label="شماره تماس"><Input dir="ltr" value={editForm.phone} onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })} /></Field>
            <Field label="ایمیل تماس"><Input type="email" dir="ltr" value={editForm.email} onChange={(e) => setEditForm({ ...editForm, email: e.target.value })} /></Field>
          </div>
          <Field label="درباره من"><Textarea maxLength={2000} value={editForm.bio} onChange={(e) => setEditForm({ ...editForm, bio: e.target.value })} placeholder="خلاصه‌ای از علاقه‌مندی‌ها و سوابق شما" /></Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setEditOpen(false)}>انصراف</Button>
            <Button type="submit" loading={editSaving}>ذخیره تغییرات</Button>
          </div>
        </form>
      </Modal>

      <Modal open={requestOpen} onClose={() => setRequestOpen(false)} title="درخواست کارت عضویت">
        <form onSubmit={submitCardRequest} className="space-y-4">
          <p className="text-sm leading-7 text-slate-600">
            درخواست شما پس از بررسی مدیر با وضعیت «در انتظار»، «تأییدشده» یا «ردشده» ثبت می‌شود. برای پیگیری می‌توانید از بخش پیام‌ها با مدیر گفت‌وگو کنید.
          </p>
          <Field
            label="کمیته / کارگروه / نشریه *"
            hint="هر بخش کارت مستقل خود را دارد؛ بخش‌های دارای کارت فعال غیرفعال هستند."
          >
            <Select
              required={memberCommittees.length > 0}
              value={requestCommitteeId}
              onChange={(event) => setRequestCommitteeId(event.target.value)}
            >
              {memberCommittees.length === 0 && <option value="">کارت عمومی</option>}
              {memberCommittees.map((committee) => (
                <option
                  key={committee.id}
                  value={committee.id}
                  disabled={sectionHasActiveCard(committee.id)}
                >
                  {committee.name} — {committee.name_fa}{sectionHasActiveCard(committee.id) ? ' (کارت فعال دارد)' : ''}
                </option>
              ))}
            </Select>
          </Field>
          {memberCommittees.length > 0 && availableRequestSections.length === 0 && (
            <p className="text-sm text-amber-700">برای همه بخش‌های شما کارت فعال وجود دارد.</p>
          )}
          <Field label="توضیح برای مدیر (اختیاری)">
            <Textarea maxLength={1000} value={requestNote} onChange={(e) => setRequestNote(e.target.value)} placeholder="مثال: برای شرکت در برنامه‌ی بعدی به کارت نیاز دارم" />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setRequestOpen(false)}>انصراف</Button>
            <Button type="submit" loading={requestSaving} disabled={memberCommittees.length > 0 && availableRequestSections.length === 0}>ثبت درخواست</Button>
          </div>
        </form>
      </Modal>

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
