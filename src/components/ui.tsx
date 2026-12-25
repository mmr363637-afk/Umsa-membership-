import React, { useEffect, useRef, useState } from 'react';
import { clsx } from 'clsx';
import { Loader2, X } from 'lucide-react';
import { isStorageImage, resolveImageSource } from '../lib/storage';
import { assetUrl } from '../lib/assets';

// ─── Buttons ─────────────────────────────────────────────────────────────────

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
}

export function Button({ variant = 'primary', size = 'md', loading, className, children, disabled, ...rest }: ButtonProps) {
  const styles = {
    primary: 'bg-umsa-teal hover:bg-umsa-tealDark text-white shadow-sm',
    secondary: 'bg-white border border-slate-200 hover:bg-slate-50 text-slate-700',
    danger: 'bg-red-600 hover:bg-red-700 text-white',
    ghost: 'hover:bg-slate-100 text-slate-600',
  };
  const sizes = {
    sm: 'px-3 py-1.5 text-sm',
    md: 'px-4 py-2 text-sm',
    lg: 'px-6 py-3 text-base',
  };
  return (
    <button
      className={clsx(
        'inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed',
        styles[variant],
        sizes[size],
        className,
      )}
      disabled={loading || disabled}
      {...rest}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
}

// ─── Form fields ─────────────────────────────────────────────────────────────

interface FieldProps {
  label: string;
  children: React.ReactNode;
  className?: string;
  hint?: string;
}

export function Field({ label, children, className, hint }: FieldProps) {
  return (
    <label className={clsx('block', className)}>
      <span className="mb-1.5 block text-sm font-medium text-slate-700">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-400">{hint}</span>}
    </label>
  );
}

const inputCls =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:border-umsa-teal focus:outline-none focus:ring-2 focus:ring-umsa-teal/20';

export function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={clsx(inputCls, props.className)} />;
}

export function Textarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={clsx(inputCls, 'min-h-[90px]', props.className)} />;
}

export function Select(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={clsx(inputCls, props.className)} />;
}

/** Checkbox group for members who can belong to several committees/groups. */
export function CommitteeMultiSelect({
  committees,
  value,
  onChange,
  disabled = false,
}: {
  committees: Array<{ id: string; name: string; name_fa: string }>;
  value: string[];
  onChange: (ids: string[]) => void;
  disabled?: boolean;
}) {
  const toggle = (id: string) => {
    onChange(value.includes(id) ? value.filter((item) => item !== id) : [...value, id]);
  };
  return (
    <div className="max-h-44 space-y-1 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2">
      {committees.length === 0 && <p className="px-2 py-1 text-xs text-slate-400">کمیته‌ای ثبت نشده است</p>}
      {committees.map((committee) => (
        <label key={committee.id} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm text-slate-700 hover:bg-slate-50">
          <input
            type="checkbox"
            checked={value.includes(committee.id)}
            disabled={disabled}
            onChange={() => toggle(committee.id)}
            className="h-4 w-4 accent-umsa-teal"
          />
          <span>{committee.name} — {committee.name_fa}</span>
        </label>
      ))}
    </div>
  );
}

// ─── Badge ───────────────────────────────────────────────────────────────────

export function Badge({ children, color = '#0e8fa8', className }: { children: React.ReactNode; color?: string; className?: string }) {
  return (
    <span
      className={clsx('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium', className)}
      style={{ backgroundColor: `${color}1a`, color }}
    >
      {children}
    </span>
  );
}

// ─── Card ────────────────────────────────────────────────────────────────────

export function Card({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={clsx('rounded-xl border border-slate-200 bg-white shadow-sm', className)}>{children}</div>;
}

export function CardHeader({ title, action }: { title: string; action?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
      <h3 className="text-base font-bold text-slate-800">{title}</h3>
      {action}
    </div>
  );
}

// ─── Modal ───────────────────────────────────────────────────────────────────

export function Modal({
  open,
  onClose,
  title,
  children,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={ref}
        className={clsx(
          'max-h-[90vh] w-full overflow-y-auto rounded-2xl bg-white shadow-xl',
          wide ? 'max-w-3xl' : 'max-w-lg',
        )}
      >
        <div className="sticky top-0 flex items-center justify-between border-b border-slate-100 bg-white px-6 py-4">
          <h3 className="text-lg font-bold text-slate-800">{title}</h3>
          <button onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="px-6 py-5">{children}</div>
      </div>
    </div>
  );
}

// ─── Confirm dialog ──────────────────────────────────────────────────────────

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel = 'تأیید',
  loading,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
  confirmLabel?: string;
  loading?: boolean;
}) {
  return (
    <Modal open={open} onClose={onClose} title={title}>
      <p className="text-sm leading-7 text-slate-600">{message}</p>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>انصراف</Button>
        <Button variant="danger" onClick={onConfirm} loading={loading}>{confirmLabel}</Button>
      </div>
    </Modal>
  );
}

