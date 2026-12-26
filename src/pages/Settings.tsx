import { useRef, useState } from 'react';
import { Database, Download, RefreshCw, ShieldCheck, Trash2, Upload } from 'lucide-react';
import { Button, Card, CardHeader, ConfirmDialog, toast } from '../components/ui';
import { clearAllData, exportAll, importAll, isSupabaseConfigured, seedBaseData, seedDemoData } from '../lib/db';
import type { DbState } from '../lib/types';
import { downloadText, todayIso } from '../lib/utils';
import { useAuthStore } from '../store/authStore';
import { can } from '../lib/permissions';

const EMPTY_STATE: DbState = {
  committees: [], members: [], activities: [], activity_people: [],
  evaluation_criteria: [], evaluation_scores: [], templates: [],
  certificates: [], records: [], cards: [], profiles: [], card_requests: [], messages: [],
};

export default function Settings() {
  const { profile } = useAuthStore();
  const allowed = can(profile, 'settings.manage') && can(profile, 'backup.manage');
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<'seed' | 'clear' | 'import' | null>(null);
  const [pendingImport, setPendingImport] = useState<DbState | null>(null);

  if (!allowed) {
    return <Card className="p-8 text-center text-sm text-slate-500">شما به تنظیمات و نسخه پشتیبان دسترسی ندارید.</Card>;
  }

  const downloadBackup = async () => {
    setBusy(true);
    try {
      const state = await exportAll();
      downloadText(JSON.stringify(state, null, 2), `umsa-backup-${todayIso()}.json`);
      toast('نسخه پشتیبان دانلود شد');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در تهیه پشتیبان', 'error');
    } finally {
      setBusy(false);
    }
  };

  const readImport = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text()) as DbState;
      const required: (keyof DbState)[] = ['committees', 'members', 'activities', 'templates', 'certificates', 'profiles'];
      if (!required.every((key) => Array.isArray(parsed[key]))) {
        throw new Error('ساختار فایل پشتیبان معتبر نیست');
      }
      setPendingImport({ ...EMPTY_STATE, ...parsed });
      setConfirm('import');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'فایل پشتیبان خوانده نشد', 'error');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const runAction = async () => {
    setBusy(true);
    try {
      if (confirm === 'seed') {
        if (isSupabaseConfigured) {
          await seedBaseData();
          toast('تنظیمات پایه ساخته شد');
        } else {
          await seedDemoData();
          toast('داده‌های آزمایشی بارگذاری شد');
        }
      } else if (confirm === 'clear') {
        await clearAllData();
        toast('تمام داده‌ها پاک شد');
      } else if (confirm === 'import' && pendingImport) {
        await importAll(pendingImport);
        toast(isSupabaseConfigured ? 'داده‌های انجمن از پشتیبان بازیابی/ادغام شد' : 'داده‌ها از پشتیبان بازیابی شد');
        setPendingImport(null);
      }
      setConfirm(null);
      window.location.reload();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در عملیات', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-black text-umsa-navy">تنظیمات و پشتیبانی</h1>
        <p className="mt-1 text-sm text-slate-500">مدیریت داده‌ها، نسخه پشتیبان و وضعیت اتصال</p>
      </div>

      <Card>
        <CardHeader title="وضعیت سامانه" />
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <div className="flex items-center gap-3 rounded-lg bg-slate-50 p-4">
            <Database className="h-6 w-6 text-umsa-teal" />
            <div>
              <div className="text-sm font-bold text-slate-800">{isSupabaseConfigured ? 'Supabase متصل است' : 'حالت محلی آزمایشی'}</div>
              <div className="mt-1 text-xs leading-6 text-slate-500">
                {isSupabaseConfigured
                  ? 'داده‌ها در دیتابیس ابری ذخیره می‌شوند.'
                  : 'داده‌ها فقط در این مرورگر ذخیره می‌شوند. برای استفاده رسمی Supabase را پیکربندی کنید.'}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-3 rounded-lg bg-emerald-50 p-4">
            <ShieldCheck className="h-6 w-6 text-emerald-600" />
            <div>
              <div className="text-sm font-bold text-emerald-800">پشتیبان‌گیری در دسترس</div>
              <div className="mt-1 text-xs leading-6 text-emerald-700">خروجی JSON تمام جداول و اطلاعات ضروری</div>
            </div>
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader title="نسخه پشتیبان" />
        <div className="space-y-4 p-5">
          <p className="text-sm leading-7 text-slate-600">
            قبل از هر تغییر عمده، یک نسخه پشتیبان دانلود کنید. فایل پشتیبان حاوی اطلاعات شخصی است؛ آن را در مکان امن نگهداری و در مخزن عمومی قرار ندهید. در Supabase، بازیابی به‌صورت ادغام انجام می‌شود و حساب‌های Auth تغییر نمی‌کنند.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={downloadBackup} loading={busy}><Download className="h-4 w-4" /> دانلود پشتیبان JSON</Button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) readImport(file);
              }}
            />
            <Button variant="secondary" onClick={() => fileRef.current?.click()}><Upload className="h-4 w-4" /> بازیابی از فایل</Button>
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader title="داده‌های آزمایشی و پاک‌سازی" />
        <div className="space-y-4 p-5">
          <p className="text-sm leading-7 text-slate-600">
            داده‌های نمونه فقط برای آزمایش رابط کاربری هستند. برای شروع کار واقعی، ابتدا پشتیبان بگیرید و سپس داده‌های آزمایشی را پاک کنید. در حالت Supabase، داده‌های واقعی و آزمایشی باید جداگانه مدیریت شوند.
          </p>
          <div className="flex flex-wrap gap-2">
            {isSupabaseConfigured ? (
              <Button variant="secondary" onClick={() => setConfirm('seed')}><RefreshCw className="h-4 w-4" /> ایجاد تنظیمات پایه</Button>
            ) : (
              <Button variant="secondary" onClick={() => setConfirm('seed')}><RefreshCw className="h-4 w-4" /> بارگذاری داده آزمایشی</Button>
            )}
            <Button variant="danger" onClick={() => setConfirm('clear')}><Trash2 className="h-4 w-4" /> پاک‌کردن همه داده‌ها</Button>
          </div>
        </div>
      </Card>

      {!isSupabaseConfigured && (
        <Card className="border-amber-200 bg-amber-50">
          <div className="p-5 text-sm leading-7 text-amber-800">
            <div className="font-bold">برای استفاده واقعی، Supabase را فعال کنید</div>
            <div className="mt-1">فایل <code dir="ltr">.env.local</code> را بر اساس <code dir="ltr">.env.example</code> کامل کنید و اسکریپت <code dir="ltr">supabase/schema.sql</code> را در پروژه خود اجرا نمایید. کلید سرویس (service role) هرگز در کد سمت مرورگر قرار نگیرد.</div>
          </div>
        </Card>
      )}

      <ConfirmDialog
        open={confirm === 'seed'}
        onClose={() => setConfirm(null)}
        onConfirm={runAction}
        title="بارگذاری داده آزمایشی"
        message={isSupabaseConfigured
          ? 'تنظیمات پایه (کمیته‌ها و قالب‌های گواهی) فقط در صورت خالی بودن ساخته می‌شود؛ اطلاعات شخصی اضافه نمی‌شود.'
          : 'داده‌های فعلی جایگزین داده‌های نمونه می‌شوند. برای جلوگیری از از دست رفتن اطلاعات واقعی، ابتدا پشتیبان بگیرید.'}
        confirmLabel={isSupabaseConfigured ? 'ایجاد تنظیمات پایه' : 'بارگذاری نمونه'}
        loading={busy}
      />
      <ConfirmDialog
        open={confirm === 'clear'}
        onClose={() => setConfirm(null)}
        onConfirm={runAction}
        title="پاک‌کردن همه داده‌ها"
        message={isSupabaseConfigured
          ? 'داده‌های انجمن (اعضا، فعالیت‌ها، گواهی‌ها و کارت‌ها) پاک می‌شوند؛ حساب‌های کاربری Supabase باقی می‌مانند.'
          : 'تمام اعضا، فعالیت‌ها، گواهی‌ها، کارت‌ها و کاربران محلی پاک می‌شوند. این عمل قابل بازگشت نیست مگر با پشتیبان.'}
        confirmLabel="پاک‌کردن"
        loading={busy}
      />
      <ConfirmDialog
        open={confirm === 'import'}
        onClose={() => { setConfirm(null); setPendingImport(null); }}
        onConfirm={runAction}
        title="بازیابی نسخه پشتیبان"
        message="داده‌های فعلی با محتوای فایل جایگزین می‌شوند. حتماً از وضعیت فعلی پشتیبان داشته باشید."
        confirmLabel="بازیابی"
        loading={busy}
      />
    </div>
  );
}
