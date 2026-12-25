import { useEffect, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { Badge, Button, ConfirmDialog, EmptyState, Field, Input, Modal, Select, Spinner, Textarea, toast } from '../components/ui';
import { createCommittee, deleteCommittee, listCommittees, listMembers, updateCommittee } from '../lib/db';
import type { Committee } from '../lib/types';
import { toFaDigits } from '../lib/utils';
import { useAuthStore } from '../store/authStore';
import { can, committeeIdsOf } from '../lib/permissions';
import { committeeLogoUrl } from '../lib/assets';

const emptyForm = { name: '', name_fa: '', description: '', color: '#0e8fa8', is_active: true };

export default function Committees() {
  const { profile } = useAuthStore();
  const canManage = can(profile, 'committees.manage');
  const [committees, setCommittees] = useState<Committee[]>([]);
  const [memberCounts, setMemberCounts] = useState<Map<string, number>>(new Map());
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Committee | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Committee | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [items, members] = await Promise.all([listCommittees(), listMembers()]);
      setCommittees(items);
      setMemberCounts(new Map(items.map((committee) => [
        committee.id,
        members.filter((member) => committeeIdsOf(member).includes(committee.id)).length,
      ])));
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در بارگذاری', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm);
    setFormOpen(true);
  };

  const openEdit = (c: Committee) => {
    setEditing(c);
    setForm({ name: c.name, name_fa: c.name_fa, description: c.description, color: c.color, is_active: c.is_active });
    setFormOpen(true);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) await updateCommittee(editing.id, form);
      else await createCommittee(form);
      toast(editing ? 'کمیته به‌روزرسانی شد' : 'کمیته ایجاد شد');
      setFormOpen(false);
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در ذخیره', 'error');
    } finally {
      setSaving(false);
    }
  };

  const doDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteCommittee(deleteTarget.id);
      toast('کمیته حذف شد');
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
          <h1 className="text-2xl font-black text-umsa-navy">کمیته‌ها و بخش‌ها</h1>
          <p className="mt-1 text-sm text-slate-500">{toFaDigits(committees.length)} بخش فعال در انجمن</p>
        </div>
        {canManage && <Button onClick={openCreate}><Plus className="h-4 w-4" /> بخش جدید</Button>}
      </div>

      {committees.length === 0 ? (
        <EmptyState title="بخشی ثبت نشده است" action={canManage ? <Button onClick={openCreate}><Plus className="h-4 w-4" /> بخش جدید</Button> : undefined} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {committees.map((c) => (
            <div key={c.id} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-3">
                  {committeeLogoUrl(c.name) ? (
                    <img
                      src={committeeLogoUrl(c.name)!}
                      alt=""
                      className="h-14 w-14 shrink-0 rounded-full object-contain"
                    />
                  ) : (
                    <span className="h-3 w-3 rounded-full" style={{ backgroundColor: c.color }} />
                  )}
                  <h3 className="text-lg font-black text-slate-800">{c.name}</h3>
                </div>
                <Badge color={c.is_active ? '#059669' : '#94a3b8'}>{c.is_active ? 'فعال' : 'غیرفعال'}</Badge>
              </div>
              <div className="mt-1 text-sm font-medium text-umsa-tealDark">{c.name_fa}</div>
              <p className="mt-3 min-h-10 text-sm leading-7 text-slate-500">{c.description || '—'}</p>
              <div className="mt-3 text-sm text-slate-600">{toFaDigits(memberCounts.get(c.id) ?? 0)} عضو</div>
              {canManage && (
                <div className="mt-4 flex gap-2 border-t border-slate-100 pt-3">
                  <Button variant="secondary" size="sm" onClick={() => openEdit(c)}><Pencil className="h-4 w-4" /> ویرایش</Button>
                  <Button variant="ghost" size="sm" onClick={() => setDeleteTarget(c)} className="text-red-600 hover:bg-red-50"><Trash2 className="h-4 w-4" /> حذف</Button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <Modal open={formOpen} onClose={() => setFormOpen(false)} title={editing ? 'ویرایش کمیته' : 'بخش جدید'}>
        <form onSubmit={save} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="کد انگلیسی *"><Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value.toUpperCase() })} placeholder="SCOME" dir="ltr" /></Field>
            <Field label="نام فارسی *"><Input required value={form.name_fa} onChange={(e) => setForm({ ...form, name_fa: e.target.value })} /></Field>
          </div>
          <Field label="توضیحات"><Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="رنگ"><Input type="color" value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} className="h-10 cursor-pointer p-1" /></Field>
            <Field label="وضعیت">
              <Select value={form.is_active ? 'active' : 'inactive'} onChange={(e) => setForm({ ...form, is_active: e.target.value === 'active' })}>
                <option value="active">فعال</option><option value="inactive">غیرفعال</option>
              </Select>
            </Field>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setFormOpen(false)}>انصراف</Button>
            <Button type="submit" loading={saving}>ذخیره</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={doDelete}
        title="حذف بخش"
        message={`بخش «${deleteTarget?.name}» حذف شود؟ اعضا و فعالیت‌های مرتبط باید ابتدا به بخش دیگری منتقل شوند.`}
        confirmLabel="حذف"
      />
    </div>
  );
}
