import { useRef, useState } from 'react';
import { ImagePlus, Trash2, Upload } from 'lucide-react';
import { Button, Card, CardHeader, PrivateImage, toast } from './ui';
import { updateActivity } from '../lib/db';
import type { Activity } from '../lib/types';
import { deleteImage, uploadImage } from '../lib/storage';
import { toFaDigits } from '../lib/utils';

export default function ActivityGallery({
  activity,
  canManage,
  onChanged,
}: {
  activity: Activity;
  canManage: boolean;
  onChanged: () => Promise<void>;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const photos = activity.photo_urls ?? [];
  const canUpload = canManage && activity.status === 'held';

  const addPhoto = async (file: File | undefined) => {
    if (!file || !canUpload) return;
    setBusy(true);
    try {
      const url = await uploadImage(file, 'activities', { activityId: activity.id });
      await updateActivity(activity.id, { photo_urls: [...photos, url] });
      toast('عکس به آرشیو فعالیت اضافه شد');
      await onChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در افزودن عکس', 'error');
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const removePhoto = async (url: string) => {
    if (!canManage || activity.status !== 'held') return;
    setBusy(true);
    try {
      await deleteImage(url);
      await updateActivity(activity.id, { photo_urls: photos.filter((photo) => photo !== url) });
      toast('عکس از آرشیو حذف شد');
      await onChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در حذف عکس', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader
        title={`آرشیو عکس فعالیت (${toFaDigits(photos.length)})`}
        action={canUpload ? (
          <>
            <input
              ref={inputRef}
              type="file"
              accept="image/jpeg,image/png"
              className="hidden"
              onChange={(e) => addPhoto(e.target.files?.[0])}
            />
            <Button size="sm" variant="secondary" loading={busy} onClick={() => inputRef.current?.click()}>
              <ImagePlus className="h-4 w-4" /> افزودن عکس
            </Button>
          </>
        ) : undefined}
      />
      <div className="p-5">
        {!canManage && activity.status !== 'held' && photos.length === 0 && (
          <p className="text-sm text-slate-400">عکس‌ها برای فعالیت‌های برگزارشده در آرشیو نگه‌داری می‌شوند.</p>
        )}
        {canManage && activity.status !== 'held' && (
          <p className="mb-4 text-xs leading-5 text-amber-700">برای افزودن عکس، ابتدا وضعیت فعالیت را «برگزارشده» کنید.</p>
        )}
        {photos.length === 0 ? (
          <div className="flex flex-col items-center py-8 text-center text-sm text-slate-400">
            <Upload className="mb-3 h-7 w-7" />
            {canUpload ? 'هنوز عکسی برای این فعالیت ثبت نشده است.' : 'هنوز عکسی در آرشیو این فعالیت ثبت نشده است.'}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {photos.map((url, index) => (
              <div key={`${url}-${index}`} className="group relative overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
                <PrivateImage src={url} alt={`عکس فعالیت ${activity.title} — ${index + 1}`} className="aspect-[4/3] w-full object-cover" />
                {canManage && activity.status === 'held' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => removePhoto(url)}
                    className="absolute left-2 top-2 rounded-lg bg-white/90 p-2 text-red-600 shadow-sm hover:bg-red-50 disabled:opacity-50"
                    title="حذف عکس"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
        <p className="mt-4 text-xs leading-5 text-slate-400">این تصاویر فقط برای کاربران واردشده در دسترس هستند و آرشیو عمومی نیست.</p>
      </div>
    </Card>
  );
}
