import { getSupabase, isSupabaseConfigured } from './supabase';
import { fileToDataUrl, uid } from './files';

/** A private, UMSA-only bucket. Never use the pre-existing generic `umsa` bucket. */
export const UMSA_STORAGE_BUCKET = 'umsa-membership';
const STORAGE_PREFIX = 'umsa-storage:';
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png']);
const SIGNED_URL_SECONDS = 3600;

export function isStorageImage(src: string | undefined): boolean {
  return Boolean(src?.startsWith(STORAGE_PREFIX));
}

type CachedSignedUrl = { url: string; expiresAt: number };
const signedUrls = new Map<string, CachedSignedUrl>();
const pendingSignedUrls = new Map<string, Promise<string>>();

export function clearImageCache(): void {
  signedUrls.clear();
  pendingSignedUrls.clear();
}

/** Resolve an object reference to a short-lived URL for an authenticated user. */
export async function resolveImageSource(src: string): Promise<string> {
  if (!isStorageImage(src)) return src;
  const sb = getSupabase();
  if (!sb) throw new Error('برای نمایش تصویر ذخیره‌شده، اتصال Supabase لازم است.');
  const path = src.slice(STORAGE_PREFIX.length);
  // A signed URL is an authorization artifact, not just a path cache. Never
  // reuse it after a different Auth user signs in on the same browser.
  const { data: sessionData } = await sb.auth.getSession();
  const cacheKey = `${sessionData.session?.user.id ?? 'anonymous'}:${path}`;
  const cached = signedUrls.get(cacheKey);
  // Refresh shortly before expiry rather than handing the image a URL that is
  // about to fail in the browser.
  if (cached && cached.expiresAt > Date.now() + 30_000) return cached.url;
  const pending = pendingSignedUrls.get(cacheKey);
  if (pending) return pending;

  const request = (async () => {
    const { data, error } = await sb.storage.from(UMSA_STORAGE_BUCKET).createSignedUrl(path, SIGNED_URL_SECONDS);
    if (error || !data?.signedUrl) throw new Error(error?.message || 'نشانی تصویر در دسترس نیست.');
    signedUrls.set(cacheKey, { url: data.signedUrl, expiresAt: Date.now() + SIGNED_URL_SECONDS * 1000 });
    return data.signedUrl;
  })();
  pendingSignedUrls.set(cacheKey, request);
  try {
    return await request;
  } finally {
    pendingSignedUrls.delete(cacheKey);
  }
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
  for (const key of signedUrls.keys()) {
    if (key.endsWith(`:${path}`)) signedUrls.delete(key);
  }
  pendingSignedUrls.clear();
}

// A File object can be retried after a database error. Cache the upload
// promise, not just its result, so a retry never creates another object.
const uploadPromises = new WeakMap<File, Map<string, Promise<string>>>();

function uploadCacheKey(folder: string, context?: UploadContext): string {
  return [folder, context?.memberId ?? '', context?.committeeId ?? '', context?.activityId ?? ''].join(':');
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

  const { data: sessionData } = await getSupabase()?.auth.getSession() ?? { data: { session: null } };
  const userKey = sessionData.session?.user.id ?? 'local';
  const key = `${userKey}:${uploadCacheKey(folder, context)}`;
  let byKey = uploadPromises.get(file);
  if (!byKey) {
    byKey = new Map<string, Promise<string>>();
    uploadPromises.set(file, byKey);
  }
  const existing = byKey.get(key);
  if (existing) return existing;

  const request = (async () => {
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
  })();
  byKey.set(key, request);
  try {
    return await request;
  } catch (error) {
    // A failed storage request may be retried; a successful upload followed by
    // a failed DB save remains cached and is reused by the next save attempt.
    byKey.delete(key);
    throw error;
  }
}
