import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { Award, CalendarDays, CreditCard, Users } from 'lucide-react';
import { Card, CardHeader, EmptyState, Spinner } from '../components/ui';
import { getAllState } from '../lib/db';
import type { DbState } from '../lib/types';
import { toFaDigits, toJalali } from '../lib/utils';
import { useAuthStore } from '../store/authStore';
import { can, committeeIdsOf, sharesProfileCommittee } from '../lib/permissions';

export default function Dashboard() {
  const { profile } = useAuthStore();
  const [state, setState] = useState<DbState | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (profile?.role === 'member') {
      setLoading(false);
      return;
    }
    getAllState()
      .then(setState)
      .catch(() => setState(null))
      .finally(() => setLoading(false));
  }, [profile?.role, profile?.committee_id, profile?.committee_ids, profile?.member_id]);

  const scopedState = useMemo(() => {
    if (!state || !profile || profile.role !== 'committee_head') return state;
    const profileCommitteeIds = committeeIdsOf(profile);
    const ownMemberId = profile.member_id;
    const isOwnMember = (memberId: string | null) => Boolean(ownMemberId && memberId === ownMemberId);
    const members = state.members.filter((member) =>
      member.id === ownMemberId || sharesProfileCommittee(profile, member));
    const memberIds = new Set(members.map((member) => member.id));
    const sharedActivityIds = new Set(state.activities
      .filter((activity) => Boolean(activity.committee_id && profileCommitteeIds.includes(activity.committee_id)))
      .map((activity) => activity.id));
    const ownActivityIds = new Set(state.activity_people
      .filter((person) => isOwnMember(person.member_id))
      .map((person) => person.activity_id));
    state.certificates.forEach((certificate) => {
      if (certificate.activity_id && isOwnMember(certificate.member_id)) ownActivityIds.add(certificate.activity_id);
    });
    const activityIds = new Set([...sharedActivityIds, ...ownActivityIds]);
    return {
      ...state,
      committees: state.committees.filter((committee) => profileCommitteeIds.includes(committee.id)),
      members,
      activities: state.activities.filter((activity) => activityIds.has(activity.id)),
      activity_people: state.activity_people.filter((person) =>
        sharedActivityIds.has(person.activity_id) || isOwnMember(person.member_id)),
      certificates: state.certificates.filter((certificate) =>
        Boolean(certificate.activity_id && sharedActivityIds.has(certificate.activity_id))
        || isOwnMember(certificate.member_id)),
      records: state.records.filter((record) => memberIds.has(record.member_id)),
      cards: state.cards.filter((card) => memberIds.has(card.member_id)),
      card_requests: state.card_requests.filter((request) => memberIds.has(request.member_id)),
      messages: state.messages.filter((message) => memberIds.has(message.member_id)),
    };
  }, [state, profile]);

  const stats = useMemo(() => {
    if (!scopedState) return null;
    return {
      members: scopedState.members.length,
      activeMembers: scopedState.members.filter((m) => m.is_active).length,
      activities: scopedState.activities.length,
      heldActivities: scopedState.activities.filter((a) => a.status === 'held').length,
      certificates: scopedState.certificates.filter((c) => c.status === 'issued').length,
      cards: scopedState.cards.filter((c) => c.status === 'active').length,
    };
  }, [scopedState]);

  const committeeStats = useMemo(() => {
    if (!scopedState) return [];
    return scopedState.committees
      .map((c) => ({
        committee: c,
        count: scopedState.members.filter((member) => committeeIdsOf(member).includes(c.id) && member.is_active).length,
      }))
      .sort((a, b) => b.count - a.count);
  }, [scopedState]);

  if (profile?.role === 'member') return <Navigate to="/my-profile" replace />;
  if (loading) return <div className="flex justify-center py-20"><Spinner /></div>;
  if (!scopedState) return <EmptyState title="خطا در بارگذاری داده‌ها" />;

  const latestActivities = [...scopedState.activities].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
  const latestCerts = [...scopedState.certificates].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 5);
  const maxCommittee = Math.max(1, ...committeeStats.map((s) => s.count));

  const statCards = [
    { label: 'کل اعضا', value: stats?.members ?? 0, icon: Users, color: '#0e8fa8', to: '/members' },
    { label: 'اعضای فعال', value: stats?.activeMembers ?? 0, icon: Users, color: '#2a9d8f', to: '/members' },
    { label: 'فعالیت‌های برگزارشده', value: stats?.heldActivities ?? 0, icon: CalendarDays, color: '#7c5cbf', to: '/activities' },
    { label: 'گواهی‌های صادرشده', value: stats?.certificates ?? 0, icon: Award, color: '#e76f51', to: '/certificates' },
    { label: 'کارت‌های فعال', value: stats?.cards ?? 0, icon: CreditCard, color: '#264653', to: '/cards' },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-black text-umsa-navy">داشبورد مدیریت</h1>
        <p className="mt-1 text-sm text-slate-500">
          سلام {profile?.full_name}، به سامانه مدیریت انجمن علمی دانشجویان پزشکی ارومیه خوش آمدید.
        </p>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
        {statCards.map((s) => (
          <Link key={s.label} to={s.to}>
            <Card className="p-5 transition-shadow hover:shadow-md">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-3xl font-black text-slate-800">{toFaDigits(s.value)}</div>
                  <div className="mt-1 text-sm text-slate-500">{s.label}</div>
                </div>
                <div className="flex h-12 w-12 items-center justify-center rounded-xl" style={{ backgroundColor: `${s.color}1a` }}>
                  <s.icon className="h-6 w-6" style={{ color: s.color }} />
                </div>
              </div>
            </Card>
          </Link>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Committee stats */}
        <Card>
          <CardHeader title="آمار اعضای کمیته‌ها" />
          <div className="space-y-4 px-5 py-5">
            {committeeStats.length === 0 && <p className="text-sm text-slate-400">کمیته‌ای ثبت نشده است.</p>}
            {committeeStats.map(({ committee, count }) => (
              <div key={committee.id}>
                <div className="mb-1.5 flex items-center justify-between text-sm">
                  <span className="font-medium text-slate-700">
                    {committee.name} <span className="text-slate-400">({committee.name_fa})</span>
                  </span>
                  <span className="font-bold text-slate-800">{toFaDigits(count)} نفر</span>
                </div>
                <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{ width: `${(count / maxCommittee) * 100}%`, backgroundColor: committee.color }}
                  />
                </div>
              </div>
            ))}
          </div>
        </Card>

        {/* Latest activities */}
        <Card>
          <CardHeader
            title="آخرین فعالیت‌ها"
            action={
              can(profile, 'activities.view') ? (
                <Link to="/activities" className="text-sm font-medium text-umsa-teal hover:underline">مشاهده همه</Link>
              ) : undefined
            }
          />
          <div className="divide-y divide-slate-100">
            {latestActivities.length === 0 && <p className="px-5 py-6 text-sm text-slate-400">فعالیتی ثبت نشده است.</p>}
            {latestActivities.map((a) => (
              <Link key={a.id} to={`/activities/${a.id}`} className="flex items-center justify-between px-5 py-3.5 transition-colors hover:bg-slate-50">
                <div>
                  <div className="text-sm font-bold text-slate-800">{a.title}</div>
                  <div className="mt-0.5 text-xs text-slate-500">{a.location || '—'}</div>
                </div>
                <div className="text-xs font-medium text-umsa-tealDark">{toJalali(a.date)}</div>
              </Link>
            ))}
          </div>
        </Card>

        {/* Latest certificates */}
        <Card className="lg:col-span-2">
          <CardHeader
            title="آخرین گواهی‌های صادرشده"
            action={
              can(profile, 'certificates.view') ? (
                <Link to="/certificates" className="text-sm font-medium text-umsa-teal hover:underline">مشاهده همه</Link>
              ) : undefined
            }
          />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-right text-xs text-slate-400">
                  <th className="px-5 py-3 font-medium">گیرنده</th>
                  <th className="px-5 py-3 font-medium">برنامه</th>
                  <th className="px-5 py-3 font-medium">نوع</th>
                  <th className="px-5 py-3 font-medium">کد اعتبارسنجی</th>
                  <th className="px-5 py-3 font-medium">تاریخ صدور</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {latestCerts.length === 0 && (
                  <tr><td colSpan={5} className="px-5 py-6 text-center text-slate-400">گواهی‌ای صادر نشده است.</td></tr>
                )}
                {latestCerts.map((c) => {
                  const act = scopedState.activities.find((a) => a.id === c.activity_id);
                  return (
                    <tr key={c.id} className="hover:bg-slate-50">
                      <td className="px-5 py-3 font-medium text-slate-800">{c.person_name}</td>
                      <td className="px-5 py-3 text-slate-600">{act?.title ?? '—'}</td>
                      <td className="px-5 py-3 text-slate-600">{c.role}</td>
                      <td className="px-5 py-3 font-mono text-xs text-umsa-tealDark" dir="ltr">{c.code}</td>
                      <td className="px-5 py-3 text-slate-600">{toJalali(c.issue_date)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </div>
  );
}
