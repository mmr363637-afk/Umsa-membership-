import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, MapPin, Pencil, Plus, Trash2 } from 'lucide-react';
import { Badge, Button, ConfirmDialog, EmptyState, Field, Input, Modal, Select, Spinner, Textarea, toast } from '../components/ui';
import { createActivity, deleteActivity, listActivities, listCommittees, listMembers, updateActivity } from '../lib/db';
import type { Activity, ActivityStatus, Committee, Member } from '../lib/types';
import { ACTIVITY_STATUS_LABELS } from '../lib/types';
import { toFaDigits, toJalali } from '../lib/utils';
import { useAuthStore } from '../store/authStore';
import { can, canManageActivity, committeeIdsOf } from '../lib/permissions';

const emptyForm = {
  title: '', description: '', date: '', end_date: '', location: '',
  committee_id: '' as string, responsible_member_id: '' as string,
  status: 'planned' as ActivityStatus, duration_hours: '',
};

export default function Activities() {
  const { profile } = useAuthStore();
  const canManage = can(profile, 'activities.manage')
    && (profile?.role !== 'committee_head' || committeeIdsOf(profile).length > 0);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [committees, setCommittees] = useState<Committee[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Activity | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Activity | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [a, c, m] = await Promise.all([listActivities(), listCommittees(), listMembers()]);
      setActivities(a);
      setCommittees(c);
      setMembers(m);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در بارگذاری', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const profileCommitteeIds = committeeIdsOf(profile);
  const visibleActivities = activities.filter((activity) => {
    if (profile?.role === 'committee_head') {
      return Boolean(activity.committee_id && profileCommitteeIds.includes(activity.committee_id));
    }
    return true;
  });

  const visibleMembers = members.filter((member) => {
    if (profile?.role === 'committee_head') {
      return member.id === profile.member_id
        || committeeIdsOf(member).some((id) => profileCommitteeIds.includes(id));
    }
    if (profile?.role === 'member') return member.id === profile.member_id;
    return true;
  });
  const visibleCommittees = profile?.role === 'committee_head'
    ? committees.filter((committee) => profileCommitteeIds.includes(committee.id))
    : committees;

  const openCreate = () => {
    setEditing(null);
    setForm({
      ...emptyForm,
      committee_id: profile?.role === 'committee_head' ? profileCommitteeIds[0] ?? '' : '',
    });
    setFormOpen(true);
  };

  const openEdit = (a: Activity) => {
    if (!canManageActivity(profile, a)) return;
    setEditing(a);
    setForm({
      title: a.title, description: a.description, date: a.date, end_date: a.end_date,
      location: a.location, committee_id: a.committee_id ?? '', responsible_member_id: a.responsible_member_id ?? '',
      status: a.status, duration_hours: a.duration_hours,
    });
    setFormOpen(true);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (editing && !canManageActivity(profile, editing)) {
      toast('شما به این فعالیت دسترسی ندارید', 'error');
      return;
    }
    if (profile?.role === 'committee_head' && !profileCommitteeIds.includes(form.committee_id)) {
      toast('فعالیت باید در یکی از کمیته‌های تحت مدیریت شما ثبت شود', 'error');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        ...form,
        committee_id: form.committee_id || null,
        responsible_member_id: form.responsible_member_id || null,
        created_by: editing ? editing.created_by : profile?.id ?? null,
      };
      if (editing) {
        await updateActivity(editing.id, payload);
        toast('فعالیت به‌روزرسانی شد');
      } else {
        await createActivity(payload);
        toast('فعالیت جدید ثبت شد');
      }
      setFormOpen(false);
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در ذخیره', 'error');
    } finally {
      setSaving(false);
    }
  };

  const doDelete = async () => {
    if (!deleteTarget || !canManageActivity(profile, deleteTarget)) return;
    try {
      await deleteActivity(deleteTarget.id);
      toast('فعالیت حذف شد');
      setDeleteTarget(null);
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در حذف', 'error');
    }
  };

  if (loading) return <div className="flex justify-center py-20"><Spinner /></div>;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-umsa-navy">فعالیت‌ها و رویدادها</h1>
          <p className="mt-1 text-sm text-slate-500">{toFaDigits(visibleActivities.length)} فعالیت ثبت‌شده</p>
        </div>
        {canManage && (
          <Button onClick={openCreate}><Plus className="h-4 w-4" /> فعالیت جدید</Button>
        )}
      </div>

      {visibleActivities.length === 0 ? (
        <EmptyState
          title="فعالیتی ثبت نشده است"
          description="برای هر کارگاه، همایش یا برنامه انجمن یک پرونده اختصاصی بسازید و شرکت‌کنندگان، مدرسین و عوامل اجرایی را در آن مدیریت کنید."
          action={canManage ? <Button onClick={openCreate}><Plus className="h-4 w-4" /> فعالیت جدید</Button> : undefined}
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {visibleActivities.map((a) => {
            const committee = committees.find((c) => c.id === a.committee_id);
            const responsible = members.find((m) => m.id === a.responsible_member_id);
            return (
              <div key={a.id} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition-shadow hover:shadow-md">
                <div className="flex items-start justify-between gap-2">
                  <Link to={`/activities/${a.id}`} className="min-w-0">
                    <h3 className="truncate text-base font-bold text-slate-800 hover:text-umsa-teal">{a.title}</h3>
                  </Link>
                  <Badge color={a.status === 'held' ? '#059669' : a.status === 'cancelled' ? '#dc2626' : '#d97706'}>
                    {ACTIVITY_STATUS_LABELS[a.status]}
                  </Badge>
                </div>
                <div className="mt-3 space-y-1.5 text-sm text-slate-500">
                  <div className="flex items-center gap-2"><CalendarDays className="h-4 w-4 text-slate-400" /> {toJalali(a.date)}</div>
                  <div className="flex items-center gap-2"><MapPin className="h-4 w-4 text-slate-400" /> {a.location || '—'}</div>
                  {committee && <div>کمیته: <Badge color={committee.color}>{committee.name}</Badge></div>}
                  {responsible && <div>مسئول: {responsible.first_name} {responsible.last_name}</div>}
                </div>
                {canManageActivity(profile, a) && (
                  <div className="mt-4 flex gap-2 border-t border-slate-100 pt-3">
                    <Button variant="secondary" size="sm" onClick={() => openEdit(a)}><Pencil className="h-4 w-4" /> ویرایش</Button>
                    <Button variant="ghost" size="sm" onClick={() => setDeleteTarget(a)} className="text-red-600 hover:bg-red-50"><Trash2 className="h-4 w-4" /> حذف</Button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <Modal open={formOpen} onClose={() => setFormOpen(false)} title={editing ? 'ویرایش فعالیت' : 'ثبت فعالیت جدید'} wide>
        <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
          <Field label="عنوان برنامه *" className="sm:col-span-2">
            <Input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="مثال: کارگاه تزریقات بالینی" />
          </Field>
          <Field label="توضیحات" className="sm:col-span-2">
            <Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
          <Field label="تاریخ برگزاری *">
            <Input type="date" required value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
          </Field>
          <Field label="تاریخ پایان">
            <Input type="date" value={form.end_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} />
          </Field>
          <Field label="محل برگزاری">
            <Input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} />
          </Field>
          <Field label="مدت‌زمان (ساعت)">
            <Input value={form.duration_hours} onChange={(e) => setForm({ ...form, duration_hours: e.target.value })} placeholder="۸" />
          </Field>
          <Field label="کمیته برگزارکننده">
            <Select value={form.committee_id} onChange={(e) => setForm({ ...form, committee_id: e.target.value })}>
              <option value="">بدون کمیته</option>
              {visibleCommittees.map((c) => (
                <option key={c.id} value={c.id}>{c.name} — {c.name_fa}</option>
              ))}
            </Select>
          </Field>
          <Field label="مسئول برنامه">
            <Select value={form.responsible_member_id} onChange={(e) => setForm({ ...form, responsible_member_id: e.target.value })}>
              <option value="">انتخاب کنید</option>
              {visibleMembers.map((m) => (
                <option key={m.id} value={m.id}>{m.first_name} {m.last_name}</option>
              ))}
            </Select>
          </Field>
          <Field label="وضعیت">
            <Select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as ActivityStatus })}>
              <option value="planned">برنامه‌ریزی‌شده</option>
              <option value="held">برگزارشده</option>
              <option value="cancelled">لغوشده</option>
            </Select>
          </Field>
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button type="button" variant="secondary" onClick={() => setFormOpen(false)}>انصراف</Button>
            <Button type="submit" loading={saving}>{editing ? 'ذخیره تغییرات' : 'ثبت فعالیت'}</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={doDelete}
        title="حذف فعالیت"
        message={`فعالیت «${deleteTarget?.title}» به همراه افراد و گواهی‌های مرتبط حذف شود؟`}
        confirmLabel="حذف"
      />
    </div>
  );
}
