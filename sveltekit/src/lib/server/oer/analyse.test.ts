import { describe, expect, it, vi } from 'vitest';

vi.mock('$app/env/private', () => ({ OPENAI_MODEL: undefined, OPENAI_AGENT_MODEL: undefined }));
vi.mock('#lib/server/db.ts', () => ({ prisma: {} }));

import { analyseOer, normalizeQuestions, splitSections } from './analyse.ts';

function fakeClient(responder: (body: any) => unknown) {
    const create = vi.fn(async (body: any) => ({
        choices: [{ message: { content: JSON.stringify(responder(body)) } }]
    }));
    return { client: { chat: { completions: { create } } } as any, create };
}

const analysisResult = (questions: { text: string; options: string[] }[]) => ({
    title: 'Photosynthese',
    language: 'de',
    summary: 's',
    audience: 'a',
    keyConcepts: ['Chlorophyll'],
    suitable: [],
    unsuitable: [],
    outline: [],
    questions
});

describe('splitSections', () => {
    it('splits at headings and keeps text before the first heading', () => {
        const sections = splitSections('Vorwort\n\n# Teil A\nInhalt A\n## Teil B\nInhalt B\n# Leer\n');
        expect(sections.map((s) => s.heading)).toEqual(['Introduction', 'Teil A', 'Teil B']);
        expect(sections[1].text).toBe('Inhalt A');
    });

    it('splits very long sections', () => {
        const sections = splitSections(`# Lang\n${'x'.repeat(25)}`, 10);
        expect(sections.map((s) => s.heading)).toEqual(['Lang (1)', 'Lang (2)', 'Lang (3)']);
        expect(sections.map((s) => s.index)).toEqual([0, 1, 2]);
    });
});

describe('normalizeQuestions', () => {
    it('limits to 4 questions and assigns ids', () => {
        const q = normalizeQuestions(Array.from({ length: 6 }, (_, i) => ({ text: `Q${i}`, options: ['a', ''] })), 'en');
        expect(q).toHaveLength(4);
        expect(q[0]).toEqual({ id: 'q1', text: 'Q0', options: ['a'] });
    });

    it('falls back to one audience question', () => {
        expect(normalizeQuestions([], 'de')[0].text).toMatch(/Vorwissen/);
    });
});

describe('analyseOer', () => {
    it('analyses short material in one call', async () => {
        const { client, create } = fakeClient(() => analysisResult([{ text: 'Zielgruppe?', options: ['Schule', 'Uni'] }]));
        const result = await analyseOer(client, '# Photosynthese\nPflanzen wandeln Licht in Energie um.');

        expect(create).toHaveBeenCalledTimes(1);
        expect(create.mock.calls[0][0].response_format.type).toBe('json_schema');
        expect(create.mock.calls[0][0].messages[1].content).toContain('[0] Photosynthese');
        expect(result.questions).toEqual([{ id: 'q1', text: 'Zielgruppe?', options: ['Schule', 'Uni'] }]);
    });

    it('summarizes long material per section first', async () => {
        const { client, create } = fakeClient((body) =>
            body.response_format.json_schema.name === 'section_summary' ? { summary: 'kurz' } : analysisResult([{ text: 'Q', options: [] }])
        );
        const long = Array.from({ length: 4 }, (_, i) => `# Kapitel ${i}\n${'Text '.repeat(4000)}`).join('\n');
        await analyseOer(client, long);

        // 4 chapters of 20k chars -> split into 4 sections of <= 20k + analysis call
        const names = create.mock.calls.map((c) => c[0].response_format.json_schema.name);
        expect(names.filter((n) => n === 'section_summary').length).toBeGreaterThanOrEqual(4);
        expect(names.at(-1)).toBe('oer_analysis');
        expect(create.mock.calls.at(-1)![0].messages[1].content).toContain('(summary)');
    });

    it('rejects empty material', async () => {
        const { client } = fakeClient(() => ({}));
        await expect(analyseOer(client, '   ')).rejects.toThrow('no text');
    });
});
