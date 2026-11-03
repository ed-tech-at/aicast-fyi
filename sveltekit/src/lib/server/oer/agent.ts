import type OpenAI from 'openai';
import type { ChatCompletionMessageParam, ChatCompletionTool } from 'openai/resources/chat/completions';
import type { Segment } from '@prisma/client';
import { AGENT_MODEL, callStructured, temperatureFor } from '#lib/server/llm.ts';
import { outlineOf, splitSections, type OerAnalysis, type TeacherQuestion } from './analyse.ts';
import type { SegmentData } from '#lib/server/segments.ts';

type ChatClient = Pick<OpenAI, 'chat'>;

export interface AgentLogEntry {
    at: string;
    kind: 'info' | 'tool' | 'test' | 'warning' | 'done';
    message: string;
    detail?: unknown;
}

/** Everything the agent touches, injected so it can run against fakes in tests. */
export interface AgentDeps {
    client: ChatClient;
    model?: string;
    listSegments(): Promise<Segment[]>;
    appendSegment(data: SegmentData): Promise<Segment>;
    updateSegment(segmentId: string, data: SegmentData): Promise<Segment>;
    reorderSegments(segmentIds: string[]): Promise<void>;
    setTrackMeta(title: string, desc: string): Promise<void>;
    /** Generates a dynamic segment text exactly like an episode would (generateLLMResponse). */
    generate(systemPrompt: string, studentAnswer: string, segmentId: string): Promise<string>;
    log(entry: AgentLogEntry): Promise<void>;
}

export interface AgentInput {
    markdown: string;
    analysis: OerAnalysis;
    questions: TeacherQuestion[];
    answers: Record<string, string>;
}

export interface AgentResult {
    finished: boolean;
    summary: string;
    steps: number;
}

const MAX_SECTION_CHARS = 8_000;
const MAX_SAMPLE_ANSWERS = 3;

const tools: ChatCompletionTool[] = [
    {
        type: 'function',
        function: {
            name: 'get_source_section',
            description: 'Returns the full text of a section of the source material by its index from the outline.',
            parameters: {
                type: 'object',
                properties: { index: { type: 'integer' } },
                required: ['index']
            }
        }
    },
    {
        type: 'function',
        function: {
            name: 'set_track_meta',
            description: 'Sets the title and a short description of the AIcast track.',
            parameters: {
                type: 'object',
                properties: { title: { type: 'string' }, desc: { type: 'string' } },
                required: ['title', 'desc']
            }
        }
    },
    {
        type: 'function',
        function: {
            name: 'add_fixed_segment',
            description: 'Appends a fixed segment: a spoken text that is identical for all learners. Plain text only, written for listening.',
            parameters: {
                type: 'object',
                properties: {
                    purpose: { type: 'string', description: 'e.g. intro, core content, summary, outro' },
                    text: { type: 'string' }
                },
                required: ['purpose', 'text']
            }
        }
    },
    {
        type: 'function',
        function: {
            name: 'add_dynamic_segment',
            description:
                'Appends a dynamic (personalized) segment. The learner answers studentQuestion before listening; at runtime an LLM receives systemPrompt as instruction and the learner answer as input and produces the spoken text. The systemPrompt must be self-contained: include the relevant facts from the source, the goal of the segment, language, tone and target length. The LLM sees nothing else.',
            parameters: {
                type: 'object',
                properties: {
                    purpose: { type: 'string', description: 'e.g. activation, transfer, reflection' },
                    studentQuestion: { type: 'string' },
                    systemPrompt: { type: 'string' },
                    defaultAnswer: { type: 'string', description: 'Plausible example answer, used for previews' }
                },
                required: ['purpose', 'studentQuestion', 'systemPrompt', 'defaultAnswer']
            }
        }
    },
    {
        type: 'function',
        function: {
            name: 'update_segment',
            description: 'Changes fields of an existing segment. Only pass the fields to change.',
            parameters: {
                type: 'object',
                properties: {
                    segmentId: { type: 'string' },
                    text: { type: 'string' },
                    studentQuestion: { type: 'string' },
                    systemPrompt: { type: 'string' },
                    defaultAnswer: { type: 'string' }
                },
                required: ['segmentId']
            }
        }
    },
    {
        type: 'function',
        function: {
            name: 'test_dynamic_segment',
            description:
                'Generates the segment for 1-3 simulated learner answers (diverse ones, incl. a short or off-topic one) and has the output reviewed. Every dynamic segment must pass a test after its last change before finish.',
            parameters: {
                type: 'object',
                properties: {
                    segmentId: { type: 'string' },
                    sampleAnswers: { type: 'array', items: { type: 'string' } }
                },
                required: ['segmentId', 'sampleAnswers']
            }
        }
    },
    {
        type: 'function',
        function: {
            name: 'reorder_segments',
            description: 'Sets the order of the segments.',
            parameters: {
                type: 'object',
                properties: { segmentIds: { type: 'array', items: { type: 'string' } } },
                required: ['segmentIds']
            }
        }
    },
    {
        type: 'function',
        function: {
            name: 'list_segments',
            description: 'Lists the current segments of the track in order.',
            parameters: { type: 'object', properties: {} }
        }
    },
    {
        type: 'function',
        function: {
            name: 'finish',
            description: 'Ends the build. Only possible when all dynamic segments passed their tests.',
            parameters: {
                type: 'object',
                properties: { summary: { type: 'string', description: 'Short note for the teacher about what was built and what to check' } },
                required: ['summary']
            }
        }
    }
];

