import { describe, expect, it, vi } from 'vitest';
import { convertToMarkdown, convertWithDocling, DOCLING_URL, extractMarkdown, subtitlesToText } from './docling.ts';

describe('subtitlesToText', () => {
    it('strips WebVTT headers, timestamps and tags', () => {
        const vtt = `WEBVTT

NOTE produced by iMooX
this is ignored

1
00:00:01.000 --> 00:00:03.000
<v Lecturer>Willkommen zum Kurs.

2
00:00:03.500 --> 00:00:05.000
Heute geht es um Photosynthese.`;
        expect(subtitlesToText(vtt)).toBe('Willkommen zum Kurs.\n\nHeute geht es um Photosynthese.');
    });

    it('handles SRT with CRLF', () => {
        const srt = '1\r\n00:00:01,000 --> 00:00:02,000\r\nHello\r\nworld\r\n\r\n2\r\n00:00:02,000 --> 00:00:03,000\r\nAgain\r\n';
        expect(subtitlesToText(srt)).toBe('Hello world\n\nAgain');
    });
});

describe('extractMarkdown', () => {
    it('reads the docling-serve shape', () => {
        expect(extractMarkdown({ document: { md_content: '# Title' }, status: 'success' })).toBe('# Title');
    });
    it('reads flat variants and plain strings', () => {
        expect(extractMarkdown({ markdown: 'a' })).toBe('a');
        expect(extractMarkdown('plain')).toBe('plain');
        expect(extractMarkdown({ documents: [{ md_content: 'x' }, { md_content: 'y' }] })).toBe('x\n\ny');
        expect(extractMarkdown({ nothing: 1 })).toBe('');
    });
});

describe('convertWithDocling', () => {
    const file = new File(['%PDF'], 'slides.pdf', { type: 'application/pdf' });

    it('posts the file with bearer auth and returns markdown', async () => {
        const fetchFn = vi.fn(async () =>
            new Response(JSON.stringify({ document: { md_content: '# Slides\n\nText' } }), {
                headers: { 'content-type': 'application/json' }
            })
        );
        const md = await convertWithDocling(file, 'secret', fetchFn as unknown as typeof fetch);

        expect(md).toBe('# Slides\n\nText');
        const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
        expect(url).toBe(DOCLING_URL);
        expect((init.headers as Record<string, string>).Authorization).toBe('Bearer secret');
        expect((init.body as FormData).get('file')).toBeInstanceOf(File);
    });

    it('throws with status on errors', async () => {
        const fetchFn = vi.fn(async () => new Response('invalid key', { status: 401 }));
        await expect(convertWithDocling(file, 'bad', fetchFn as unknown as typeof fetch)).rejects.toThrow('401');
    });

    it('throws on empty content', async () => {
        const fetchFn = vi.fn(async () => new Response(JSON.stringify({ document: {} }), { headers: { 'content-type': 'application/json' } }));
        await expect(convertWithDocling(file, 'k', fetchFn as unknown as typeof fetch)).rejects.toThrow('no text');
    });
});

describe('convertToMarkdown', () => {
    it('handles text and subtitles locally without a key', async () => {
        const fetchFn = vi.fn();
        expect(await convertToMarkdown(new File(['# Hi '], 'a.md'), null, fetchFn)).toBe('# Hi');
        expect(await convertToMarkdown(new File(['WEBVTT\n\n00:00.000 --> 00:01.000\nHallo'], 'a.vtt'), null, fetchFn)).toBe('Hallo');
        expect(fetchFn).not.toHaveBeenCalled();
    });

    it('requires a docling key for other formats', async () => {
        await expect(convertToMarkdown(new File(['x'], 'a.docx'), null)).rejects.toThrow('Docling');
    });
});
