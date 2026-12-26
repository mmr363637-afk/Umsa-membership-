import { useEffect, useMemo, useRef, useState } from 'react';
import { Ban, Download, FileArchive, FileText, Pencil, Trash2 } from 'lucide-react';
import { Badge, Button, Card, ConfirmDialog, EmptyState, Field, Input, Modal, Select, Spinner, toast } from '../components/ui';
import { deleteCertificate, listActivities, listCertificates, listCommittees, listMembers, listTemplates, updateCertificate } from '../lib/db';
import type { Activity, Certificate, CertificateTemplate, Committee, Member, RecipientType } from '../lib/types';
import { RECIPIENT_TYPE_LABELS } from '../lib/types';
import { downloadBlob, toFaDigits, toJalali } from '../lib/utils';
import {
  batchToPngZip, batchToZip, canvasesToPdfBlob, canvasToPdfBlob, certificateFilename, renderCertificate,
  type CertificateVariables,
} from '../lib/certificate';
import { useAuthStore } from '../store/authStore';
import { canManageCertificate, committeeIdsOf } from '../lib/permissions';
import { getSecretarySignatureDataUrl } from '../lib/branding';

export default function Certificates() {
  const { profile } = useAuthStore();
  const [certificates, setCertificates] = useState<Certificate[]>([]);
  const [templates, setTemplates] = useState<CertificateTemplate[]>([]);
  const [activities, setActivities] = useState<Map<string, string>>(new Map());
  const [activityCommittees, setActivityCommittees] = useState<Map<string, string | null>>(new Map());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [voidTarget, setVoidTarget] = useState<Certificate | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Certificate | null>(null);
  const [editTarget, setEditTarget] = useState<Certificate | null>(null);
  const [editForm, setEditForm] = useState({ person_name: '', person_name_en: '', letter_number: '', template_id: '', recipient_type: 'participant' as RecipientType, role: '', issue_date: '', status: 'issued' as 'issued' | 'void' });
  const [typeFilter, setTypeFilter] = useState('');
  const directoryRef = useRef<{ members: Member[]; committees: Committee[]; activities: Activity[] } | null>(null);

  const load = async () => {
    setLoading(true);
    directoryRef.current = null;
    try {
      const [certs, acts, tpls] = await Promise.all([listCertificates(), listActivities(), listTemplates()]);
      setCertificates(certs);
      setTemplates(tpls);
      setActivities(new Map(acts.map((a) => [a.id, a.title])));
      setActivityCommittees(new Map(acts.map((a) => [a.id, a.committee_id])));
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در بارگذاری', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const scopedCertificates = useMemo(() => {
    if (profile?.role === 'member') return certificates.filter((c) => c.member_id === profile.member_id);
    if (profile?.role === 'committee_head') {
      const profileCommitteeIds = committeeIdsOf(profile);
      return certificates.filter((certificate) => {
        if (certificate.member_id === profile.member_id) return true;
        const committeeId = activityCommittees.get(certificate.activity_id ?? '');
        return Boolean(committeeId && profileCommitteeIds.includes(committeeId));
      });
    }
    return certificates;
  }, [certificates, activityCommittees, profile]);

  const filtered = useMemo(
    () => (typeFilter ? scopedCertificates.filter((c) => c.recipient_type === typeFilter) : scopedCertificates),
    [scopedCertificates, typeFilter],
  );

  const buildVars = async (cert: Certificate): Promise<CertificateVariables> => {
    if (!directoryRef.current) {
      const [members, committees, acts] = await Promise.all([listMembers(), listCommittees(), listActivities()]);
      directoryRef.current = { members, committees, activities: acts };
    }
    const { members, committees, activities: acts } = directoryRef.current;
    const member = members.find((m) => m.id === cert.member_id);
    const act = acts.find((a) => a.id === cert.activity_id);
    const committee = committees.find((c) => c.id === act?.committee_id);
    const parts = cert.person_name.split(' ');
    const memberEnglishName = [member?.first_name_en, member?.last_name_en]
      .filter((part): part is string => Boolean(part?.trim()))
      .join(' ')
      .trim();
    const certificateEnglishName = cert.person_name_en?.trim()
      || memberEnglishName
      || (!/[\u0600-\u06FF]/.test(cert.person_name) ? cert.person_name : '');
    const englishParts = certificateEnglishName.split(/\s+/).filter(Boolean);
    const englishFirstName = englishParts.shift() ?? '';
    const secretarySignature = await getSecretarySignatureDataUrl();
    return {
      first_name: member?.first_name ?? parts[0] ?? '',
      last_name: member?.last_name ?? parts.slice(1).join(' ') ?? '',
      full_name: cert.person_name,
      first_name_en: englishFirstName || member?.first_name_en || '',
      last_name_en: englishParts.join(' ') || member?.last_name_en || '',
      full_name_en: certificateEnglishName,
      activity_title: act?.title ?? '',
      date: act ? toJalali(act.date) : '',
      issue_date: cert.issue_date,
      role: cert.role,
      duration: act?.duration_hours ?? '',
      committee: committee?.name ?? '',
      location: act?.location ?? '',
      code: cert.code,
      letter_number: cert.letter_number ?? '',
      membership_number: member?.membership_number ?? '',
      ...(secretarySignature ? { secretary_signature: secretarySignature } : {}),
    };
  };

  const renderCert = async (cert: Certificate) => {
    const template = templates.find((t) => t.id === cert.template_id) ?? templates[0];
    if (!template) throw new Error('قالب گواهی یافت نشد');
    const vars = await buildVars(cert);
    return renderCertificate(template, vars);
  };

  const downloadOne = async (cert: Certificate) => {
    setBusy(cert.id);
    try {
      const canvas = await renderCert(cert);
      const blob = await canvasToPdfBlob(canvas);
      const actTitle = cert.activity_id ? activities.get(cert.activity_id) ?? 'برنامه' : 'برنامه';
      downloadBlob(blob, certificateFilename(cert.person_name, actTitle, cert.code));
      toast('گواهی دانلود شد');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در ساخت PDF', 'error');
    } finally {
      setBusy(null);
    }
  };

  const downloadBatch = async (mode: 'zip' | 'pdf' | 'pngzip') => {
    const certs = filtered.filter((c) => selected.has(c.id));
    if (certs.length === 0) {
      toast('گواهی‌ای انتخاب نشده است', 'error');
      return;
    }
    setBusy('batch');
    try {
      const renderItems = async function* () {
        for (const cert of certs) {
          const canvas = await renderCert(cert);
          const actTitle = cert.activity_id ? activities.get(cert.activity_id) ?? 'برنامه' : 'برنامه';
          yield { canvas, filename: certificateFilename(cert.person_name, actTitle, cert.code) };
        }
      };
      if (mode === 'zip') {
        downloadBlob(await batchToZip(renderItems()), 'umsa-certificates.zip');
      } else if (mode === 'pngzip') {
        downloadBlob(await batchToPngZip(renderItems()), 'umsa-certificates-png.zip');
      } else {
        const canvases = (async function* () {
          for await (const item of renderItems()) yield item.canvas;
        })();
        downloadBlob(await canvasesToPdfBlob(canvases), 'umsa-certificates.pdf');
      }
      toast(`${toFaDigits(certs.length)} گواهی آماده شد`);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در ساخت فایل گروهی', 'error');
    } finally {
      setBusy(null);
    }
  };

  const toggleSelect = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAll = () => {
    if (selected.size === filtered.length) setSelected(new Set());
    else setSelected(new Set(filtered.map((c) => c.id)));
  };

  const canEditCertificate = (cert: Certificate) => canManageCertificate(
    profile,
    cert.activity_id ? { committee_id: activityCommittees.get(cert.activity_id) ?? null } : null,
  );

  const openEdit = (cert: Certificate) => {
    if (!canEditCertificate(cert)) return;
    setEditTarget(cert);
    setEditForm({
      person_name: cert.person_name,
      person_name_en: cert.person_name_en ?? '',
      letter_number: cert.letter_number ?? '',
      template_id: cert.template_id ?? templates[0]?.id ?? '',
      recipient_type: cert.recipient_type,
      role: cert.role,
      issue_date: cert.issue_date,
      status: cert.status,
    });
  };

  const saveEdit = async () => {
    if (!editTarget || !canEditCertificate(editTarget)) return;
    if (!editForm.person_name.trim() || !editForm.template_id) {
      toast('نام گیرنده و قالب گواهی را وارد کنید', 'error');
      return;
    }
    if (!editForm.letter_number.trim()) {
      toast('شمارهٔ نامه گواهی را وارد کنید', 'error');
      return;
    }
    setBusy(editTarget.id);
    try {
      // The verification code is deliberately preserved on edit/reissue.
      await updateCertificate(editTarget.id, {
        person_name: editForm.person_name.trim(),
        person_name_en: editForm.person_name_en.trim(),
        letter_number: editForm.letter_number.trim(),
        template_id: editForm.template_id,
        recipient_type: editForm.recipient_type,
        role: editForm.role.trim() || RECIPIENT_TYPE_LABELS[editForm.recipient_type],
        issue_date: editForm.issue_date || editTarget.issue_date,
        status: editForm.status,
      });
      toast(editForm.status === 'issued'
        ? 'گواهی به‌روز شد و برای صدور مجدد آماده است'
        : 'تغییرات ذخیره شد؛ گواهی باطل باقی می‌ماند');
      setEditTarget(null);
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در ویرایش گواهی', 'error');
    } finally {
      setBusy(null);
    }
  };

  const doVoid = async () => {
    if (!voidTarget || !canEditCertificate(voidTarget)) return;
    try {
      await updateCertificate(voidTarget.id, { status: 'void' });
      toast('گواهی باطل شد');
      setVoidTarget(null);
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا', 'error');
    }
  };

  const doDelete = async () => {
    if (!deleteTarget || !canEditCertificate(deleteTarget)) return;
    try {
      await deleteCertificate(deleteTarget.id);
      toast('گواهی حذف شد');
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
          <h1 className="text-2xl font-black text-umsa-navy">گواهی‌های صادرشده</h1>
          <p className="mt-1 text-sm text-slate-500">{toFaDigits(filtered.length)} گواهی — {toFaDigits(selected.size)} انتخاب‌شده</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => downloadBatch('zip')} loading={busy === 'batch'} disabled={selected.size === 0}>
            <FileArchive className="h-4 w-4" /> دانلود ZIP
          </Button>
          <Button variant="secondary" onClick={() => downloadBatch('pdf')} loading={busy === 'batch'} disabled={selected.size === 0}>
            <FileText className="h-4 w-4" /> PDF چندصفحه‌ای
          </Button>
          <Button variant="secondary" onClick={() => downloadBatch('pngzip')} loading={busy === 'batch'} disabled={selected.size === 0}>
            <Download className="h-4 w-4" /> تصاویر ZIP
          </Button>
        </div>
      </div>

      <div className="flex gap-3">
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          <option value="">همه انواع</option>
          <option value="participant">شرکت‌کننده</option>
          <option value="executive">عوامل اجرایی</option>
          <option value="instructor">مدرس</option>
        </select>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="گواهی‌ای صادر نشده است"
          description="از پرونده هر فعالیت می‌توانید برای شرکت‌کنندگان، عوامل اجرایی و مدرسین گواهی صادر کنید."
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50 text-right text-xs text-slate-500">
                  <th className="px-4 py-3">
                    <input type="checkbox" checked={selected.size === filtered.length && filtered.length > 0} onChange={toggleAll} className="h-4 w-4 accent-umsa-teal" />
                  </th>
                  <th className="px-4 py-3 font-medium">گیرنده</th>
                  <th className="px-4 py-3 font-medium">برنامه</th>
                  <th className="px-4 py-3 font-medium">نوع</th>
                  <th className="px-4 py-3 font-medium">کد اعتبارسنجی</th>
                  <th className="px-4 py-3 font-medium">شمارهٔ نامه</th>
                  <th className="px-4 py-3 font-medium">تاریخ صدور</th>
                  <th className="px-4 py-3 font-medium">وضعیت</th>
                  <th className="px-4 py-3 font-medium">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {filtered.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <input type="checkbox" checked={selected.has(c.id)} onChange={() => toggleSelect(c.id)} className="h-4 w-4 accent-umsa-teal" />
                    </td>
                    <td className="px-4 py-3 font-bold text-slate-800">
                      <div>{c.person_name}</div>
                      {c.person_name_en && <div className="mt-0.5 text-xs font-normal text-slate-500" dir="ltr">{c.person_name_en}</div>}
                    </td>
                    <td className="px-4 py-3 text-slate-600">{c.activity_id ? activities.get(c.activity_id) ?? '—' : '—'}</td>
                    <td className="px-4 py-3 text-slate-600">{RECIPIENT_TYPE_LABELS[c.recipient_type]}</td>
                    <td className="px-4 py-3 font-mono text-xs text-umsa-tealDark" dir="ltr">{c.code}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600" dir="ltr">{c.letter_number || '—'}</td>
                    <td className="px-4 py-3 text-slate-600">{toJalali(c.issue_date)}</td>
                    <td className="px-4 py-3">
                      <Badge color={c.status === 'issued' ? '#059669' : '#dc2626'}>
                        {c.status === 'issued' ? 'معتبر' : 'باطل‌شده'}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex gap-1">
                        {canEditCertificate(c) && (
                          <button onClick={() => openEdit(c)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-umsa-teal" title="ویرایش و صدور مجدد">
                            <Pencil className="h-4 w-4" />
                          </button>
                        )}
                        <button onClick={() => downloadOne(c)} disabled={busy === c.id} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-umsa-teal" title="دانلود PDF">
                          <Download className="h-4 w-4" />
                        </button>
                        {canEditCertificate(c) && c.status === 'issued' && (
                          <button onClick={() => setVoidTarget(c)} className="rounded-lg p-2 text-slate-500 hover:bg-amber-50 hover:text-amber-600" title="ابطال">
                            <Ban className="h-4 w-4" />
                          </button>
                        )}
                        {canEditCertificate(c) && (
                          <button onClick={() => setDeleteTarget(c)} className="rounded-lg p-2 text-slate-500 hover:bg-red-50 hover:text-red-600" title="حذف">
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal open={!!editTarget} onClose={() => setEditTarget(null)} title="ویرایش و صدور مجدد گواهی" wide>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="نام گیرنده *">
            <Input value={editForm.person_name} onChange={(e) => setEditForm({ ...editForm, person_name: e.target.value })} />
          </Field>
          <Field label="نام انگلیسی گیرنده" hint="این مقدار در قالب‌های انگلیسی گواهی استفاده می‌شود.">
            <Input dir="ltr" value={editForm.person_name_en} onChange={(e) => setEditForm({ ...editForm, person_name_en: e.target.value })} placeholder="Mahdi Mohammad Rahimi" />
          </Field>
          <Field label="شمارهٔ نامه *">
            <Input dir="ltr" value={editForm.letter_number} onChange={(e) => setEditForm({ ...editForm, letter_number: e.target.value })} placeholder="مثال: 49055" />
          </Field>
          <Field label="نوع گیرنده">
            <Select value={editForm.recipient_type} onChange={(e) => {
              const recipient_type = e.target.value as RecipientType;
              setEditForm({ ...editForm, recipient_type, role: RECIPIENT_TYPE_LABELS[recipient_type] });
            }}>
              <option value="participant">شرکت‌کننده</option>
              <option value="executive">عوامل اجرایی</option>
              <option value="instructor">مدرس</option>
            </Select>
          </Field>
          <Field label="قالب گواهی *">
            <Select value={editForm.template_id} onChange={(e) => setEditForm({ ...editForm, template_id: e.target.value })}>
              <option value="">انتخاب کنید</option>
              {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </Select>
          </Field>
          <Field label="نقش درج‌شده">
            <Input value={editForm.role} onChange={(e) => setEditForm({ ...editForm, role: e.target.value })} />
          </Field>
          <Field label="تاریخ صدور">
            <Input type="date" value={editForm.issue_date} onChange={(e) => setEditForm({ ...editForm, issue_date: e.target.value })} />
          </Field>
          <Field label="وضعیت اعتبار">
            <Select value={editForm.status} onChange={(e) => setEditForm({ ...editForm, status: e.target.value as 'issued' | 'void' })}>
              <option value="issued">معتبر</option>
              <option value="void">باطل‌شده</option>
            </Select>
          </Field>
          <div className="flex items-end pb-2 text-xs leading-6 text-slate-500">
            کد اعتبارسنجی <span className="mx-1 font-mono" dir="ltr">{editTarget?.code}</span> بدون تغییر باقی می‌ماند.
          </div>
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button variant="secondary" onClick={() => setEditTarget(null)}>انصراف</Button>
            <Button onClick={saveEdit} loading={busy === editTarget?.id}>ذخیره و آماده صدور مجدد</Button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={!!voidTarget}
        onClose={() => setVoidTarget(null)}
        onConfirm={doVoid}
        title="ابطال گواهی"
        message={`گواهی «${voidTarget?.person_name}» با کد ${voidTarget?.code} باطل شود؟ پس از ابطال، صفحه اعتبارسنجی آن نامعتبر خواهد بود.`}
        confirmLabel="ابطال"
      />
      <ConfirmDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={doDelete}
        title="حذف گواهی"
        message="این گواهی به‌طور کامل حذف شود؟"
        confirmLabel="حذف"
      />
    </div>
  );
}
