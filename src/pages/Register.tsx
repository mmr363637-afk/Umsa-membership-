import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Button, Field, Input, toast } from '../components/ui';
import { useAuthStore } from '../store/authStore';
import { EmailConfirmationRequiredError, isSupabaseConfigured, signUp } from '../lib/db';
import { assetUrl } from '../lib/assets';

export default function Register() {
  const { profile } = useAuthStore();
  const navigate = useNavigate();
  const [fullName, setFullName] = useState('');
  const [englishFullName, setEnglishFullName] = useState('');
  const [studentNumber, setStudentNumber] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);

  if (profile) return <Navigate to="/" replace />;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      await signUp(email.trim(), password, fullName.trim(), studentNumber.trim(), englishFullName.trim());
      toast('ثبت‌نام با موفقیت انجام شد');
      navigate('/');
    } catch (err) {
      if (err instanceof EmailConfirmationRequiredError) {
        toast(err.message);
        navigate('/login');
      } else {
        toast(err instanceof Error ? err.message : 'خطا در ثبت‌نام', 'error');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-umsa-tealLight via-white to-slate-100 px-4 font-vazir">
      <div className="w-full max-w-md">
        <div className="mb-6 text-center">
          <img src={assetUrl('/logos/umsa.png')} alt="UMSA" className="mx-auto h-20 w-20 object-contain" />
          <h1 className="mt-3 text-2xl font-black text-umsa-navy">ثبت‌نام در سامانه UMSA</h1>
          <p className="mt-1 text-sm text-slate-500">
            {isSupabaseConfigured
              ? 'ثبت‌نام عمومی فقط برای عضو عادی است؛ نقش توسط مدیر تعیین می‌شود'
              : 'در حالت محلی، اولین کاربر مدیر کل سامانه می‌شود'}
          </p>
        </div>

        <form onSubmit={submit} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-lg">
          <div className="space-y-4">
            <Field label="نام و نام خانوادگی">
              <Input required value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="مثال: مهدی محمد رحیمی" />
            </Field>
            <Field label="نام و نام خانوادگی انگلیسی" hint="برای درج در گواهی و کارت انگلیسی">
              <Input value={englishFullName} onChange={(e) => setEnglishFullName(e.target.value)} placeholder="Mahdi Mohammad Rahimi" dir="ltr" className="text-left" />
            </Field>
            <Field label="شماره دانشجویی" hint="با همین شماره می‌توانید بعداً وارد شوید">
              <Input
                required
                value={studentNumber}
                onChange={(e) => setStudentNumber(e.target.value)}
                placeholder="مثال: ۹۹۱۲۳۴۵"
                inputMode="numeric"
                dir="auto"
              />
            </Field>
            <Field label="ایمیل">
              <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="example@umsa.ir" dir="ltr" className="text-left" />
            </Field>
            <Field label="رمز عبور">
              <Input type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="حداقل ۶ کاراکتر" dir="ltr" className="text-left" />
            </Field>
          </div>
          <Button type="submit" loading={loading} className="mt-6 w-full" size="lg">
            ثبت‌نام
          </Button>
          <p className="mt-4 text-center text-sm text-slate-500">
            حساب دارید؟{' '}
            <Link to="/login" className="font-bold text-umsa-teal hover:underline">
              وارد شوید
            </Link>
          </p>
        </form>
      </div>
    </div>
  );
}
