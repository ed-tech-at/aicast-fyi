import { describe, expect, it, vi, beforeEach } from 'vitest';

const db = vi.hoisted(() => ({
    segments: [] as { id: string; trackId: string; position: number; text: string | null; audioId: string | null; type: string }[]
}));

vi.mock('#lib/server/db.ts', () => ({
    prisma: {
        segment: {
            findMany: vi.fn(async ({ where }) => db.segments.filter((s) => s.trackId === where.trackId).sort((a, b) => a.position - b.position)),
            findFirst: vi.fn(async ({ where }) => db.segments.filter((s) => s.trackId === where.trackId).sort((a, b) => b.position - a.position)[0] ?? null),
            findUnique: vi.fn(async ({ where }) => db.segments.find((s) => s.id === where.id) ?? null),
            create: vi.fn(async ({ data }) => {
                db.segments.push(data);
                return data;
            }),
            update: vi.fn(async ({ where, data }) => Object.assign(db.segments.find((s) => s.id === where.id)!, data))
        }
    }
}));

import { appendSegment, reorderSegments, updateSegment } from './segments.ts';

beforeEach(() => {
    db.segments = [
        { id: 'a', trackId: 't', position: 10, text: 'A', audioId: 'audio-a', type: 'text' },
        { id: 'b', trackId: 't', position: 20, text: 'B', audioId: null, type: 'text' },
        { id: 'c', trackId: 't', position: 30, text: 'C', audioId: null, type: 'ai' }
    ];
});

describe('segments', () => {
    it('appends after the last position', async () => {
        const seg = await appendSegment('t', { type: 'ai', studentQuestion: 'Q?' });
        expect(seg).toMatchObject({ trackId: 't', position: 40, type: 'ai', studentQuestion: 'Q?' });
    });

    it('starts at 10 on an empty track', async () => {
        expect((await appendSegment('empty')).position).toBe(10);
    });

    it('reorders: listed ids first, the rest keep their order', async () => {
        await reorderSegments('t', ['c', 'unknown']);
        const order = [...db.segments].sort((x, y) => x.position - y.position).map((s) => `${s.id}${s.position}`);
        expect(order).toEqual(['c10', 'a20', 'b30']);
    });

    it('drops the audio when the text changes', async () => {
        await updateSegment('a', { text: 'A' });
        expect(db.segments[0].audioId).toBe('audio-a');
        await updateSegment('a', { text: 'A2' });
        expect(db.segments[0].audioId).toBeNull();
    });
});
