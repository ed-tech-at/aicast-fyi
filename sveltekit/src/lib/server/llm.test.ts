import { beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMock = vi.hoisted(() => ({
    segment: { findFirst: vi.fn() },
    lLMGeneratedText: { findFirst: vi.fn(), create: vi.fn() }
}));

vi.mock('$lib/server/db', () => ({ prisma: prismaMock }));

import { checkOrGenerateLLMResponse } from './llm';

describe('LLM response cache', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        prismaMock.segment.findFirst.mockResolvedValue({
            id: 'segment-1',
            track: {
                apiKeyLLM: {
                    key: 'test-key',
                    endpoint: 'llmduckt'
                }
            },
            oerPassages: []
        });
    });

    it('uses the selected provider and model as part of the cache lookup', async () => {
        prismaMock.lLMGeneratedText.findFirst.mockResolvedValue({ result: 'Cached response' });

        const result = await checkOrGenerateLLMResponse(
            'Explain the topic.',
            'I am a beginner.',
            'segment-1'
        );

        expect(result).toEqual({ response: 'Cached response', cached: true });
        expect(prismaMock.lLMGeneratedText.findFirst).toHaveBeenCalledWith({
            where: {
                segmentId: 'segment-1',
                studentAnswer: 'I am a beginner.',
                systemPrompt: 'Explain the topic.',
                sourceContextHash: null,
                provider: 'llmduckt',
                model: 'tugrazflaait/zgx-2/mistral-small-4'
            },
            orderBy: { createdDate: 'desc' }
        });
    });
});
