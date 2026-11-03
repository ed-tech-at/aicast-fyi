import { describe, expect, it, vi } from 'vitest';

vi.mock('$app/env/private', () => ({ OPENAI_MODEL: undefined, OPENAI_AGENT_MODEL: undefined }));
vi.mock('#lib/server/db.ts', () => ({ prisma: {} }));

import type { Segment } from '@prisma/client';
import { buildSystemPrompt, runBuildAgent, speechIssues, type AgentDeps, type AgentInput } from './agent.ts';

const input: AgentInput = {
    markdown: '# Photosynthese\nPflanzen wandeln Lichtenergie in chemische Energie um.\n# Chlorophyll\nDer grüne Farbstoff.',
    analysis: {
        title: 'Photosynthese',
        language: 'de',
        summary: 'Grundlagen',
        audience: 'Schule',
        keyConcepts: ['Chlorophyll'],
        suitable: [],
        unsuitable: [],
        outline: [],
        questions: []
    },
    questions: [{ id: 'q1', text: 'Wie lang?', options: [] }],
    answers: { q1: 'Kurz, 5 Minuten' }
};

const LONG_TEXT = 'Pflanzen nutzen Sonnenlicht, Wasser und Kohlendioxid, um daraus Zucker und Sauerstoff herzustellen, und das passiert im Blatt.';

type Call = { name: string; args: Record<string, unknown> };

/** Fake OpenAI client: agent calls get the next scripted tool calls, review calls get `review`. */
function setup(script: (Call[] | ((segs: Segment[]) => Call[]))[], review = { passed: true, issues: [] as string[] }) {
    const segments: Segment[] = [];
    let step = 0;
    let callId = 0;

    const create = vi.fn(async (body: any) => {
        if (body.response_format) {
            return { choices: [{ message: { content: JSON.stringify(review) } }] };
        }
        const entry = script[step++] ?? [];
        const calls = typeof entry === 'function' ? entry(segments) : entry;
        return {
            choices: [{
                message: {
                    role: 'assistant',
                    content: calls.length ? null : 'thinking',
                    tool_calls: calls.length
                        ? calls.map((c) => ({ id: `c${callId++}`, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args) } }))
                        : undefined
                }
            }]
        };
    });

    const deps: AgentDeps = {
        client: { chat: { completions: { create } } } as any,
        listSegments: async () => [...segments],
        appendSegment: async (data) => {
            const seg = { id: `s${segments.length + 1}`, type: 'text', text: null, studentQuestion: null, systemPrompt: null, defaultAnswer: null, ...data } as Segment;
            segments.push(seg);
            return seg;
        },
        updateSegment: async (id, data) => {
            const seg = segments.find((s) => s.id === id)!;
            Object.assign(seg, data);
            return seg;
        },
        reorderSegments: vi.fn(async () => {}),
        setTrackMeta: vi.fn(async () => {}),
        generate: vi.fn(async (_p: string, answer: string) => `Du hast gesagt: ${answer}. ${LONG_TEXT}`),
        log: vi.fn(async () => {})
    };
    return { deps, create, segments };
}

const lastToolResult = (create: ReturnType<typeof vi.fn>, name: string) => {
    for (const call of [...create.mock.calls].reverse()) {
        const messages = call[0].messages as any[];
        const assistant = [...messages].reverse().find((m) => m.tool_calls?.some((t: any) => t.function.name === name));
        if (assistant) {
            const id = assistant.tool_calls.find((t: any) => t.function.name === name).id;
            return JSON.parse(messages.find((m) => m.tool_call_id === id).content);
        }
    }
};

const dynamic = { purpose: 'activation', studentQuestion: 'Was weißt du über Pflanzen?', systemPrompt: 'Erkläre ...', defaultAnswer: 'Nicht viel' };

