import { getSupabase, isSupabaseConfigured } from './supabase';
import { fileToDataUrl, uid } from './files';

/** A private, UMSA-only bucket. Never use the pre-existing generic `umsa` bucket. */
export const UMSA_STORAGE_BUCKET = 'umsa-membership';
const STORAGE_PREFIX = 'umsa-storage:';
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png']);

export function isStorageImage(src: string | undefined): boolean {
  return Boolean(src?.startsWith(STORAGE_PREFIX));
}

/** Resolve an object reference to a short-lived URL for an authenticated user. */
export async function resolveImageSource(src: string): Promise<string> {
  if (!isStorageImage(src)) return src;
  const sb = getSupabase();
  if (!sb) throw new Error('برای نمایش تصویر ذخیره‌شده، اتصال Supabase لازم است.');
  const path = src.slice(STORAGE_PREFIX.length);
  const { data, error } = await sb.storage.from(UMSA_STORAGE_BUCKET).createSignedUrl(path, 3600);
  if (error || !data?.signedUrl) throw new Error(error?.message || 'نشانی تصویر در دسترس نیست.');
  return data.signedUrl;
}

interface UploadContext {
  memberId?: string;
  committeeId?: string | null;
  activityId?: string;
}

/** Remove a private object reference; local data URLs need no storage call. */
export async function deleteImage(src: string): Promise<void> {
  if (!isStorageImage(src)) return;
  const sb = getSupabase();
  if (!sb) throw new Error('برای حذف تصویر ذخیره‌شده، اتصال Supabase لازم است.');
  const path = src.slice(STORAGE_PREFIX.length);
  const { error } = await sb.storage.from(UMSA_STORAGE_BUCKET).remove([path]);
  if (error) throw new Error(`حذف تصویر ناموفق بود: ${error.message}`);
}

/**
 * Upload an avatar/background/activity image in Supabase mode. Local demo mode
 * deliberately keeps a data URL so the offline demo remains self-contained.
 * Activity objects are stored under activities/<activity id>/ and are private;
 * the SQL policies limit writes to activity managers and PR for held activities.
 */
export async function uploadImage(
  file: File,
  folder: 'avatars' | 'backgrounds' | 'activities',
  context?: UploadContext,
): Promise<string> {
  if (!ALLOWED_TYPES.has(file.type)) {
    throw new Error('فقط تصویر JPG یا PNG مجاز است.');
  }
  if (file.size > MAX_IMAGE_BYTES) {
    throw new Error('حجم تصویر باید کمتر از ۵ مگابایت باشد.');
  }
  if (folder === 'avatars' && !context?.memberId) {
    throw new Error('برای avatar باید عضو مشخص باشد.');
  }
  if (folder === 'activities' && !context?.activityId) {
    throw new Error('برای عکس فعالیت باید فعالیت مشخص باشد.');
  }
  if (!isSupabaseConfigured) return fileToDataUrl(file);
  const sb = getSupabase();
  if (!sb) throw new Error('اتصال Supabase برقرار نیست.');
  const extension = file.type === 'image/png' ? 'png' : 'jpg';
  const path = folder === 'avatars'
    ? `avatars/${context!.committeeId || 'none'}/${context!.memberId}/${uid()}.${extension}`
    : folder === 'activities'
      ? `activities/${context!.activityId}/${uid()}.${extension}`
      : `backgrounds/${uid()}.${extension}`;
  const { error } = await sb.storage.from(UMSA_STORAGE_BUCKET).upload(path, file, {
    contentType: file.type,
    upsert: false,
  });
  if (error) throw new Error(`آپلود تصویر ناموفق بود: ${error.message}`);
  return `${STORAGE_PREFIX}${path}`;
}