// ─── Toast ───────────────────────────────────────────────────────────────────

interface Toast {
  id: number;
  message: string;
  type: 'success' | 'error';
}

let toastId = 0;
const listeners = new Set<(t: Toast[]) => void>();
let toasts: Toast[] = [];

export function toast(message: string, type: 'success' | 'error' = 'success') {
  const t = { id: ++toastId, message, type };
  toasts = [...toasts, t];
  listeners.forEach((l) => l(toasts));
  setTimeout(() => {
    toasts = toasts.filter((x) => x.id !== t.id);
    listeners.forEach((l) => l(toasts));
  }, 4000);
}

export function Toasts() {
  const [items, setItems] = useState<Toast[]>([]);
  useEffect(() => {
    const l = (t: Toast[]) => setItems(t);
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, []);
  return (
    <div className="fixed bottom-4 left-4 z-[100] flex flex-col gap-2">
      {items.map((t) => (
        <div
          key={t.id}
          className={clsx(
            'max-w-sm rounded-lg px-4 py-3 text-sm font-medium text-white shadow-lg',
            t.type === 'success' ? 'bg-emerald-600' : 'bg-red-600',
          )}
        >
          {t.message}
        </div>
      ))}
    </div>
  );
}

// ─── Misc ────────────────────────────────────────────────────────────────────

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={clsx('h-6 w-6 animate-spin text-umsa-teal', className)} />;
}

export function EmptyState({ title, description, action }: { title: string; description?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-umsa-tealLight">
        <img src={assetUrl('/logos/umsa.png')} alt="UMSA" className="h-10 w-10 object-contain" />
      </div>
      <h4 className="text-base font-bold text-slate-700">{title}</h4>
      {description && <p className="mt-1 max-w-md text-sm leading-7 text-slate-500">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function PrivateImage({ src, alt, className }: { src: string; alt: string; className?: string }) {
  const [resolvedSrc, setResolvedSrc] = useState(() => src && !isStorageImage(src) ? src : '');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    setFailed(false);
    if (!src) {
      setResolvedSrc('');
      return () => { active = false; };
    }
    if (!isStorageImage(src)) {
      setResolvedSrc(src);
      return () => { active = false; };
    }
    setResolvedSrc('');
    resolveImageSource(src)
      .then((url) => { if (active) setResolvedSrc(url); })
      .catch(() => { if (active) { setResolvedSrc(''); setFailed(true); } });
    return () => { active = false; };
  }, [src]);
  if (!resolvedSrc) {
    return <div className={clsx('flex items-center justify-center bg-slate-100 text-xs text-slate-400', className)}>{failed ? 'تصویر در دسترس نیست' : 'در حال بارگذاری…'}</div>;
  }
  return <img key={resolvedSrc} src={resolvedSrc} alt={alt} className={className} loading="eager" onError={() => { setResolvedSrc(''); setFailed(true); }} />;
}

export function Avatar({ name, src, size = 'md' }: { name: string; src?: string; size?: 'sm' | 'md' | 'lg' }) {
  const sizes = { sm: 'h-8 w-8 text-xs', md: 'h-10 w-10 text-sm', lg: 'h-20 w-20 text-2xl' };
  const [resolvedSrc, setResolvedSrc] = useState(() => src && !isStorageImage(src) ? src : '');
  useEffect(() => {
    let active = true;
    if (!src) {
      setResolvedSrc('');
      return () => { active = false; };
    }
    if (!isStorageImage(src)) {
      setResolvedSrc(src);
      return () => { active = false; };
    }
    setResolvedSrc('');
    resolveImageSource(src)
      .then((url) => { if (active) setResolvedSrc(url); })
      .catch(() => { if (active) setResolvedSrc(''); });
    return () => { active = false; };
  }, [src]);
  if (resolvedSrc) {
    return <img key={resolvedSrc} src={resolvedSrc} alt={name} className={clsx('rounded-full object-cover', sizes[size])} onError={() => setResolvedSrc('')} />;
  }
  return (
    <div className={clsx('flex items-center justify-center rounded-full bg-umsa-tealLight font-bold text-umsa-tealDark', sizes[size])}>
      {name?.[0] ?? '?'}
    </div>
  );
}
