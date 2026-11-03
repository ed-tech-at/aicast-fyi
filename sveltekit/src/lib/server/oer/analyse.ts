import type OpenAI from 'openai';
import { callStructured } from '#lib/server/llm.ts';

type ChatClient = Pick<OpenAI, 'chat'>;

export interface Section {
    index: number;
    heading: string;
    text: string;
}

export interface TeacherQuestion {
    id: string;
    text: string;
    options: string[];
}

export interface OerAnalysis {
    title: string;
    language: string;
    summary: string;
    audience: string;
    keyConcepts: string[];
    suitable: string[];
    unsuitable: string[];
    outline: { purpose: string; type: 'fixed' | 'dynamic'; sectionIndexes: number[]; note: string }[];
    questions: TeacherQuestion[];
}

// above this the document is summarized section by section first
const DIRECT_LIMIT = 60_000;
const CHUNK_SIZE = 20_000;
const MAX_QUESTIONS = 4;

/**
 * Splits Markdown into sections at headings (#..###). Text before the first heading
 * becomes an "Introduction" section. Very long sections are split further.
 */
export function splitSections(markdown: string, maxChars = CHUNK_SIZE): Section[] {
    const raw: { heading: string; lines: string[] }[] = [];
    let current = { heading: 'Introduction', lines: [] as string[] };

    for (const line of markdown.split('\n')) {
        const m = /^(#{1,3})\s+(.+)$/.exec(line);
        if (m) {
            if (current.lines.join('').trim()) raw.push(current);
            current = { heading: m[2].trim(), lines: [] };
        } else {
            current.lines.push(line);
        }
    }
    if (current.lines.join('').trim()) raw.push(current);

    const sections: Section[] = [];
    for (const s of raw) {
        const text = s.lines.join('\n').trim();
        for (let i = 0, part = 1; i < text.length; i += maxChars, part++) {
            const heading = text.length > maxChars ? `${s.heading} (${part})` : s.heading;
            sections.push({ index: sections.length, heading, text: text.slice(i, i + maxChars) });
        }
    }
    return sections;
}

export function outlineOf(sections: Section[]): string {
    return sections.map((s) => `[${s.index}] ${s.heading} (${s.text.length} chars)`).join('\n');
}

const ANALYSIS_SYSTEM = `You are an instructional designer who turns Open Educational Resources (OER) into short educational audio podcasts ("AIcasts").
An AIcast is a sequence of segments:
- fixed segments: spoken texts that are identical for every learner (intro, core content explanations, summary). They must be rewritten for listening, not read out from slides.
- dynamic segments: before listening, the learner answers one short question (e.g. prior knowledge, field of study, interests). An LLM then generates a personalized spoken text from the teacher's prompt and that answer (activation of prior knowledge, transfer examples, reflection).

Analyse the material and decide what is suitable for audio (explanations, narratives, concepts, examples) and what is not (formulas, large tables, code, figures without explanation, administrative information).
Propose an outline that mixes fixed and dynamic segments (typically 4-9 segments, 5-15 minutes of audio).
Then ask the teacher 1 to 4 short questions whose answers you really need to build a good AIcast, e.g. target audience and prior knowledge, desired length and depth, tone, which personalization dimension to use, which parts to focus on. Offer 2-4 answer options per question where sensible. Do not ask what is already clear from the material.
Write all fields in the language of the material (use the same language for questions).`;

const analysisSchema = {
    type: 'object',
    additionalProperties: false,
    required: ['title', 'language', 'summary', 'audience', 'keyConcepts', 'suitable', 'unsuitable', 'outline', 'questions'],
    properties: {
        title: { type: 'string' },
        language: { type: 'string', description: 'ISO 639-1 code of the material, e.g. de or en' },
        summary: { type: 'string' },
        audience: { type: 'string', description: 'Presumed target audience and prior knowledge' },
        keyConcepts: { type: 'array', items: { type: 'string' } },
        suitable: { type: 'array', items: { type: 'string' }, description: 'Parts that work well as audio' },
        unsuitable: { type: 'array', items: { type: 'string' }, description: 'Parts that do not work as audio, and why' },
        outline: {
            type: 'array',
            items: {
                type: 'object',
                additionalProperties: false,
                required: ['purpose', 'type', 'sectionIndexes', 'note'],
                properties: {
                    purpose: { type: 'string' },
                    type: { type: 'string', enum: ['fixed', 'dynamic'] },
                    sectionIndexes: { type: 'array', items: { type: 'integer' } },
                    note: { type: 'string' }
                }
            }
        },
        questions: {
            type: 'array',
            items: {
                type: 'object',
                additionalProperties: false,
                required: ['text', 'options'],
                properties: {
                    text: { type: 'string' },
                    options: { type: 'array', items: { type: 'string' } }
                }
            }
        }
    }
};

const summarySchema = {
    type: 'object',
    additionalProperties: false,
    required: ['summary'],
    properties: { summary: { type: 'string' } }
};

/**
 * Builds the material view the analysis prompt sees. Short documents are passed as is,
 * long ones are condensed per section (map step) first.
 */
async function materialForAnalysis(client: ChatClient, sections: Section[], model?: string): Promise<string> {
    const total = sections.reduce((n, s) => n + s.text.length, 0);
    if (total <= DIRECT_LIMIT) {
        return sections.map((s) => `## [${s.index}] ${s.heading}\n${s.text}`).join('\n\n');
    }

    const summaries = await Promise.all(
        sections.map((s) =>
            callStructured<{ summary: string }>(client, {
                model,
                schemaName: 'section_summary',
                schema: summarySchema,
                system: 'Summarize this section of teaching material in its original language. Keep all key concepts, definitions, examples and facts. Max 250 words.',
                user: `# ${s.heading}\n${s.text}`
            })
        )
    );
    return sections.map((s, i) => `## [${s.index}] ${s.heading} (summary)\n${summaries[i].summary}`).join('\n\n');
}

export function normalizeQuestions(questions: { text: string; options: string[] }[], language: string): TeacherQuestion[] {
    const cleaned = questions
        .filter((q) => q.text?.trim())
        .slice(0, MAX_QUESTIONS)
        .map((q, i) => ({ id: `q${i + 1}`, text: q.text.trim(), options: (q.options ?? []).filter(Boolean) }));

    if (cleaned.length > 0) return cleaned;

    return [
        language === 'de'
            ? { id: 'q1', text: 'Für wen ist der AIcast gedacht und welches Vorwissen haben die Lernenden?', options: [] }
            : { id: 'q1', text: 'Who is the AIcast for and what prior knowledge do the learners have?', options: [] }
    ];
}

export async function analyseOer(client: ChatClient, markdown: string, model?: string): Promise<OerAnalysis> {
    const sections = splitSections(markdown);
    if (sections.length === 0) {
        throw new Error('The material contains no text');
    }

    const material = await materialForAnalysis(client, sections, model);
    const result = await callStructured<Omit<OerAnalysis, 'questions'> & { questions: { text: string; options: string[] }[] }>(client, {
        model,
        schemaName: 'oer_analysis',
        schema: analysisSchema,
        system: ANALYSIS_SYSTEM,
        user: `Section outline:\n${outlineOf(sections)}\n\nMaterial:\n${material}`
    });

    return { ...result, questions: normalizeQuestions(result.questions, result.language) };
}