describe('runBuildAgent', () => {
    it('builds, tests and finishes', async () => {
        const { deps, create, segments } = setup([
            [{ name: 'set_track_meta', args: { title: 'Photosynthese', desc: 'Kurz' } }],
            [{ name: 'add_fixed_segment', args: { purpose: 'intro', text: LONG_TEXT } }, { name: 'add_dynamic_segment', args: dynamic }],
            [{ name: 'test_dynamic_segment', args: { segmentId: 's2', sampleAnswers: ['Biologie-Studium', 'nichts'] } }],
            [{ name: 'finish', args: { summary: 'Fertig gebaut' } }]
        ]);

        const result = await runBuildAgent(input, deps);

        expect(result).toEqual({ finished: true, summary: 'Fertig gebaut', steps: 4 });
        expect(segments.map((s) => s.type)).toEqual(['text', 'ai']);
        expect(deps.setTrackMeta).toHaveBeenCalledWith('Photosynthese', 'Kurz');
        expect(deps.generate).toHaveBeenCalledTimes(2);
        expect(deps.generate).toHaveBeenCalledWith('Erkläre ...', 'Biologie-Studium', 's2');
        expect(lastToolResult(create, 'test_dynamic_segment').passed).toBe(true);
        // gpt-5-mini (default) rejects a custom temperature
        expect(create.mock.calls[0][0].model).toBe('gpt-5-mini');
        expect(create.mock.calls[0][0]).not.toHaveProperty('temperature');
    });

    it('refuses to finish with untested or changed dynamic segments', async () => {
        const { deps, create } = setup([
            [{ name: 'add_dynamic_segment', args: dynamic }],
            [{ name: 'finish', args: { summary: 'x' } }],
            [{ name: 'test_dynamic_segment', args: { segmentId: 's1', sampleAnswers: ['a'] } }],
            [{ name: 'update_segment', args: { segmentId: 's1', systemPrompt: 'Neu' } }],
            [{ name: 'finish', args: { summary: 'x' } }]
        ]);

        const result = await runBuildAgent(input, deps, 5);

        expect(result.finished).toBe(false);
        expect(lastToolResult(create, 'finish')).toMatchObject({ segmentIds: ['s1'] });
    });

    it('reports failed tests to the agent', async () => {
        const { deps, create } = setup(
            [[{ name: 'add_dynamic_segment', args: dynamic }], [{ name: 'test_dynamic_segment', args: { segmentId: 's1', sampleAnswers: [] } }]],
            { passed: false, issues: ['ignores the answer'] }
        );

        await runBuildAgent(input, deps, 2);

        const result = lastToolResult(create, 'test_dynamic_segment');
        expect(result.passed).toBe(false);
        // falls back to the default answer
        expect(result.results[0]).toMatchObject({ answer: 'Nicht viel', issues: ['ignores the answer'] });
    });

    it('returns tool errors to the model instead of crashing', async () => {
        const { deps, create } = setup([
            [{ name: 'get_source_section', args: { index: 99 } }],
            [{ name: 'update_segment', args: { segmentId: 'missing', text: 'x' } }],
            [{ name: 'get_source_section', args: { index: 1 } }]
        ]);
        deps.updateSegment = async () => {
            throw new Error('Segment not found');
        };

        const result = await runBuildAgent(input, deps, 3);

        expect(result.finished).toBe(false);
        expect(lastToolResult(create, 'update_segment')).toEqual({ error: 'Segment not found' });
        expect(lastToolResult(create, 'get_source_section')).toEqual({ heading: 'Chlorophyll', text: 'Der grüne Farbstoff.' });
    });

    it('nudges the model when it answers without tool calls', async () => {
        const { deps, create } = setup([[], [{ name: 'add_fixed_segment', args: { purpose: 'intro', text: LONG_TEXT } }], [{ name: 'finish', args: { summary: '' } }]]);

        const result = await runBuildAgent(input, deps);

        expect(result.finished).toBe(true);
        // the agent keeps one growing message list: system, user, assistant (no tools), nudge, ...
        const messages = create.mock.calls.at(-1)![0].messages;
        expect(messages[2]).toMatchObject({ role: 'assistant', content: 'thinking' });
        expect(messages[3]).toMatchObject({ role: 'user' });
    });
});

describe('speechIssues', () => {
    it('flags markdown, urls and length', () => {
        expect(speechIssues('# Title\n- item')).toContain('contains markdown headings or list markers');
        expect(speechIssues(`${LONG_TEXT} siehe https://imoox.at`)).toContain('contains URLs, which do not work in audio');
        expect(speechIssues('zu kurz')[0]).toMatch(/very short/);
        expect(speechIssues(LONG_TEXT)).toEqual([]);
    });
});

describe('buildSystemPrompt', () => {
    it('contains language, teacher answers and the outline', () => {
        const prompt = buildSystemPrompt(input);
        expect(prompt).toContain('language "de"');
        expect(prompt).toContain('Answer: Kurz, 5 Minuten');
        expect(prompt).toContain('[1] Chlorophyll');
    });
});
