import { useEffect, useState } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { Badge, Button, CommitteeMultiSelect, EmptyState, Field, Input, Modal, Select, Spinner, toast } from '../components/ui';
import { createLocalUser, listCommittees, listMembers, listProfiles, updateMember, updateProfile } from '../lib/db';
import type { Committee, Member, Profile, Role } from '../lib/types';
import { ROLE_LABELS } from '../lib/types';
import { useAuthStore } from '../store/authStore';
import { committeeIdsOf } from '../lib/permissions';

const ROLE_COLORS: Record<Role, string> = {
  super_admin: '#dc2626',
  secretary: '#0e8fa8',
  committee_head: '#7c5cbf',
  pr: '#e76f51',
  member: '#64748b',
};

export default function Users() {
  const { profile: current } = useAuthStore();
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [committees, setCommittees] = useState<Committee[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<Profile | null>(null);
  const [form, setForm] = useState({ email: '', password: '', full_name: '', role: 'member' as Role, committee_id: '', committee_ids: [] as string[], member_id: '', position: '' });
  const [position, setPosition] = useState('');
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const [p, c, m] = await Promise.all([listProfiles(), listCommittees(), listMembers()]);
      setProfiles(p);
      setCommittees(c);
      setMembers(m);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در بارگذاری', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form.role === 'committee_head' && form.committee_ids.length === 0) {
      toast('برای مسئول کمیته انتخاب حداقل یک کمیته الزامی است', 'error');
      return;
    }
    setSaving(true);
    try {
      await createLocalUser(
        form.email.trim(),
        form.password,
        form.full_name.trim(),
        form.role,
        form.committee_ids[0] || null,
        form.member_id || null,
        form.committee_ids,
      );
      if (form.member_id) await updateMember(form.member_id, { position: form.position.trim() });
      toast('کاربر ساخته شد');
      setCreateOpen(false);
      setForm({ email: '', password: '', full_name: '', role: 'member', committee_id: '', committee_ids: [], member_id: '', position: '' });
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در ساخت کاربر', 'error');
    } finally {
      setSaving(false);
    }
  };

  const saveEdit = async () => {
    if (!editTarget) return;
    const committeeIds = committeeIdsOf(editTarget);
    if (editTarget.role === 'committee_head' && committeeIds.length === 0) {
      toast('برای مسئول کمیته انتخاب حداقل یک کمیته الزامی است', 'error');
      return;
    }
    setSaving(true);
    try {
      await updateProfile(editTarget.id, {
        role: editTarget.role,
        committee_id: committeeIds[0] ?? null,
        committee_ids: committeeIds,
        member_id: editTarget.member_id,
        is_active: editTarget.is_active,
      });
      if (editTarget.member_id) await updateMember(editTarget.member_id, { position: position.trim() });
      toast('کاربر به‌روزرسانی شد');
      setEditTarget(null);
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در ذخیره', 'error');
    } finally {
      setSaving(false);
    }
  };

  const openEdit = (p: Profile) => {
    setEditTarget({ ...p });
    setPosition(members.find((member) => member.id === p.member_id)?.position ?? '');
  };

  if (loading) return <div className="flex justify-center py-20"><Spinner /></div>;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-umsa-navy">مدیریت کاربران</h1>
          <p className="mt-1 text-sm text-slate-500">سطح دسترسی هر کاربر را تعیین کنید</p>
        </div>
        <Button onClick={() => setCreateOpen(true)}><Plus className="h-4 w-4" /> کاربر جدید</Button>
      </div>

      {profiles.length === 0 ? (
        <EmptyState title="کاربری ثبت نشده است" />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full min-w-[800px] text-sm">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50 text-right text-xs text-slate-500">
                <th className="px-4 py-3 font-medium">کاربر</th>
                <th className="px-4 py-3 font-medium">ایمیل</th>
                <th className="px-4 py-3 font-medium">سطح دسترسی</th>
                <th className="px-4 py-3 font-medium">کمیته</th>
                <th className="px-4 py-3 font-medium">سمت عضو</th>
                <th className="px-4 py-3 font-medium">وضعیت</th>
                <th className="px-4 py-3 font-medium">عملیات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {profiles.map((p) => {
                const profileCommittees = committeeIdsOf(p)
                  .map((id) => committees.find((committee) => committee.id === id))
                  .filter((committee): committee is Committee => Boolean(committee));
                return (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-bold text-slate-800">{p.full_name}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600" dir="ltr">{p.email}</td>
                    <td className="px-4 py-3"><Badge color={ROLE_COLORS[p.role]}>{ROLE_LABELS[p.role]}</Badge></td>
                    <td className="px-4 py-3 text-slate-600">
                      {profileCommittees.length > 0
                        ? profileCommittees.map((committee) => committee.name).join('، ')
                        : '—'}
                    </td>
                    <td className="px-4 py-3 text-slate-600">{members.find((member) => member.id === p.member_id)?.position || '—'}</td>
                    <td className="px-4 py-3"><Badge color={p.is_active ? '#059669' : '#94a3b8'}>{p.is_active ? 'فعال' : 'غیرفعال'}</Badge></td>
                    <td className="px-4 py-3">
                      <button
                        onClick={() => openEdit(p)}
                        disabled={p.id === current?.id}
                        className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-umsa-teal disabled:opacity-40"
                        title="ویرایش"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Create user */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="ساخت کاربر جدید">
        <form onSubmit={create} className="space-y-4">
          <Field label="نام و نام خانوادگی *">
            <Input required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
          </Field>
          <Field label="ایمیل *">
            <Input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} dir="ltr" className="text-left" />
          </Field>
          <Field label="رمز عبور *">
            <Input type="password" required minLength={6} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} dir="ltr" className="text-left" />
          </Field>
          <Field label="سطح دسترسی">
            <Select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
              {(Object.keys(ROLE_LABELS) as Role[]).map((r) => (
                <option key={r} value={r}>{ROLE_LABELS[r]}</option>
              ))}
            </Select>
          </Field>
          <Field label="کمیته‌ها / گروه‌های کاری" hint="برای مسئول کمیته حداقل یک مورد انتخاب کنید.">
            <CommitteeMultiSelect
              committees={committees}
              value={form.committee_ids}
              onChange={(ids) => setForm({ ...form, committee_ids: ids, committee_id: ids[0] ?? '' })}
            />
          </Field>
          <Field label="اتصال به عضو (برای عضو عادی)">
            <Select value={form.member_id} onChange={(e) => setForm({ ...form, member_id: e.target.value })}>
              <option value="">بدون اتصال</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>{m.first_name} {m.last_name}</option>
              ))}
            </Select>
          </Field>
          <Field label="سمت عضو متصل" hint="سمت فقط برای پرونده عضو متصل ذخیره می‌شود.">
            <Input value={form.position} disabled={!form.member_id} onChange={(e) => setForm({ ...form, position: e.target.value })} placeholder="مثال: دبیر کمیته" />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>انصراف</Button>
            <Button type="submit" loading={saving}>ساخت کاربر</Button>
          </div>
        </form>
      </Modal>

      {/* Edit user */}
      <Modal open={!!editTarget} onClose={() => setEditTarget(null)} title="ویرایش کاربر">
        {editTarget && (
          <div className="space-y-4">
            <div className="text-sm text-slate-600">
              {editTarget.full_name} — <span className="font-mono text-xs" dir="ltr">{editTarget.email}</span>
            </div>
            <Field label="سطح دسترسی">
              <Select value={editTarget.role} onChange={(e) => setEditTarget({ ...editTarget, role: e.target.value as Role })}>
                {(Object.keys(ROLE_LABELS) as Role[]).map((r) => (
                  <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                ))}
              </Select>
            </Field>
            <Field label="کمیته‌ها / گروه‌های کاری">
              <CommitteeMultiSelect
                committees={committees}
                value={committeeIdsOf(editTarget)}
                onChange={(ids) => setEditTarget({
                  ...editTarget,
                  committee_id: ids[0] ?? null,
                  committee_ids: ids,
                })}
              />
            </Field>
            <Field label="اتصال به عضو">
              <Select value={editTarget.member_id ?? ''} onChange={(e) => {
                const memberId = e.target.value || null;
                setEditTarget({ ...editTarget, member_id: memberId });
                setPosition(members.find((member) => member.id === memberId)?.position ?? '');
              }}>
                <option value="">بدون اتصال</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>{m.first_name} {m.last_name}</option>
                ))}
              </Select>
            </Field>
            <Field label="سمت عضو متصل" hint="سمت پرونده عضو متصل توسط مدیر ویرایش می‌شود.">
              <Input value={position} disabled={!editTarget.member_id} onChange={(e) => setPosition(e.target.value)} placeholder="مثال: مسئول کمیته" />
            </Field>
            <label className="flex items-center gap-2 text-sm text-slate-600">
              <input
                type="checkbox"
                checked={editTarget.is_active}
                onChange={(e) => setEditTarget({ ...editTarget, is_active: e.target.checked })}
                className="h-4 w-4 accent-umsa-teal"
              />
              حساب فعال
            </label>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setEditTarget(null)}>انصراف</Button>
              <Button onClick={saveEdit} loading={saving}>ذخیره</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
