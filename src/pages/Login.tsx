import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Button, Field, Input, toast } from '../components/ui';
import { useAuthStore } from '../store/authStore';
import { isSupabaseConfigured } from '../lib/db';
import { DEMO_PASSWORDS } from '../lib/seed';
import { assetUrl } from '../lib/assets';

export default function Login() {
  const { profile, login } = useAuthStore();
  const navigate = useNavigate();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);

  if (profile) return <Navigate to="/" replace />;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      await login(identifier.trim(), password);
      toast('خوش آمدید');
      navigate('/');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در ورود', 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-umsa-tealLight via-white to-slate-100 px-4 font-vazir">
      <div className="w-full max-w-md">
        <div className="mb-6 text-center">
          <img src={assetUrl('/logos/umsa-login.png')} alt="UMSA" className="mx-auto h-20 w-20 object-contain" />
          <h1 className="mt-3 text-2xl font-black text-umsa-navy">سامانه مدیریت UMSA</h1>
          <p className="mt-1 text-sm text-slate-500">انجمن علمی دانشجویان پزشکی ارومیه</p>
        </div>

        <form onSubmit={submit} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-lg">
          <h2 className="mb-5 text-lg font-bold text-slate-800">ورود به سامانه</h2>
          <div className="space-y-4">
            <Field label="ایمیل یا شماره دانشجویی">
              <Input
                type="text"
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="example@umsa.ir یا شماره دانشجویی"
                dir="auto"
              />
            </Field>
            <Field label="رمز عبور">
              <Input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                dir="ltr"
                className="text-left"
              />
            </Field>
          </div>
          <Button type="submit" loading={loading} className="mt-6 w-full" size="lg">
            ورود
          </Button>
          <p className="mt-4 text-center text-sm text-slate-500">
            حساب ندارید؟{' '}
            <Link to="/register" className="font-bold text-umsa-teal hover:underline">
              ثبت‌نام کنید
            </Link>
          </p>
        </form>

        {isSupabaseConfigured && (
          <p className="mt-4 text-center text-xs leading-6 text-slate-500">
            اگر تازه ثبت‌نام کرده‌اید، ابتدا ایمیل خود را تأیید کنید.
          </p>
        )}

        {!isSupabaseConfigured && (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-7 text-amber-800">
            <div className="mb-1 font-bold">حساب‌های آزمایشی (حالت محلی):</div>
            {Object.entries(DEMO_PASSWORDS).map(([em, pw]) => (
              <div key={em} className="flex items-center justify-between gap-2" dir="ltr">
                <span className="font-mono text-xs">{em}</span>
                <span className="font-mono text-xs">{pw}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
