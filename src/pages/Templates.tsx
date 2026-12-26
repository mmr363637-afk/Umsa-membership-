import { useEffect, useRef, useState, type InputHTMLAttributes } from 'react';
import { FileBadge, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import { Badge, Button, Card, ConfirmDialog, EmptyState, Field, Input, Modal, Select, Spinner, Textarea, toast } from '../components/ui';
import { createTemplate, deleteTemplate, listTemplates, updateTemplate } from '../lib/db';
import type { CertificateTemplate, RecipientType, TemplateLayout, TextBlock } from '../lib/types';
import { CERTIFICATE_VARIABLES, RECIPIENT_TYPE_LABELS } from '../lib/types';
import { toFaDigits, uid } from '../lib/utils';
import { uploadImage } from '../lib/storage';
import { renderCertificate, type CertificateVariables } from '../lib/certificate';
import { useAuthStore } from '../store/authStore';
import { can } from '../lib/permissions';
import { getSecretarySignatureDataUrl } from '../lib/branding';
import { normalizeNumericDraft, numericDraftValue } from '../lib/numericInput';

const SAMPLE_VARS: CertificateVariables = {
  first_name: 'Mahdi',
  last_name: 'Mohammad Rahimi',
  full_name: 'Mahdi Mohammad Rahimi',
  first_name_en: 'Mahdi',
  last_name_en: 'Mohammad Rahimi',
  full_name_en: 'Mahdi Mohammad Rahimi',
  activity_title: 'Emergency Crash Cart & Resuscitation Preparedness Workshop',
  date: '23/06/2026',
  issue_date: '23/06/2026',
  role: 'Participant',
  duration: '8',
  committee: 'SCOME',
  location: 'Urmia',
  code: 'UMSA-XXXXXX',
  letter_number: '49055',
  membership_number: 'UMSA-001',
};

function newBlock(): TextBlock {
  return {
    id: uid(),
    text: 'متن جدید',
    x: 10, y: 40, width: 80,
    font_size: 36, font_family: 'vazir', color: '#1d3557',
    bold: false, italic: false, align: 'right', line_height: 1.7,
  };
}

type NumericInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & {
  value: number;
  onValueChange: (value: number) => void;
};

/** A controlled numeric editor that permits clearing, zero and decimals. */
function NumericInput({ value, onValueChange, ...props }: NumericInputProps) {
  const [draft, setDraft] = useState(String(value));
  const focused = useRef(false);

  useEffect(() => {
    if (!focused.current) setDraft(String(value));
  }, [value]);

  const commit = (raw: string) => {
    const parsed = numericDraftValue(raw);
    if (parsed === null) {
      // Empty and incomplete drafts must not silently become zero. Restore the
      // last valid position when the editor loses focus.
      setDraft(String(value));
      return;
    }
    onValueChange(parsed);
    setDraft(String(parsed));
  };

  return (
    <Input
      {...props}
      // A text input with a decimal keyboard accepts Persian digits as well as
      // Latin digits. The native number input silently rejects Persian digits.
      type="text"
      inputMode="decimal"
      dir="ltr"
      value={draft}
      onFocus={() => { focused.current = true; }}
      onChange={(event) => {
        const normalized = normalizeNumericDraft(event.target.value);
        // Ignore invalid characters rather than losing the previous draft.
        if (normalized === null) return;
        setDraft(normalized);
        // Do not turn an empty or incomplete input into zero. Complete values,
        // including zero and decimals, update the live preview immediately.
        const parsed = numericDraftValue(normalized);
        if (parsed !== null) onValueChange(parsed);
      }}
      onBlur={(event) => {
        focused.current = false;
        commit(event.target.value);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur();
      }}
    />
  );
}

export default function Templates() {
  const { profile } = useAuthStore();
  const canManage = can(profile, 'templates.manage');
  const [templates, setTemplates] = useState<CertificateTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<CertificateTemplate | null>(null);
  const [form, setForm] = useState<{ name: string; type: RecipientType | 'custom'; background_url: string; layout: TemplateLayout } | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<CertificateTemplate | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const bgFileRef = useRef<HTMLInputElement>(null);

  const load = async () => {
    setLoading(true);
    try {
      setTemplates(await listTemplates());
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در بارگذاری', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  // Live preview
  useEffect(() => {
    if (!form) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const secretarySignature = await getSecretarySignatureDataUrl();
        const canvas = await renderCertificate(
          { id: 'preview', name: form.name, type: form.type, background_url: form.background_url, layout: form.layout, is_default: editing?.is_default ?? false, created_at: '' },
          { ...SAMPLE_VARS, ...(secretarySignature ? { secretary_signature: secretarySignature } : {}) },
        );
        if (!cancelled) setPreviewUrl(canvas.toDataURL('image/png'));
      } catch {
        /* preview best-effort */
      }
    }, 350);
    return () => { cancelled = true; clearTimeout(t); };
  }, [form, editing]);

  const openCreate = () => {
    setEditing(null);
    setForm({
      name: '',
      type: 'custom',
      background_url: '',
      layout: {
        orientation: 'landscape',
        show_logos: true,
        qr: { x: 88, y: 78, size: 9, show: true },
        code: { x: 4, y: 90, show: true, font_size: 22, color: '#0b7285' },
        blocks: [newBlock()],
      },
    });
  };

  const openEdit = (t: CertificateTemplate) => {
    setEditing(t);
    setForm({ name: t.name, type: t.type, background_url: t.background_url, layout: JSON.parse(JSON.stringify(t.layout)) });
  };

  const save = async () => {
    if (!form || !form.name.trim()) {
      toast('نام قالب را وارد کنید', 'error');
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await updateTemplate(editing.id, form);
        toast('قالب به‌روزرسانی شد');
      } else {
        await createTemplate({ ...form, is_default: false });
        toast('قالب جدید ساخته شد');
      }
      setForm(null);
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
      await deleteTemplate(deleteTarget.id);
      toast('قالب حذف شد');
      setDeleteTarget(null);
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در حذف', 'error');
    }
  };

  const updateBlock = (id: string, patch: Partial<TextBlock>) => {
    if (!form) return;
    setForm({
      ...form,
      layout: {
        ...form.layout,
        blocks: form.layout.blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)),
      },
    });
  };

  const removeBlock = (id: string) => {
    if (!form) return;
    setForm({ ...form, layout: { ...form.layout, blocks: form.layout.blocks.filter((b) => b.id !== id) } });
  };

  const insertVariable = (blockId: string, key: string) => {
    const b = form?.layout.blocks.find((x) => x.id === blockId);
    if (!b) return;
    updateBlock(blockId, { text: `${b.text} {{${key}}}` });
  };

  if (loading) return <div className="flex justify-center py-20"><Spinner /></div>;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-umsa-navy">قالب‌های گواهی</h1>
          <p className="mt-1 text-sm text-slate-500">{toFaDigits(templates.length)} قالب</p>
        </div>
        {canManage && <Button onClick={openCreate}><Plus className="h-4 w-4" /> قالب جدید</Button>}
      </div>

      {templates.length === 0 ? (
        <EmptyState
          title="قالبی وجود ندارد"
          description="قالب گواهی بسازید، پس‌زمینه دلخواه آپلود کنید و متن‌ها را با متغیرهایی مثل نام، عنوان برنامه و تاریخ تنظیم کنید."
          action={canManage ? <Button onClick={openCreate}><Plus className="h-4 w-4" /> قالب جدید</Button> : undefined}
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {templates.map((t) => (
            <Card key={t.id} className="p-5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <FileBadge className="h-5 w-5 text-umsa-teal" />
                  <h3 className="text-base font-bold text-slate-800">{t.name}</h3>
                </div>
                {t.is_default && <Badge color="#0e8fa8">پیش‌فرض</Badge>}
              </div>
              <div className="mt-3 space-y-1 text-sm text-slate-500">
                <div>نوع: {t.type === 'custom' ? 'سفارشی' : RECIPIENT_TYPE_LABELS[t.type]}</div>
                <div>جهت: {t.layout.orientation === 'landscape' ? 'افقی' : 'عمودی'}</div>
                <div>{toFaDigits(t.layout.blocks.length)} بلوک متن</div>
                <div>{t.background_url ? 'پس‌زمینه سفارشی' : 'طرح داخلی UMSA'}</div>
              </div>
              {canManage && (
                <div className="mt-4 flex gap-2 border-t border-slate-100 pt-3">
                  <Button variant="secondary" size="sm" onClick={() => openEdit(t)}><Pencil className="h-4 w-4" /> ویرایش</Button>
                  <Button variant="ghost" size="sm" onClick={() => setDeleteTarget(t)} className="text-red-600 hover:bg-red-50"><Trash2 className="h-4 w-4" /> حذف</Button>
                </div>
              )}
            </Card>
          ))}
        </div>
      )}

      {/* Editor modal */}
      <Modal open={!!form} onClose={() => setForm(null)} title={editing ? 'ویرایش قالب گواهی' : 'قالب گواهی جدید'} wide>
        {form && (
          <div className="grid gap-6 lg:grid-cols-2">
            {/* Editor */}
            <div className="space-y-4">
              <Field label="نام قالب *">
                <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="مثال: گواهی حضور کارگاه" />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="نوع">
                  <Select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as RecipientType | 'custom' })}>
                    <option value="custom">سفارشی</option>
                    <option value="participant">شرکت‌کننده</option>
                    <option value="executive">عوامل اجرایی</option>
                    <option value="instructor">مدرس</option>
                  </Select>
                </Field>
                <Field label="جهت صفحه">
                  <Select value={form.layout.orientation} onChange={(e) => setForm({ ...form, layout: { ...form.layout, orientation: e.target.value as 'landscape' | 'portrait' } })}>
                    <option value="landscape">افقی (A4)</option>
                    <option value="portrait">عمودی (A4)</option>
                  </Select>
                </Field>
              </div>

              <Field label="پس‌زمینه (PNG/JPG — خالی = طرح داخلی UMSA)">
                <div className="flex gap-2">
                  <input
                    ref={bgFileRef}
                    type="file"
                    accept="image/png,image/jpeg,image/jpg"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (f) {
                        try {
                          const background_url = await uploadImage(f, 'backgrounds');
                          setForm({ ...form, background_url });
                        } catch (err) {
                          toast(err instanceof Error ? err.message : 'آپلود پس‌زمینه ناموفق بود', 'error');
                        }
                      }
                      e.target.value = '';
                    }}
                  />
                  <Button type="button" variant="secondary" size="sm" onClick={() => bgFileRef.current?.click()}>
                    <Upload className="h-4 w-4" /> آپلود پس‌زمینه
                  </Button>
                  {form.background_url && (
                    <Button type="button" variant="ghost" size="sm" onClick={() => setForm({ ...form, background_url: '' })} className="text-red-600">
                      حذف پس‌زمینه
                    </Button>
                  )}
                </div>
              </Field>

              <label className="flex items-center gap-2 text-sm text-slate-600">
                <input
                  type="checkbox"
                  checked={form.layout.show_logos}
                  onChange={(e) => setForm({ ...form, layout: { ...form.layout, show_logos: e.target.checked } })}
                  className="h-4 w-4 accent-umsa-teal"
                />
                نمایش طرح و لوگوی داخلی UMSA
              </label>

              <div className="rounded-xl border border-slate-200 p-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-sm font-bold text-slate-700">بلوک‌های متن</span>
                  <Button type="button" variant="secondary" size="sm" onClick={() => setForm({ ...form, layout: { ...form.layout, blocks: [...form.layout.blocks, newBlock()] } })}>
                    <Plus className="h-4 w-4" /> بلوک جدید
                  </Button>
                </div>
                <div className="max-h-72 space-y-3 overflow-y-auto pl-1">
                  {form.layout.blocks.map((b, idx) => (
                    <div key={b.id} className="rounded-lg bg-slate-50 p-3">
                      <div className="mb-2 flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-500">بلوک {toFaDigits(idx + 1)}</span>
                        <button type="button" onClick={() => removeBlock(b.id)} className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                      <Textarea value={b.text} onChange={(e) => updateBlock(b.id, { text: e.target.value })} className="min-h-[60px]" />
                      <div className="mt-2 flex flex-wrap gap-1">
                        {CERTIFICATE_VARIABLES.map((v) => (
                          <button
                            key={v.key}
                            type="button"
                            onClick={() => insertVariable(b.id, v.key)}
                            className="rounded-full bg-white px-2 py-0.5 text-[11px] font-medium text-umsa-tealDark ring-1 ring-slate-200 hover:bg-umsa-tealLight"
                          >
                            {v.label}
                          </button>
                        ))}
                      </div>
                      <div className="mt-3 grid grid-cols-3 gap-2">
                        <Field label="موقعیت X ٪">
                          <NumericInput aria-label={`موقعیت X بلوک ${idx + 1}`} min={0} max={100} value={b.x} onValueChange={(x) => updateBlock(b.id, { x })} />
                        </Field>
                        <Field label="موقعیت Y ٪">
                          <NumericInput aria-label={`موقعیت Y بلوک ${idx + 1}`} min={0} max={100} value={b.y} onValueChange={(y) => updateBlock(b.id, { y })} />
                        </Field>
                        <Field label="عرض ٪">
                          <NumericInput aria-label={`عرض بلوک ${idx + 1}`} min={5} max={100} value={b.width} onValueChange={(width) => updateBlock(b.id, { width })} />
                        </Field>
                        <Field label="اندازه فونت">
                          <NumericInput aria-label={`اندازه فونت بلوک ${idx + 1}`} min={10} max={200} value={b.font_size} onValueChange={(font_size) => updateBlock(b.id, { font_size })} />
                        </Field>
                        <Field label="فونت">
                          <Select value={b.font_family} onChange={(e) => updateBlock(b.id, { font_family: e.target.value })}>
                            <option value="vazir">وزیرمتن (فارسی)</option>
                            <option value="script">دست‌نویس (لاتین)</option>
                            <option value="sans">Tahoma / English sans</option>
                            <option value="serif">Georgia / English serif</option>
                          </Select>
                        </Field>
                        <Field label="رنگ">
                          <Input type="color" value={b.color} onChange={(e) => updateBlock(b.id, { color: e.target.value })} className="h-10 cursor-pointer p-1" />
                        </Field>
                        <Field label="چینش">
                          <Select value={b.align} onChange={(e) => updateBlock(b.id, { align: e.target.value as TextBlock['align'] })}>
                            <option value="right">راست</option>
                            <option value="center">وسط</option>
                            <option value="left">چپ</option>
                          </Select>
                        </Field>
                        <label className="flex items-center gap-1.5 self-end pb-2 text-sm text-slate-600">
                          <input type="checkbox" checked={b.bold} onChange={(e) => updateBlock(b.id, { bold: e.target.checked })} className="h-4 w-4 accent-umsa-teal" />
                          ضخیم
                        </label>
                        <label className="flex items-center gap-1.5 self-end pb-2 text-sm text-slate-600">
                          <input type="checkbox" checked={b.italic} onChange={(e) => updateBlock(b.id, { italic: e.target.checked })} className="h-4 w-4 accent-umsa-teal" />
                          ایتالیک
                        </label>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="flex items-center gap-2 text-sm text-slate-600">
                  <input
                    type="checkbox"
                    checked={form.layout.qr.show}
                    onChange={(e) => setForm({ ...form, layout: { ...form.layout, qr: { ...form.layout.qr, show: e.target.checked } } })}
                    className="h-4 w-4 accent-umsa-teal"
                  />
                  نمایش QR Code اعتبارسنجی
                </label>
                <label className="flex items-center gap-2 text-sm text-slate-600">
                  <input
                    type="checkbox"
                    checked={form.layout.code.show}
                    onChange={(e) => setForm({ ...form, layout: { ...form.layout, code: { ...form.layout.code, show: e.target.checked } } })}
                    className="h-4 w-4 accent-umsa-teal"
                  />
                  نمایش کد اعتبارسنجی
                </label>
              </div>

              <div className="grid grid-cols-3 gap-2 rounded-xl border border-slate-200 p-3">
                <Field label="QR موقعیت X">
                  <NumericInput aria-label="QR موقعیت X" min={0} max={100} value={form.layout.qr.x} onValueChange={(x) => setForm({ ...form, layout: { ...form.layout, qr: { ...form.layout.qr, x } } })} />
                </Field>
                <Field label="QR موقعیت Y">
                  <NumericInput aria-label="QR موقعیت Y" min={0} max={100} value={form.layout.qr.y} onValueChange={(y) => setForm({ ...form, layout: { ...form.layout, qr: { ...form.layout.qr, y } } })} />
                </Field>
                <Field label="اندازه QR">
                  <NumericInput aria-label="اندازه QR" min={1} max={50} value={form.layout.qr.size} onValueChange={(size) => setForm({ ...form, layout: { ...form.layout, qr: { ...form.layout.qr, size } } })} />
                </Field>
                <Field label="کد موقعیت X">
                  <NumericInput aria-label="کد موقعیت X" min={0} max={100} value={form.layout.code.x} onValueChange={(x) => setForm({ ...form, layout: { ...form.layout, code: { ...form.layout.code, x } } })} />
                </Field>
                <Field label="کد موقعیت Y">
                  <NumericInput aria-label="کد موقعیت Y" min={0} max={100} value={form.layout.code.y} onValueChange={(y) => setForm({ ...form, layout: { ...form.layout, code: { ...form.layout.code, y } } })} />
                </Field>
                <Field label="اندازه فونت کد">
                  <NumericInput aria-label="اندازه فونت کد" min={8} max={100} value={form.layout.code.font_size} onValueChange={(font_size) => setForm({ ...form, layout: { ...form.layout, code: { ...form.layout.code, font_size } } })} />
                </Field>
              </div>

              <div className="flex justify-end gap-2">
                <Button variant="secondary" onClick={() => setForm(null)}>انصراف</Button>
                <Button onClick={save} loading={saving}>ذخیره قالب</Button>
              </div>
            </div>

            {/* Preview */}
            <div>
              <div className="sticky top-0">
                <div className="mb-2 text-sm font-bold text-slate-700">پیش‌نمایش زنده</div>
                <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
                  {previewUrl ? (
                    <img src={previewUrl} alt="پیش‌نمایش گواهی" className="w-full" />
                  ) : (
                    <div className="flex h-64 items-center justify-center text-sm text-slate-400">در حال رندر…</div>
                  )}
                </div>
                <p className="mt-2 text-xs leading-6 text-slate-400">
                  پیش‌نمایش با داده‌های نمونه نمایش داده می‌شود. متغیرها هنگام صدور با اطلاعات واقعی جایگزین می‌شوند.
                </p>
              </div>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={doDelete}
        title="حذف قالب"
        message={`قالب «${deleteTarget?.name}» حذف شود؟ گواهی‌های صادرشده قبلی باقی می‌مانند.`}
        confirmLabel="حذف"
      />
    </div>
  );
}
