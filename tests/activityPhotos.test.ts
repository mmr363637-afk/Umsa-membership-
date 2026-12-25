import { beforeEach, describe, expect, it, vi } from 'vitest';

const { rpcMock } = vi.hoisted(() => ({ rpcMock: vi.fn() }));

vi.mock('../src/lib/supabase', () => ({
  isSupabaseConfigured: true,
  getSupabase: () => ({ rpc: rpcMock }),
}));

import { updateActivityPhotos } from '../src/lib/db';

beforeEach(() => {
  rpcMock.mockReset();
  rpcMock.mockResolvedValue({ error: null });
});

describe('activity photo updates', () => {
  it('uses the narrow RPC instead of updating the activity table', async () => {
    const photos = ['umsa-storage:activities/activity-a/photo.png'];
    await updateActivityPhotos('activity-a', photos);
    expect(rpcMock).toHaveBeenCalledWith('umsa_update_activity_photos', {
      p_activity_id: 'activity-a',
      p_photo_urls: photos,
    });
  });

  it('surfaces RPC authorization errors', async () => {
    rpcMock.mockResolvedValue({ error: { message: 'not allowed' } });
    await expect(updateActivityPhotos('activity-a', [])).rejects.toThrow('not allowed');
  });
});
