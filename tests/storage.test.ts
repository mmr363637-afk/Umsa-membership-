import { beforeEach, describe, expect, it, vi } from 'vitest';

const { uploadMock, sessionMock, signedUrlMock } = vi.hoisted(() => ({
  uploadMock: vi.fn(),
  sessionMock: vi.fn(),
  signedUrlMock: vi.fn(),
}));

vi.mock('../src/lib/supabase', () => ({
  isSupabaseConfigured: true,
  getSupabase: () => ({
    storage: {
      from: () => ({ upload: uploadMock, createSignedUrl: signedUrlMock }),
    },
    auth: { getSession: sessionMock },
  }),
}));

import { clearImageCache, resolveImageSource, uploadImage } from '../src/lib/storage';

function imageFile(name = 'avatar.png'): File {
  return new File([new Uint8Array([1, 2, 3])], name, { type: 'image/png' });
}

beforeEach(() => {
  uploadMock.mockReset();
  uploadMock.mockResolvedValue({ error: null });
  sessionMock.mockReset();
  sessionMock.mockResolvedValue({ data: { session: { user: { id: 'user-a' } } } });
  signedUrlMock.mockReset();
  signedUrlMock.mockResolvedValue({ data: { signedUrl: 'https://storage.test/signed' }, error: null });
  clearImageCache();
});

describe('private image access', () => {
  it('reuses a signed URL only within the same authenticated user', async () => {
    const source = 'umsa-storage:avatars/none/member-a/photo.png';
    expect(await resolveImageSource(source)).toBe('https://storage.test/signed');
    expect(await resolveImageSource(source)).toBe('https://storage.test/signed');
    expect(signedUrlMock).toHaveBeenCalledTimes(1);

    sessionMock.mockResolvedValue({ data: { session: { user: { id: 'user-b' } } } });
    await resolveImageSource(source);
    expect(signedUrlMock).toHaveBeenCalledTimes(2);
  });
});

describe('private image uploads', () => {
  it('reuses one upload when a save is retried with the same selected file', async () => {
    const file = imageFile();
    const context = { memberId: 'member-a', committeeId: 'committee-a' };
    const first = await uploadImage(file, 'avatars', context);
    const retry = await uploadImage(file, 'avatars', context);
    expect(retry).toBe(first);
    expect(uploadMock).toHaveBeenCalledTimes(1);
  });

  it('keeps an own-linked avatar in the member path when no committee exists', async () => {
    const file = imageFile();
    const result = await uploadImage(file, 'avatars', { memberId: 'member-a', committeeId: null });
    expect(result).toMatch(/^umsa-storage:avatars\/none\/member-a\//);
    expect(uploadMock.mock.calls[0][0]).toMatch(/^avatars\/none\/member-a\//);
  });

  it('stores activity photos beneath the activity id', async () => {
    const file = imageFile('activity.png');
    const result = await uploadImage(file, 'activities', { activityId: 'activity-a' });
    expect(result).toMatch(/^umsa-storage:activities\/activity-a\//);
    expect(uploadMock.mock.calls[0][0]).toMatch(/^activities\/activity-a\//);
  });

  it('does not reuse an upload retry after a different user signs in', async () => {
    const file = imageFile();
    const context = { memberId: 'member-a', committeeId: null };
    await uploadImage(file, 'avatars', context);
    sessionMock.mockResolvedValue({ data: { session: { user: { id: 'user-b' } } } });
    await uploadImage(file, 'avatars', context);
    expect(uploadMock).toHaveBeenCalledTimes(2);
  });

  it('allows a storage failure to be retried without caching the failure', async () => {
    uploadMock.mockReset();
    uploadMock.mockRejectedValueOnce(new Error('network'));
    uploadMock.mockResolvedValueOnce({ error: null });
    const file = imageFile();
    const context = { memberId: 'member-a', committeeId: 'committee-a' };
    await expect(uploadImage(file, 'avatars', context)).rejects.toThrow('network');
    await expect(uploadImage(file, 'avatars', context)).resolves.toContain('umsa-storage:avatars/');
    expect(uploadMock).toHaveBeenCalledTimes(2);
  });
});
