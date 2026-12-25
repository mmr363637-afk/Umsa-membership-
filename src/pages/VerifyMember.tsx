import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { BadgeCheck, ShieldAlert } from 'lucide-react';
import { Card, Spinner } from '../components/ui';
import { verifyMembershipPublic } from '../lib/db';
import type { PublicMembership } from '../lib/types';
import { toJalali, todayIso } from '../lib/utils';
import { assetUrl } from '../lib/assets';

export default function VerifyMember() {
  const { code } = useParams<{ code: string }>();
  const [card, setCard] = useState<PublicMembership | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const result = await verifyMembershipPublic(code ?? '');
        if (!result) setNotFound(true);
        else setCard(result);
      } catch {
        setNotFound(true);
      } finally {
        setLoading(false);
      }
    })();
  }, [code]);

  // expiry_date is a calendar date, not a timestamp: the card remains valid
  // through the end of that date in the viewer's local timezone.
  const isExpired = card ? card.expiry_date.slice(0, 10) < todayIso() : false;
  const valid = card?.status === 'active' && !isExpired && card.member_active;

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-umsa-tealLight via-white to-slate-100 px-4 py-10 font-vazir">
      <div className="w-full max-w-lg">
        <div className="mb-6 text-center">
          <img src={assetUrl('/logos/umsa.png')} alt="UMSA" className="mx-auto h-16 w-16 object-contain" />
          <h1 className="mt-2 text-xl font-black text-umsa-navy">استعلام عضویت</h1>
          <p className="text-sm text-slate-500">انجمن علمی دانشجویان پزشکی ارومیه (UMSA)</p>
        </div>

        {loading ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : notFound || !card ? (
          <Card className="p-8 text-center">
            <ShieldAlert className="mx-auto h-14 w-14 text-red-500" />
            <h2 className="mt-3 text-lg font-black text-red-600">کارت یافت نشد</h2>
            <p className="mt-2 text-sm leading-7 text-slate-500">
              کد کارت <span className="font-mono" dir="ltr">{code}</span> در سامانه ثبت نشده است.
            </p>
          </Card>
        ) : (
          <Card className="p-8">
            <div className="text-center">
              {valid ? (
                <>
                  <BadgeCheck className="mx-auto h-14 w-14 text-emerald-500" />
                  <h2 className="mt-3 text-lg font-black text-emerald-600">عضویت معتبر است</h2>
                </>
              ) : (
                <>
                  <ShieldAlert className="mx-auto h-14 w-14 text-amber-500" />
                  <h2 className="mt-3 text-lg font-black text-amber-600">
                    {card.status === 'revoked'
                      ? 'کارت باطل شده است'
                      : card.status === 'expired' || isExpired
                        ? 'اعتبار کارت منقضی شده است'
                        : 'عضویت غیرفعال است'}
                  </h2>
                </>
              )}
            </div>
            <div className="mt-6 space-y-3 border-t border-slate-100 pt-5 text-sm">
              {[
                ['نام و نام خانوادگی', `${card.first_name} ${card.last_name}`],
                ['شماره عضویت', card.membership_number || '—'],
                ['ورودی', card.entry_year || '—'],
                ['کمیته', card.committee_name || '—'],
                ['سمت', card.position || '—'],
                ['اعتبار کارت تا', toJalali(card.expiry_date)],
              ].map(([label, value]) => (
                <div key={label} className="flex items-center justify-between gap-4">
                  <span className="text-slate-400">{label}</span>
                  <span className="font-bold text-slate-800">{value}</span>
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
