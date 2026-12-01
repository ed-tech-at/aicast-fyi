import { beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMock = vi.hoisted(() => ({
  track: {
    findFirst: vi.fn(),
    update: vi.fn(),
    delete: vi.fn()
  },
  segment: {
    findFirst: vi.fn(),
    findUnique: vi.fn(),
    findMany: vi.fn(),
    update: vi.fn(),
    create: vi.fn(),
    delete: vi.fn()
  },
  apiKey: {
    count: vi.fn()
  }
}));

vi.mock('$lib/server/db', () => ({ prisma: prismaMock }));
vi.mock('$lib/server/jwt.js', () => ({
  requireLogin: () => ({ id: 'user-1', email: 'owner@example.test', isAdmin: 0 })
}));
vi.mock('$lib/server/audio', () => ({
  checkAudioForTextAndVoice: vi.fn(),
  generateAudio: vi.fn()
}));
vi.mock('$lib/server/llm.js', () => ({ generateLLMResponse: vi.fn() }));

import { POST } from './+server';

function postBody(body: object) {
  return new Request('http://localhost/studio/track-1', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
}

const eventBase = {
  params: { trackId: 'track-1' },
  cookies: {} as never
};

describe('Studio track ownership', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejects changes to a track owned by another user', async () => {
    prismaMock.track.findFirst.mockResolvedValue(null);

    const response = await POST({
      ...eventBase,
      request: postBody({ action: 'updateTrack', form: { title: 'Changed' } })
    } as never);

    expect(response.status).toBe(404);
    expect(prismaMock.track.update).not.toHaveBeenCalled();
  });

  it('rejects changes to a segment outside the owned track', async () => {
    prismaMock.track.findFirst.mockResolvedValue({ id: 'track-1' });
    prismaMock.segment.findFirst.mockResolvedValue(null);

    const response = await POST({
      ...eventBase,
      request: postBody({
        action: 'updateSegment',
        form: { segmentId: 'foreign-segment', text: 'Changed' }
      })
    } as never);

    expect(response.status).toBe(404);
    expect(prismaMock.segment.update).not.toHaveBeenCalled();
  });

  it('rejects an API key that does not belong to the track owner', async () => {
    prismaMock.track.findFirst.mockResolvedValue({ id: 'track-1' });
    prismaMock.apiKey.count.mockResolvedValue(0);

    const response = await POST({
      ...eventBase,
      request: postBody({
        action: 'updateTrack',
        form: { apiKeyLLMId: 99, apiKeyAudioId: null }
      })
    } as never);

    expect(response.status).toBe(400);
    expect(prismaMock.track.update).not.toHaveBeenCalled();
  });
});
