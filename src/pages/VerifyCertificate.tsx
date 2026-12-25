import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { BadgeCheck, ShieldAlert } from 'lucide-react';
import { Card, Spinner } from '../components/ui';
import { verifyCertificatePublic } from '../lib/db';
import type { PublicCertificate } from '../lib/types';
import { RECIPIENT_TYPE_LABELS } from '../lib/types';
import { toJalali } from '../lib/utils';
import { assetUrl } from '../lib/assets';

export default function VerifyCertificate() {
  const { code } = useParams<{ code: string }>();
  const [cert, setCert] = useState<PublicCertificate | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const result = await verifyCertificatePublic(code ?? '');
        if (!result) setNotFound(true);
        else setCert(result);
      } catch {
        setNotFound(true);
      } finally {
        setLoading(false);
      }
    })();
  }, [code]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-umsa-tealLight via-white to-slate-100 px-4 py-10 font-vazir">
      <div className="w-full max-w-lg">
        <div className="mb-6 text-center">
          <img src={assetUrl('/logos/umsa.png')} alt="UMSA" className="mx-auto h-16 w-16 object-contain" />
          <h1 className="mt-2 text-xl font-black text-umsa-navy">استعلام اصالت گواهی</h1>
          <p className="text-sm text-slate-500">انجمن علمی دانشجویان پزشکی ارومیه (UMSA)</p>
        </div>

        {loading ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : notFound || !cert ? (
          <Card className="p-8 text-center">
            <ShieldAlert className="mx-auto h-14 w-14 text-red-500" />
            <h2 className="mt-3 text-lg font-black text-red-600">گواهی یافت نشد</h2>
            <p className="mt-2 text-sm leading-7 text-slate-500">
              کد اعتبارسنجی <span className="font-mono" dir="ltr">{code}</span> در سامانه ثبت نشده است.
              ممکن است گواهی باطل شده یا کد اشتباه وارد شده باشد.
            </p>
          </Card>
        ) : cert.status === 'void' ? (
          <Card className="p-8 text-center">
            <ShieldAlert className="mx-auto h-14 w-14 text-amber-500" />
            <h2 className="mt-3 text-lg font-black text-amber-600">این گواهی باطل شده است</h2>
            <p className="mt-2 text-sm leading-7 text-slate-500">
              گواهی صادرشده برای «{cert.person_name}» توسط انجمن باطل شده و فاقد اعتبار است.
            </p>
          </Card>
        ) : (
          <Card className="p-8">
            <div className="text-center">
              <BadgeCheck className="mx-auto h-14 w-14 text-emerald-500" />
              <h2 className="mt-3 text-lg font-black text-emerald-600">گواهی معتبر است</h2>
              <p className="mt-1 text-sm text-slate-500">این گواهی توسط انجمن علمی دانشجویان پزشکی ارومیه صادر شده است.</p>
            </div>
            <div className="mt-6 space-y-3 border-t border-slate-100 pt-5 text-sm">
              {[
                ['گیرنده', cert.person_name],
                ['نوع گواهی', RECIPIENT_TYPE_LABELS[cert.recipient_type]],
                ['نقش', cert.role],
                ['برنامه', cert.activity_title || '—'],
                ['کمیته برگزارکننده', cert.committee_name || '—'],
                ['تاریخ صدور', toJalali(cert.issue_date)],
                ['کد اعتبارسنجی', cert.code],
              ].map(([label, value]) => (
                <div key={label} className="flex items-center justify-between gap-4">
                  <span className="text-slate-400">{label}</span>
                  <span className="font-bold text-slate-800" dir={label === 'کد اعتبارسنجی' ? 'ltr' : undefined}>{value}</span>
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
