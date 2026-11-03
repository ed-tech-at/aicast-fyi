// Converts uploaded OER material to Markdown.
// Plain text and subtitle files are handled locally, everything else (PDF, DOCX, PPTX, HTML, ...)
// goes through the TU Graz Docling proxy.

export const DOCLING_URL = 'https://llm.tugraz.at/llmapi/proxy/docling/convert';

const DOCLING_TIMEOUT_MS = 5 * 60 * 1000;

const PLAIN_TEXT = /\.(md|markdown|txt)$/i;
const SUBTITLES = /\.(vtt|srt)$/i;

export function isLocallyConvertible(fileName: string): boolean {
    return PLAIN_TEXT.test(fileName) || SUBTITLES.test(fileName);
}

/**
 * Strips cue numbers, timestamps, headers and markup from WebVTT / SRT and
 * merges the cues into paragraphs.
 */
export function subtitlesToText(raw: string): string {
    const lines = raw.replace(/\r/g, '').split('\n');
    const out: string[] = [];
    let skipBlock = false;

    for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed === '') {
            skipBlock = false;
            out.push('');
            continue;
        }
        if (skipBlock) continue;
        if (/^WEBVTT/.test(trimmed)) continue;
        if (/^(NOTE|STYLE|REGION)\b/.test(trimmed)) {
            skipBlock = true;
            continue;
        }
        if (/^\d+$/.test(trimmed)) continue;
        if (trimmed.includes('-->')) continue;
        const text = trimmed.replace(/<[^>]+>/g, '').trim();
        // consecutive cues often repeat the previous line
        if (text && out[out.length - 1] !== text) out.push(text);
    }

    return out
        .join('\n')
        .split(/\n{2,}/)
        .map((p) => p.split('\n').filter(Boolean).join(' '))
        .filter(Boolean)
        .join('\n\n');
}

/**
 * Pulls the Markdown out of a Docling response. Handles the docling-serve shape
 * ({ document: { md_content } }) as well as a few flatter variants.
 */
export function extractMarkdown(body: unknown): string {
    if (typeof body === 'string') return body;
    if (!body || typeof body !== 'object') return '';

    const obj = body as Record<string, any>;
    const candidates = [
        obj.document?.md_content,
        obj.document?.markdown,
        obj.document?.text_content,
        obj.md_content,
        obj.markdown,
        obj.content,
        obj.text,
        Array.isArray(obj.documents) ? obj.documents.map((d: any) => d?.md_content ?? '').join('\n\n') : undefined
    ];
    for (const c of candidates) {
        if (typeof c === 'string' && c.trim()) return c;
    }
    return '';
}

export async function convertWithDocling(file: File, apiKey: string, fetchFn: typeof fetch = fetch): Promise<string> {
    const form = new FormData();
    form.append('file', file, file.name);

    const res = await fetchFn(DOCLING_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}` },
        body: form,
        signal: AbortSignal.timeout(DOCLING_TIMEOUT_MS)
    });

    if (!res.ok) {
        const detail = (await res.text()).slice(0, 300);
        throw new Error(`Docling conversion failed (${res.status}): ${detail}`);
    }

    const contentType = res.headers.get('content-type') ?? '';
    const body = contentType.includes('application/json') ? await res.json() : await res.text();
    const markdown = extractMarkdown(body).trim();

    if (!markdown) {
        throw new Error('Docling returned no text content');
    }
    return markdown;
}

export async function convertToMarkdown(file: File, doclingKey: string | null, fetchFn: typeof fetch = fetch): Promise<string> {
    if (PLAIN_TEXT.test(file.name)) {
        return (await file.text()).trim();
    }
    if (SUBTITLES.test(file.name)) {
        return subtitlesToText(await file.text());
    }
    if (!doclingKey) {
        throw new Error('No Docling API key configured (add a key with endpoint "docling" in the studio)');
    }
    return convertWithDocling(file, doclingKey, fetchFn);
}
