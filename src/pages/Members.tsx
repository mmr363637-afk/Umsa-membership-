import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, Pencil, Plus, Search, Trash2, Upload } from 'lucide-react';
import XlsxPopulate from 'xlsx-populate/browser/xlsx-populate-no-encryption.min.js';
import Papa from 'papaparse';
import { Avatar, Badge, Button, CommitteeMultiSelect, ConfirmDialog, EmptyState, Field, Input, Modal, Select, Spinner, toast } from '../components/ui';
import { createMember, deleteMember, importMembers, listCommittees, listMembers, updateMember } from '../lib/db';
import type { Committee, Member, NewMember } from '../lib/types';
import { downloadBlob, toEnDigits, toFaDigits, uid } from '../lib/utils';
import { uploadImage } from '../lib/storage';
import { useAuthStore } from '../store/authStore';
import { can, canManageMember, committeeIdsOf, sharesProfileCommittee } from '../lib/permissions';

const emptyForm: NewMember = {
  first_name: '', last_name: '', first_name_en: '', last_name_en: '', student_number: '', membership_number: '',
  entry_year: '', phone: '', email: '', avatar_url: '', committee_id: null, committee_ids: [],
  position: '', is_active: true, bio: '',
};

export default function Members() {
  const { profile } = useAuthStore();
  const canManage = can(profile, 'members.manage')
    && (profile?.role !== 'committee_head' || committeeIdsOf(profile).length > 0);
  const [members, setMembers] = useState<Member[]>([]);
  const [committees, setCommittees] = useState<Committee[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [committeeFilter, setCommitteeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Member | null>(null);
  const [form, setForm] = useState<NewMember>(emptyForm);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Member | null>(null);
  const [importing, setImporting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => () => {
    if (avatarPreview.startsWith('blob:')) URL.revokeObjectURL(avatarPreview);
  }, [avatarPreview]);

  const load = async (showSpinner = true) => {
    if (showSpinner) setLoading(true);
    try {
      const [m, c] = await Promise.all([listMembers(), listCommittees()]);
      setMembers(m);
      setCommittees(c);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در بارگذاری', 'error');
    } finally {
      if (showSpinner) setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const scopedMembers = useMemo(() => {
    // Ordinary members have read-only directory access. Committee heads keep
    // their existing committee scope; management remains a separate permission.
    if (profile?.role === 'committee_head') {
      return members.filter((member) => member.id === profile.member_id || sharesProfileCommittee(profile, member));
    }
    return members;
  }, [members, profile]);

  const visibleCommittees = profile?.role === 'committee_head'
    ? committees.filter((committee) => committeeIdsOf(profile).includes(committee.id))
    : committees;

  const filtered = useMemo(() => {
    const q = toEnDigits(search.trim().toLocaleLowerCase());
    return scopedMembers.filter((m) => {
      if (committeeFilter && !committeeIdsOf(m).includes(committeeFilter)) return false;
      if (statusFilter === 'active' && !m.is_active) return false;
      if (statusFilter === 'inactive' && m.is_active) return false;
      if (q) {
        const hay = `${m.first_name} ${m.last_name} ${m.first_name_en ?? ''} ${m.last_name_en ?? ''} ${toEnDigits(m.student_number)} ${toEnDigits(m.membership_number)} ${toEnDigits(m.phone)}`.toLocaleLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scopedMembers, search, committeeFilter, statusFilter]);

  const openCreate = () => {
    setEditing(null);
    setAvatarFile(null);
    setAvatarPreview('');
    const initialCommittees = profile?.role === 'committee_head'
      ? committeeIdsOf(profile).slice(0, 1)
      : [];
    setForm({
      ...emptyForm,
      committee_id: initialCommittees[0] ?? null,
      committee_ids: initialCommittees,
    });
    setFormOpen(true);
  };

  const openEdit = (m: Member) => {
    if (!canManageMember(profile, m)) return;
    setEditing(m);
    setAvatarFile(null);
    setAvatarPreview('');
    const memberCommittees = committeeIdsOf(m);
    setForm({
      first_name: m.first_name, last_name: m.last_name,
      first_name_en: m.first_name_en ?? '', last_name_en: m.last_name_en ?? '',
      student_number: m.student_number, membership_number: m.membership_number, entry_year: m.entry_year, phone: m.phone,
      email: m.email, avatar_url: m.avatar_url,
      committee_id: memberCommittees[0] ?? null, committee_ids: memberCommittees,
      position: m.position, is_active: m.is_active, bio: m.bio,
    });
    setFormOpen(true);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (editing && !canManageMember(profile, editing)) {
      toast('شما به این عضو دسترسی ندارید', 'error');
      return;
    }
    const selectedCommitteeIds = committeeIdsOf(form);
    const profileCommitteeIds = committeeIdsOf(profile);
    const originalCommitteeIds = editing ? committeeIdsOf(editing) : [];
    const assignmentChanged = selectedCommitteeIds.length !== originalCommitteeIds.length
      || selectedCommitteeIds.some((id) => !originalCommitteeIds.includes(id));
    if (profile?.role === 'committee_head' && editing && assignmentChanged) {
      toast('تغییر کمیته‌های عضو فقط توسط مدیر انجمن امکان‌پذیر است', 'error');
      return;
    }
    if (profile?.role === 'committee_head' && !editing
      && (selectedCommitteeIds.length === 0 || selectedCommitteeIds.some((id) => !profileCommitteeIds.includes(id)))) {
      toast('عضو باید تنها در کمیته‌های تحت مدیریت شما ثبت شود', 'error');
      return;
    }
    setSaving(true);
    try {
      const payload: NewMember = {
        ...form,
        committee_id: selectedCommitteeIds[0] ?? null,
        committee_ids: selectedCommitteeIds,
      };
      const memberId = editing?.id ?? uid();
      if (avatarFile) {
        payload.avatar_url = await uploadImage(avatarFile, 'avatars', {
          memberId,
          committeeId: profile?.role === 'committee_head'
            ? selectedCommitteeIds.find((id) => profileCommitteeIds.includes(id)) ?? null
            : payload.committee_id,
        });
      }
      if (editing) {
        await updateMember(editing.id, payload);
        const savedMember = { ...editing, ...payload };
        setMembers((current) => current.map((member) => member.id === editing.id ? savedMember : member));
        toast('عضو به‌روزرسانی شد');
      } else {
        const savedMember = await createMember(payload, memberId);
        setMembers((current) => [savedMember, ...current]);
        toast('عضو جدید ثبت شد');
      }
      setFormOpen(false);
      setAvatarFile(null);
      setAvatarPreview('');
      await load(false);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در ذخیره', 'error');
    } finally {
      setSaving(false);
    }
  };

  const doDelete = async () => {
    if (!deleteTarget || !canManageMember(profile, deleteTarget)) return;
    try {
      await deleteMember(deleteTarget.id);
      toast('عضو حذف شد');
      setDeleteTarget(null);
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در حذف', 'error');
    }
  };

  // ─── Excel / CSV import ──────────────────────────────────────────────────
  const downloadTemplate = async () => {
    const workbook = await XlsxPopulate.fromBlankAsync();
    const sheet = workbook.sheet(0);
    sheet.cell('A1').value([['نام', 'نام خانوادگی', 'نام انگلیسی', 'نام خانوادگی انگلیسی', 'شماره دانشجویی', 'شماره عضویت', 'ورودی', 'شماره تماس', 'ایمیل', 'کمیته', 'سمت']]);
    sheet.cell('A2').value([['مهدی', 'محمد رحیمی', 'Mahdi', 'Mohammad Rahimi', '9912345', 'UMSA-001', '1399', '09123456789', '', 'SCOME', 'عضو']]);
    const output = await workbook.outputAsync();
    const blob = output instanceof Blob
      ? output
      : new Blob([output as ArrayBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    downloadBlob(blob, 'umsa-members-template.xlsx');
  };

  const handleImportFile = async (file: File) => {
    setImporting(true);
    try {
      let rows: Record<string, unknown>[];
      if (file.name.toLowerCase().endsWith('.csv')) {
        const parsed = Papa.parse<Record<string, string>>(await file.text(), {
          header: true,
          skipEmptyLines: true,
        });
        if (parsed.errors.length > 0) throw new Error('فایل CSV خوانده نشد؛ قالب آن را بررسی کنید.');
        rows = parsed.data;
      } else {
        const workbook = await XlsxPopulate.fromDataAsync(await file.arrayBuffer());
        const values = workbook.sheet(0).usedRange().value() as unknown[][];
        const headers = (values[0] ?? []).map((header) => String(header ?? '').trim());
        rows = values.slice(1)
          .filter((row) => row.some((cell) => String(cell ?? '').trim() !== ''))
          .map((row) => Object.fromEntries(headers.map((header, index) => [header, row[index] ?? ''])));
      }
      const find = (row: Record<string, unknown>, keys: string[]) => {
        for (const k of keys) {
          const v = row[k];
          if (v !== undefined && v !== null && String(v).trim() !== '') return String(v).trim();
        }
        return '';
      };
      const parsed: NewMember[] = rows
        .map((row) => {
          const committeeNames = find(row, ['کمیته', 'committee', 'Committee'])
            .split(/[,،;]/).map((name) => name.trim()).filter(Boolean);
          const matchedCommittees = committees.filter((committee) => committeeNames.some(
            (name) => committee.name === name || committee.name_fa === name,
          ));
          const allowedIds = profile?.role === 'committee_head' ? committeeIdsOf(profile) : null;
          const committeeIds = (allowedIds
            ? matchedCommittees.filter((committee) => allowedIds.includes(committee.id))
            : matchedCommittees).map((committee) => committee.id);
          const initialIds = committeeIds.length > 0
            ? committeeIds
            : allowedIds?.slice(0, 1) ?? [];
          return {
            first_name: find(row, ['نام', 'first_name', 'FirstName']),
            last_name: find(row, ['نام خانوادگی', 'last_name', 'LastName']),
            first_name_en: find(row, ['نام انگلیسی', 'first_name_en', 'FirstNameEn', 'EnglishFirstName']),
            last_name_en: find(row, ['نام خانوادگی انگلیسی', 'last_name_en', 'LastNameEn', 'EnglishLastName']),
            student_number: find(row, ['شماره دانشجویی', 'student_number', 'StudentNumber']),
            membership_number: find(row, ['شماره عضویت', 'membership_number', 'MembershipNumber']),
            entry_year: find(row, ['ورودی', 'entry_year', 'EntryYear']),
            phone: find(row, ['شماره تماس', 'phone', 'Phone', 'موبایل']),
            email: find(row, ['ایمیل', 'email', 'Email']),
            avatar_url: '',
            committee_id: initialIds[0] ?? null,
            committee_ids: initialIds,
            position: find(row, ['سمت', 'position', 'Position']),
            is_active: true,
            bio: '',
          };
        })
        .filter((r) => r.first_name || r.last_name);
      if (parsed.length === 0) {
        toast('ردیف معتبری در فایل یافت نشد', 'error');
        return;
      }
      const res = await importMembers(parsed);
      toast(`وارد شد: ${toFaDigits(res.inserted)} عضو — رد شد (تکراری): ${toFaDigits(res.skipped)}`);
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در ورود فایل', 'error');
    } finally {
      setImporting(false);
    }
  };

  if (loading) return <div className="flex justify-center py-20"><Spinner /></div>;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-umsa-navy">مدیریت اعضا</h1>
          <p className="mt-1 text-sm text-slate-500">{toFaDigits(filtered.length)} عضو</p>
        </div>
        {canManage && (
          <div className="flex flex-wrap gap-2">
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleImportFile(f);
                e.target.value = '';
              }}
            />
            <Button variant="secondary" onClick={downloadTemplate}>
              <Download className="h-4 w-4" /> قالب Excel
            </Button>
            <Button variant="secondary" onClick={() => fileRef.current?.click()} loading={importing}>
              <Upload className="h-4 w-4" /> ورود Excel/CSV
            </Button>
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" /> عضو جدید
            </Button>
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-3">
        <div className="relative min-w-[220px] flex-1">
          <Search className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="جست‌وجو بر اساس نام، شماره دانشجویی، عضویت یا تماس…"
            className="pr-9"
          />
        </div>
        <Select value={committeeFilter} onChange={(e) => setCommitteeFilter(e.target.value)} className="w-44">
          <option value="">همه کمیته‌ها</option>
          {visibleCommittees.map((c) => (
            <option key={c.id} value={c.id}>{c.name} — {c.name_fa}</option>
          ))}
        </Select>
        <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="w-36">
          <option value="">همه</option>
          <option value="active">فعال</option>
          <option value="inactive">غیرفعال</option>
        </Select>
      </div>

      {/* Table */}
      {filtered.length === 0 ? (
        <EmptyState
          title="عضوی یافت نشد"
          description={scopedMembers.length === 0 ? 'عضوی برای نمایش وجود ندارد. می‌توانید عضو جدید اضافه کنید یا از Excel وارد کنید.' : 'نتیجه‌ای برای جست‌وجوی شما وجود ندارد.'}
          action={canManage ? <Button onClick={openCreate}><Plus className="h-4 w-4" /> عضو جدید</Button> : undefined}
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full min-w-[900px] text-sm">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50 text-right text-xs text-slate-500">
                <th className="px-4 py-3 font-medium">عضو</th>
                <th className="px-4 py-3 font-medium">شماره دانشجویی</th>
                <th className="px-4 py-3 font-medium">شماره عضویت</th>
                <th className="px-4 py-3 font-medium">ورودی</th>
                <th className="px-4 py-3 font-medium">کمیته</th>
                <th className="px-4 py-3 font-medium">سمت</th>
                <th className="px-4 py-3 font-medium">وضعیت</th>
                {canManage && <th className="px-4 py-3 font-medium">عملیات</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {filtered.map((m) => {
                const memberCommittees = committeeIdsOf(m)
                  .map((id) => committees.find((committee) => committee.id === id))
                  .filter((committee): committee is Committee => Boolean(committee));
                return (
                  <tr key={m.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <Link to={`/members/${m.id}`} className="flex items-center gap-3">
                        <Avatar name={`${m.first_name} ${m.last_name}`} src={m.avatar_url} />
                        <div>
                          <div className="font-bold text-slate-800">{m.first_name} {m.last_name}</div>
                          {(m.first_name_en || m.last_name_en) && <div className="text-xs text-slate-500" dir="ltr">{`${m.first_name_en ?? ''} ${m.last_name_en ?? ''}`.trim()}</div>}
                          <div className="text-xs text-slate-400">{m.phone || '—'}</div>
                        </div>
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{m.student_number || '—'}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600" dir="ltr">{m.membership_number || '—'}</td>
                    <td className="px-4 py-3 text-slate-600">{m.entry_year || '—'}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {memberCommittees.length > 0
                          ? memberCommittees.map((committee) => <Badge key={committee.id} color={committee.color}>{committee.name}</Badge>)
                          : <span className="text-slate-400">—</span>}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{m.position || '—'}</td>
                    <td className="px-4 py-3">
                      <Badge color={m.is_active ? '#059669' : '#94a3b8'}>{m.is_active ? 'فعال' : 'غیرفعال'}</Badge>
                    </td>
                    {canManage && (
                      <td className="px-4 py-3">
                        {canManageMember(profile, m) ? (
                          <div className="flex gap-1">
                            <button onClick={() => openEdit(m)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-umsa-teal" title="ویرایش">
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button onClick={() => setDeleteTarget(m)} className="rounded-lg p-2 text-slate-500 hover:bg-red-50 hover:text-red-600" title="حذف">
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        ) : <span className="text-slate-400">—</span>}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Create/Edit modal */}
      <Modal open={formOpen} onClose={() => setFormOpen(false)} title={editing ? 'ویرایش عضو' : 'ثبت عضو جدید'} wide>
        <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
          <Field label="نام *">
            <Input required value={form.first_name} onChange={(e) => setForm({ ...form, first_name: e.target.value })} />
          </Field>
          <Field label="نام خانوادگی *">
            <Input required value={form.last_name} onChange={(e) => setForm({ ...form, last_name: e.target.value })} />
          </Field>
          <Field label="نام انگلیسی" hint="برای گواهی انگلیسی">
            <Input dir="ltr" value={form.first_name_en ?? ''} onChange={(e) => setForm({ ...form, first_name_en: e.target.value })} placeholder="Mahdi" />
          </Field>
          <Field label="نام خانوادگی انگلیسی" hint="برای گواهی انگلیسی">
            <Input dir="ltr" value={form.last_name_en ?? ''} onChange={(e) => setForm({ ...form, last_name_en: e.target.value })} placeholder="Mohammad Rahimi" />
          </Field>
          <Field label="شماره دانشجویی">
            <Input value={form.student_number} onChange={(e) => setForm({ ...form, student_number: e.target.value })} />
          </Field>
          <Field label="شماره عضویت">
            <Input value={form.membership_number} onChange={(e) => setForm({ ...form, membership_number: e.target.value })} placeholder="UMSA-001" dir="ltr" className="text-left" />
          </Field>
          <Field label="ورودی">
            <Input value={form.entry_year} onChange={(e) => setForm({ ...form, entry_year: e.target.value })} placeholder="۱۴۰۳" />
          </Field>
          <Field label="شماره تماس">
            <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </Field>
          <Field label="ایمیل">
            <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} dir="ltr" className="text-left" />
          </Field>
          <Field label="کمیته‌ها / گروه‌های کاری" hint="می‌توانید عضو را در چند کمیته یا گروه کاری عضو کنید.">
            <CommitteeMultiSelect
              committees={visibleCommittees}
              value={committeeIdsOf(form)}
              disabled={profile?.role === 'committee_head' && Boolean(editing)}
              onChange={(ids) => setForm({ ...form, committee_ids: ids, committee_id: ids[0] ?? null })}
            />
          </Field>
          <Field label="سمت / مسئولیت">
            <Input value={form.position} onChange={(e) => setForm({ ...form, position: e.target.value })} placeholder="مثال: مسئول کمیته، عضو" />
          </Field>
          <Field label="تصویر پروفایل" hint="JPG یا PNG، حداکثر ۵ مگابایت">
            <div className="space-y-2">
              <div className="flex items-center gap-3">
                <Avatar name={`${form.first_name} ${form.last_name}`} src={avatarPreview || form.avatar_url} size="lg" />
                <span className="text-xs text-slate-500">پیش‌نمایش تصویر انتخاب‌شده</span>
              </div>
              <input
                type="file"
                accept="image/jpeg,image/png"
                className="block w-full text-xs text-slate-500 file:ml-3 file:rounded-lg file:border-0 file:bg-umsa-tealLight file:px-3 file:py-2 file:text-sm file:font-medium file:text-umsa-tealDark"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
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
              <Input value={form.avatar_url.startsWith('data:') ? '' : form.avatar_url} onChange={(e) => setForm({ ...form, avatar_url: e.target.value })} dir="ltr" className="text-left" placeholder="یا نشانی تصویر را وارد کنید" />
            </div>
          </Field>
          <Field label="وضعیت">
            <Select value={form.is_active ? 'active' : 'inactive'} onChange={(e) => setForm({ ...form, is_active: e.target.value === 'active' })}>
              <option value="active">فعال</option>
              <option value="inactive">غیرفعال</option>
            </Select>
          </Field>
          <Field label="درباره عضو" className="sm:col-span-2">
            <Input value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} />
          </Field>
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button type="button" variant="secondary" onClick={() => setFormOpen(false)}>انصراف</Button>
            <Button type="submit" loading={saving}>{editing ? 'ذخیره تغییرات' : 'ثبت عضو'}</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={doDelete}
        title="حذف عضو"
        message={`عضو «${deleteTarget?.first_name} ${deleteTarget?.last_name}» و سوابق مرتبط حذف شود؟ این عمل قابل بازگشت نیست.`}
        confirmLabel="حذف"
      />
    </div>
  );
}
