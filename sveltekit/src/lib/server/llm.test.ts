import { describe, expect, it, vi } from 'vitest';

vi.mock('$app/env/private', () => ({ OPENAI_MODEL: undefined, OPENAI_AGENT_MODEL: undefined }));
vi.mock('#lib/server/db.ts', () => ({ prisma: {} }));

import { AGENT_MODEL, SEGMENT_MODEL, temperatureFor } from './llm.ts';

describe('models', () => {
    it('defaults to gpt-5-mini', () => {
        expect(SEGMENT_MODEL).toBe('gpt-5-mini');
        expect(AGENT_MODEL).toBe('gpt-5-mini');
    });

    it('omits temperature for reasoning models only', () => {
        expect(temperatureFor('gpt-5-mini', 0.7)).toEqual({});
        expect(temperatureFor('o4-mini', 0.7)).toEqual({});
        expect(temperatureFor('gpt-4o-mini', 0.7)).toEqual({ temperature: 0.7 });
        expect(temperatureFor('gpt-4.1', 0.3)).toEqual({ temperature: 0.3 });
    });
});
