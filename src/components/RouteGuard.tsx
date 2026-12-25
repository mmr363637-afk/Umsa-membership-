import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { Spinner } from './ui';
import { useAuthStore } from '../store/authStore';
import { can, type Permission } from '../lib/permissions';

export function RequireAuth({ children }: { children: ReactNode }) {
  const { profile, initialized } = useAuthStore();
  const location = useLocation();
  if (!initialized) {
    return <div className="flex min-h-screen items-center justify-center"><Spinner /></div>;
  }
  if (!profile) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return children;
}

export function RequirePermission({ permission, children }: { permission: Permission; children: ReactNode }) {
  const profile = useAuthStore((s) => s.profile);
  if (!can(profile, permission)) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
        <h1 className="text-xl font-black text-slate-800">دسترسی مجاز نیست</h1>
        <p className="mt-2 text-sm text-slate-500">سطح دسترسی حساب شما برای این بخش کافی نیست.</p>
      </div>
    );
  }
  return children;
}