const reviewSchema = {
    type: 'object',
    additionalProperties: false,
    required: ['passed', 'issues'],
    properties: {
        passed: { type: 'boolean' },
        issues: { type: 'array', items: { type: 'string' } }
    }
};

const REVIEW_SYSTEM = `You review a personalized segment of an educational audio podcast. Check:
1. factually correct and consistent with the teacher's instruction,
2. actually refers to the learner's answer (also handles short or off-topic answers gracefully),
3. suitable for listening: plain spoken text, no markdown, lists, URLs or formulas; reasonable length (about 60-250 words),
4. right language and tone.
passed=false only for real problems. List concrete issues.`;

/** Cheap local checks for texts that will be read by TTS. */
export function speechIssues(text: string): string[] {
    const issues: string[] = [];
    if (/^\s*(#{1,6}\s|[-*+]\s|\d+\.\s)/m.test(text)) issues.push('contains markdown headings or list markers');
    if (/\*\*|__|`|\|.*\|/.test(text)) issues.push('contains markdown formatting or tables');
    if (/https?:\/\//.test(text)) issues.push('contains URLs, which do not work in audio');
    const words = text.split(/\s+/).filter(Boolean).length;
    if (words < 15) issues.push(`very short (${words} words)`);
    if (words > 900) issues.push(`very long (${words} words, about ${Math.round(words / 150)} min) - consider splitting`);
    return issues;
}

export function buildSystemPrompt(input: AgentInput): string {
    const { analysis, questions, answers } = input;
    const sections = splitSections(input.markdown);
    const qa = questions.map((q) => `- ${q.text}\n  Answer: ${answers[q.id]?.trim() || '(no answer, use your judgment)'}`).join('\n');

    return `You are an agent that builds an AIcast (personalized educational audio podcast) from Open Educational Resources, using tools.

Segmentation scheme (default, adapt it to the material and the teacher's answers):
1. Intro (fixed): topic, why it matters, learning goals.
2. Activation (dynamic): asks for prior knowledge or context, connects the topic to it.
3. Core content 1..n (fixed): the substance of the material, rewritten for listening. One concept per segment, 150-500 words each.
4. Transfer (dynamic): example or application in the learner's field of study, job or interests.
5. Summary (fixed): key takeaways.
6. Reflection / outro (dynamic or fixed): a personal question to think about, goodbye.

Rules:
- Write everything in language "${analysis.language}". Spoken style: short sentences, no markdown, no lists, no URLs, spell out formulas and abbreviations where needed.
- Stay faithful to the source. Read the relevant sections with get_source_section before writing core content. Do not invent facts.
- Leave out parts that do not work as audio (see analysis) or mention them briefly ("in the course material you find a table ...").
- Dynamic segments: studentQuestion is short and answerable in one sentence. systemPrompt is self-contained (facts from the source, goal, tone, language, length 80-200 words, "address the learner directly, refer to their answer, plain text only"). Test each with test_dynamic_segment, fix it with update_segment if the test fails, and test again.
- Respect the teacher's answers below; they override the defaults.
- Start with set_track_meta, then build the segments in order, then test, then finish. Work efficiently.

Analysis of the material:
${JSON.stringify({ ...analysis, questions: undefined }, null, 2)}

Teacher's answers:
${qa}

Section outline of the source (use get_source_section to read):
${outlineOf(sections)}`;
}

export async function runBuildAgent(input: AgentInput, deps: AgentDeps, maxSteps = 40): Promise<AgentResult> {
    const sections = splitSections(input.markdown);
    // segmentId -> passed after last change
    const tested = new Map<string, boolean>();
    let finished = false;
    let summary = '';

    const log = (kind: AgentLogEntry['kind'], message: string, detail?: unknown) =>
        deps.log({ at: new Date().toISOString(), kind, message, detail });

    async function handle(name: string, args: any): Promise<unknown> {
        switch (name) {
            case 'get_source_section': {
                const s = sections[args.index];
                if (!s) return { error: `No section with index ${args.index}` };
                return { heading: s.heading, text: s.text.slice(0, MAX_SECTION_CHARS) };
            }
            case 'set_track_meta': {
                await deps.setTrackMeta(args.title, args.desc);
                await log('tool', `Titel gesetzt: ${args.title}`);
                return { ok: true };
            }
            case 'add_fixed_segment': {
                const seg = await deps.appendSegment({ type: 'text', text: args.text });
                const warnings = speechIssues(args.text);
                await log('tool', `Fixes Segment (${args.purpose}) angelegt`, { segmentId: seg.id, warnings });
                return { segmentId: seg.id, warnings };
            }
            case 'add_dynamic_segment': {
                const seg = await deps.appendSegment({
                    type: 'ai',
                    studentQuestion: args.studentQuestion,
                    systemPrompt: args.systemPrompt,
                    defaultAnswer: args.defaultAnswer
                });
                tested.set(seg.id, false);
                await log('tool', `Dynamisches Segment (${args.purpose}) angelegt: „${args.studentQuestion}“`, { segmentId: seg.id });
                return { segmentId: seg.id, note: 'Test this segment with test_dynamic_segment.' };
            }
            case 'update_segment': {
                const { segmentId, ...fields } = args;
                const data: SegmentData = {};
                for (const key of ['text', 'studentQuestion', 'systemPrompt', 'defaultAnswer'] as const) {
                    if (typeof fields[key] === 'string') data[key] = fields[key];
                }
                const seg = await deps.updateSegment(segmentId, data);
                if (seg.type === 'ai') tested.set(seg.id, false);
                await log('tool', `Segment überarbeitet (${Object.keys(data).join(', ')})`, { segmentId });
                return { ok: true, warnings: seg.type === 'text' && seg.text ? speechIssues(seg.text) : [] };
            }
            case 'test_dynamic_segment': {
                const seg = (await deps.listSegments()).find((s) => s.id === args.segmentId);
                if (!seg || seg.type !== 'ai' || !seg.systemPrompt) return { error: 'Not a dynamic segment' };

                const answers: string[] = (args.sampleAnswers ?? []).filter(Boolean).slice(0, MAX_SAMPLE_ANSWERS);
                if (answers.length === 0) answers.push(seg.defaultAnswer || '-');

                const results = [];
                for (const answer of answers) {
                    const output = await deps.generate(seg.systemPrompt, answer, seg.id);
                    const review = await callStructured<{ passed: boolean; issues: string[] }>(deps.client, {
                        model: deps.model,
                        schemaName: 'segment_review',
                        schema: reviewSchema,
                        system: REVIEW_SYSTEM,
                        user: `Teacher instruction (system prompt):\n${seg.systemPrompt}\n\nQuestion to the learner: ${seg.studentQuestion}\nLearner answer: ${answer}\n\nGenerated segment:\n${output}`
                    });
                    const issues = [...review.issues, ...speechIssues(output)];
                    results.push({ answer, output, passed: review.passed, issues });
                }

                const passed = results.every((r) => r.passed);
                tested.set(seg.id, passed);
                await log('test', `Test „${seg.studentQuestion}“: ${passed ? 'bestanden' : 'nicht bestanden'}`, { segmentId: seg.id, results });
                return { passed, results };
            }
            case 'reorder_segments': {
                await deps.reorderSegments(args.segmentIds ?? []);
                await log('tool', 'Reihenfolge angepasst');
                return { ok: true };
            }
            case 'list_segments': {
                const segs = await deps.listSegments();
                return segs.map((s) => ({
                    segmentId: s.id,
                    type: s.type === 'ai' ? 'dynamic' : 'fixed',
                    preview: (s.type === 'ai' ? s.studentQuestion : s.text)?.slice(0, 120),
                    tested: s.type === 'ai' ? tested.get(s.id) ?? false : undefined
                }));
            }
            case 'finish': {
                const segs = await deps.listSegments();
                if (segs.length === 0) return { error: 'The track has no segments yet.' };
                const untested = segs.filter((s) => s.type === 'ai' && !tested.get(s.id));
                if (untested.length > 0) {
                    return { error: 'These dynamic segments have not passed a test since their last change', segmentIds: untested.map((s) => s.id) };
                }
                finished = true;
                summary = args.summary ?? '';
                return { ok: true };
            }
            default:
                return { error: `Unknown tool ${name}` };
        }
    }

    const messages: ChatCompletionMessageParam[] = [
        { role: 'system', content: buildSystemPrompt(input) },
        { role: 'user', content: 'Build the AIcast now.' }
    ];

    await log('info', 'Agent gestartet');

    let step = 0;
    while (!finished && step < maxSteps) {
        step++;
        const model = deps.model ?? AGENT_MODEL;
        const res = await deps.client.chat.completions.create({
            model,
            ...temperatureFor(model, 0.4),
            messages,
            tools
        });
        const msg = res.choices[0]?.message;
        if (!msg) throw new Error('Empty agent response');
        messages.push(msg);

        if (!msg.tool_calls?.length) {
            messages.push({ role: 'user', content: 'Continue by calling tools. Call finish when the track is complete and tested.' });
            continue;
        }

        for (const call of msg.tool_calls) {
            if (call.type !== 'function') continue;
            let result: unknown;
            try {
                result = await handle(call.function.name, JSON.parse(call.function.arguments || '{}'));
            } catch (error) {
                result = { error: error instanceof Error ? error.message : String(error) };
                await log('warning', `Tool ${call.function.name} fehlgeschlagen`, result);
            }
            messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(result) });
        }
    }

    if (finished) {
        await log('done', summary || 'Fertig');
    } else {
        await log('warning', `Agent nach ${step} Schritten ohne finish beendet – bitte Segmente prüfen`);
    }
    return { finished, summary, steps: step };
}
