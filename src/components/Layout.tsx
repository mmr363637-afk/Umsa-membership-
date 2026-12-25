import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Award,
  CalendarDays,
  CreditCard,
  FileBadge,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Settings,
  Users,
  X,
} from 'lucide-react';
import { clsx } from 'clsx';
import { useAuthStore } from '../store/authStore';
import { can } from '../lib/permissions';
import { ROLE_LABELS } from '../lib/types';
import { isSupabaseConfigured } from '../lib/db';
import { assetUrl } from '../lib/assets';

const NAV = [
  { to: '/', label: 'داشبورد', icon: LayoutDashboard, perm: null as string | null },
  { to: '/members', label: 'اعضا', icon: Users, perm: 'members.view' },
  { to: '/my-profile', label: 'پروفایل من', icon: Users, perm: null as string | null },
  { to: '/activities', label: 'فعالیت‌ها', icon: CalendarDays, perm: 'activities.view' },
  { to: '/certificates', label: 'گواهی‌ها', icon: Award, perm: 'certificates.view' },
  { to: '/templates', label: 'قالب‌های گواهی', icon: FileBadge, perm: 'templates.manage' },
  { to: '/cards', label: 'کارت‌های عضویت', icon: CreditCard, perm: 'cards.view' },
  { to: '/messages', label: 'پیام‌ها و درخواست‌ها', icon: MessageSquare, perm: 'messages.view' },
  { to: '/committees', label: 'کمیته‌ها', icon: Settings, perm: 'committees.manage' },
  { to: '/users', label: 'کاربران', icon: Users, perm: 'users.manage' },
  { to: '/settings', label: 'تنظیمات', icon: Settings, perm: 'settings.manage' },
];

export default function Layout() {
  const { profile, logout } = useAuthStore();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);

  const visibleNav = NAV.filter((item) => {
    if (item.to === '/my-profile') return Boolean(profile?.member_id);
    if (item.to === '/members' && profile?.role === 'member') return false;
    if (!item.perm) return true;
    return can(profile, item.perm as never);
  });

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <div className="min-h-screen bg-slate-50 font-vazir">
      {/* Mobile top bar */}
      <div className="flex items-center justify-between bg-white px-4 py-3 shadow-sm lg:hidden">
        <div className="flex items-center gap-2">
          <img src={assetUrl('/logos/umsa-horizontal.png')} alt="UMSA" className="h-9 w-auto max-w-36 object-contain" />
          <div>
            <div className="text-sm font-black text-umsa-navy">UMSA</div>
            <div className="text-[11px] text-slate-500">سامانه مدیریت انجمن</div>
          </div>
        </div>
        <button onClick={() => setOpen(!open)} className="rounded-lg p-2 text-slate-600 hover:bg-slate-100">
          {open ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
        </button>
      </div>

      <div className="flex">
        {/* Sidebar */}
        <aside
          className={clsx(
            'fixed inset-y-0 right-0 z-40 flex w-64 flex-col bg-white shadow-lg transition-transform lg:static lg:translate-x-0',
            open ? 'translate-x-0' : 'translate-x-full',
          )}
        >
          <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-5">
            <img src={assetUrl('/logos/umsa-horizontal.png')} alt="UMSA" className="h-12 w-auto max-w-40 object-contain" />
            <div>
              <div className="text-base font-black text-umsa-navy">UMSA</div>
              <div className="text-xs leading-5 text-slate-500">انجمن علمی دانشجویان پزشکی ارومیه</div>
            </div>
          </div>

          <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
            {visibleNav.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                onClick={() => setOpen(false)}
                className={({ isActive }) =>
                  clsx(
                    'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
                    isActive
                      ? 'bg-umsa-tealLight text-umsa-tealDark'
                      : 'text-slate-600 hover:bg-slate-100',
                  )
                }
              >
                <item.icon className="h-5 w-5" />
                {item.label}
              </NavLink>
            ))}
          </nav>

          <div className="border-t border-slate-100 px-4 py-4">
            <div className="mb-3 flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-umsa-tealLight font-bold text-umsa-tealDark">
                {profile?.full_name?.[0] ?? '?'}
              </div>
              <div className="min-w-0">
                <div className="truncate text-sm font-bold text-slate-800">{profile?.full_name}</div>
                <div className="text-xs text-slate-500">{profile ? ROLE_LABELS[profile.role] : ''}</div>
              </div>
            </div>
            <button
              onClick={handleLogout}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-red-50 hover:text-red-600"
            >
              <LogOut className="h-4 w-4" />
              خروج
            </button>
            {!isSupabaseConfigured && (
              <div className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-center text-[11px] leading-5 text-amber-700">
                حالت محلی (آزمایشی) — داده‌ها در مرورگر ذخیره می‌شوند
              </div>
            )}
          </div>
        </aside>

        {/* Overlay for mobile */}
        {open && <div className="fixed inset-0 z-30 bg-slate-900/40 lg:hidden" onClick={() => setOpen(false)} />}

        {/* Main */}
        <main className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
