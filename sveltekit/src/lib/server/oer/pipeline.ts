import OpenAI from 'openai';
import type { Prisma } from '@prisma/client';
import * as env from '$app/env/private';
import { prisma } from '#lib/server/db.ts';
import { AGENT_MODEL, generateLLMResponse } from '#lib/server/llm.ts';
import { newTrackUUID } from '#lib/server/utils.ts';
import { appendSegment, listSegments, reorderSegments, updateSegment } from '#lib/server/segments.ts';
import { convertToMarkdown } from './docling.ts';
import { analyseOer, type OerAnalysis, type TeacherQuestion } from './analyse.ts';
import { runBuildAgent, type AgentLogEntry } from './agent.ts';

export type OerStatus = 'converting' | 'analysing' | 'awaiting_answers' | 'building' | 'done' | 'error';

// imports currently processed by this server process
const running = new Set<string>();

export function isRunning(importId: string): boolean {
    return running.has(importId);
}

/**
 * Runs a long task detached from the request (adapter-node is a long-lived process).
 * The UI polls the OerImport row for progress; failures end up in status "error".
 */
function runInBackground(importId: string, task: () => Promise<void>) {
    if (running.has(importId)) return;
    running.add(importId);

    task()
        .catch(async (error) => {
            console.error(`OER import ${importId} failed:`, error);
            await prisma.oerImport.update({
                where: { id: importId },
                data: { status: 'error', error: error instanceof Error ? error.message : String(error) }
            });
        })
        .finally(() => running.delete(importId));
}

async function setStatus(importId: string, status: OerStatus, data: Prisma.OerImportUpdateInput = {}) {
    await prisma.oerImport.update({ where: { id: importId }, data: { ...data, status, error: null } });
}

async function llmClientFor(apiKeyLLMId: number | null): Promise<OpenAI> {
    const key = apiKeyLLMId ? await prisma.apiKey.findUnique({ where: { id: apiKeyLLMId } }) : null;
    if (!key?.key) {
        throw new Error('No OpenAI API key selected');
    }
    return new OpenAI({ apiKey: key.key });
}

export async function doclingKeyFor(userId: string): Promise<string | null> {
    const key = await prisma.apiKey.findFirst({
        where: { userId, endpoint: 'docling' },
        orderBy: { createdDate: 'desc' }
    });
    return key?.key || env.DOCLING_API_KEY || null;
}

async function analyse(importId: string) {
    const imp = await prisma.oerImport.findUniqueOrThrow({ where: { id: importId } });
    if (!imp.markdown) throw new Error('No converted material');

    await setStatus(importId, 'analysing');
    const analysis = await analyseOer(await llmClientFor(imp.apiKeyLLMId), imp.markdown, AGENT_MODEL);
    await setStatus(importId, 'awaiting_answers', {
        analysis: analysis as unknown as Prisma.InputJsonValue,
        questions: analysis.questions as unknown as Prisma.InputJsonValue
    });
}

/** Phase 1+2: convert the upload to Markdown, then analyse it and ask the teacher. */
export function startConversion(importId: string, file: File | null) {
    runInBackground(importId, async () => {
        if (file) {
            const imp = await prisma.oerImport.findUniqueOrThrow({ where: { id: importId } });
            await setStatus(importId, 'converting');
            const markdown = await convertToMarkdown(file, await doclingKeyFor(imp.userId));
            await prisma.oerImport.update({ where: { id: importId }, data: { markdown } });
        }
        await analyse(importId);
    });
}

function slugify(title: string): string {
    return (
        title
            .toLowerCase()
            .normalize('NFKD')
            .replace(/[̀-ͯ]/g, '')
            .replace(/ß/g, 'ss')
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .slice(0, 40) || 'aicast'
    );
}

/** Phase 3: the agent builds and tests a new track from the material and the teacher's answers. */
export function startBuild(importId: string) {
    runInBackground(importId, async () => {
        const imp = await prisma.oerImport.findUniqueOrThrow({ where: { id: importId } });
        if (!imp.markdown || !imp.analysis) throw new Error('Material has not been analysed yet');

        const analysis = imp.analysis as unknown as OerAnalysis;
        const log: AgentLogEntry[] = [];
        await setStatus(importId, 'building', { agentLog: [] });

        // a retry starts with a fresh track
        if (imp.trackId) {
            await prisma.track.delete({ where: { id: imp.trackId } }).catch(() => undefined);
        }
        const track = await prisma.track.create({
            data: {
                id: await newTrackUUID(),
                userId: imp.userId,
                title: analysis.title,
                URL: `${slugify(analysis.title)}-${importId.slice(0, 4)}`,
                apiKeyLLMId: imp.apiKeyLLMId,
                apiKeyAudioId: imp.apiKeyAudioId,
                createdDate: new Date()
            }
        });
        await prisma.oerImport.update({ where: { id: importId }, data: { trackId: track.id } });

        const result = await runBuildAgent(
            {
                markdown: imp.markdown,
                analysis,
                questions: (imp.questions ?? []) as unknown as TeacherQuestion[],
                answers: (imp.teacherAnswers ?? {}) as Record<string, string>
            },
            {
                client: await llmClientFor(imp.apiKeyLLMId),
                model: AGENT_MODEL,
                listSegments: () => listSegments(track.id),
                appendSegment: (data) => appendSegment(track.id, data),
                updateSegment: (segmentId, data) => updateSegment(segmentId, data),
                reorderSegments: (ids) => reorderSegments(track.id, ids),
                setTrackMeta: async (title, desc) => {
                    await prisma.track.update({ where: { id: track.id }, data: { title, desc, updatedDate: new Date() } });
                },
                generate: async (systemPrompt, answer, segmentId) => (await generateLLMResponse(systemPrompt, answer, segmentId)).response,
                log: async (entry) => {
                    log.push(entry);
                    await prisma.oerImport.update({
                        where: { id: importId },
                        data: { agentLog: log as unknown as Prisma.InputJsonValue }
                    });
                }
            }
        );

        if ((await listSegments(track.id)).length === 0) {
            throw new Error('The agent did not create any segments');
        }
        await setStatus(importId, 'done', { analysis: { ...analysis, agentSummary: result.summary } as unknown as Prisma.InputJsonValue });
    });
}

/** Restarts the phase that failed. */
export async function retry(importId: string) {
    const imp = await prisma.oerImport.findUniqueOrThrow({ where: { id: importId } });
    if (!imp.markdown) {
        throw new Error('The upload could not be converted, please upload the file again');
    }
    if (imp.analysis && imp.teacherAnswers) {
        startBuild(importId);
    } else {
        startConversion(importId, null);
    }
}
