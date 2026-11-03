import type { Segment } from '@prisma/client';
import { prisma } from '#lib/server/db.ts';
import { getMaxPosition, newSegmentUUID } from '#lib/server/utils.ts';

export type SegmentData = Partial<Pick<Segment, 'type' | 'text' | 'studentQuestion' | 'systemPrompt' | 'defaultAnswer'>>;

export function listSegments(trackId: string): Promise<Segment[]> {
    return prisma.segment.findMany({
        where: { trackId },
        orderBy: { position: 'asc' }
    });
}

/** Appends a segment at the end of the track (positions are spaced in steps of 10). */
export async function appendSegment(trackId: string, data: SegmentData = {}): Promise<Segment> {
    const position = (await getMaxPosition(trackId)) + 10;
    const id = await newSegmentUUID();

    return prisma.segment.create({
        data: {
            id,
            trackId,
            createdDate: new Date(),
            position,
            type: 'text',
            ...data
        }
    });
}

/** Updates a segment; a changed text invalidates the generated audio. */
export async function updateSegment(segmentId: string, data: SegmentData): Promise<Segment> {
    const old = await prisma.segment.findUnique({ where: { id: segmentId } });
    if (!old) {
        throw new Error('Segment not found');
    }
    const textChanged = data.text !== undefined && data.text !== old.text;

    return prisma.segment.update({
        where: { id: segmentId },
        data: { ...data, ...(textChanged ? { audioId: null } : {}) }
    });
}

/** Puts the given segments first, in this order; segments not listed keep their relative order after them. */
export async function reorderSegments(trackId: string, segmentIds: string[]): Promise<void> {
    const segments = await listSegments(trackId);
    const known = new Set(segments.map((s) => s.id));
    const ordered = [
        ...segmentIds.filter((id) => known.has(id)),
        ...segments.map((s) => s.id).filter((id) => !segmentIds.includes(id))
    ];

    for (const [i, id] of ordered.entries()) {
        await prisma.segment.update({ where: { id }, data: { position: (i + 1) * 10 } });
    }
}
