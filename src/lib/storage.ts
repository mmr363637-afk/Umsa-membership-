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

/**
 * Upload an avatar/background in Supabase mode. Local demo mode deliberately
 * keeps a data URL so the offline demo remains self-contained.
 */
export async function uploadImage(
  file: File,
  folder: 'avatars' | 'backgrounds',
  context?: { memberId: string; committeeId: string | null },
): Promise<string> {
  if (!ALLOWED_TYPES.has(file.type)) {
    throw new Error('فقط تصویر JPG یا PNG مجاز است.');
  }
  if (file.size > MAX_IMAGE_BYTES) {
    throw new Error('حجم تصویر باید کمتر از ۵ مگابایت باشد.');
  }
  if (folder === 'avatars' && !context) {
    throw new Error('برای avatar باید عضو مشخص باشد.');
  }
  if (!isSupabaseConfigured) return fileToDataUrl(file);
  const sb = getSupabase();
  if (!sb) throw new Error('اتصال Supabase برقرار نیست.');
  const extension = file.type === 'image/png' ? 'png' : 'jpg';
  const path = folder === 'avatars'
    ? `avatars/${context!.committeeId ?? 'none'}/${context!.memberId}/${uid()}.${extension}`
    : `backgrounds/${uid()}.${extension}`;
  const { error } = await sb.storage.from(UMSA_STORAGE_BUCKET).upload(path, file, {
    contentType: file.type,
    upsert: false,
  });
  if (error) throw new Error(`آپلود تصویر ناموفق بود: ${error.message}`);
  return `${STORAGE_PREFIX}${path}`;
}
