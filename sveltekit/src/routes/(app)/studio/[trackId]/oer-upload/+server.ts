import { json, type RequestHandler } from '@sveltejs/kit';
import { prisma } from '$lib/server/db';
import { requireLogin } from '$lib/server/jwt.js';

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
const DOCLING_URL = 'https://llm.tugraz.at/llmapi/proxy/docling/convert';
const ALLOWED_EXTENSIONS = new Set([
  'pdf', 'docx', 'pptx', 'xlsx', 'html', 'htm', 'md', 'markdown', 'txt', 'vtt', 'srt', 'png', 'jpg', 'jpeg'
]);
const LOCAL_TEXT_EXTENSIONS = new Set(['md', 'markdown', 'txt', 'vtt', 'srt']);
const MAX_PASSAGE_LENGTH = 1800;

function safeExtension(fileName: string): string {
  return fileName.split('.').pop()?.toLowerCase() ?? '';
}

function hasExpectedSignature(extension: string, bytes: Uint8Array): boolean {
  if (extension === 'pdf') {
    return new TextDecoder().decode(bytes.slice(0, 5)) === '%PDF-';
  }
  if (['docx', 'pptx', 'xlsx'].includes(extension)) {
    return bytes[0] === 0x50 && bytes[1] === 0x4b;
  }
  if (extension === 'png') {
    return bytes.slice(0, 8).join(',') === '137,80,78,71,13,10,26,10';
  }
  if (extension === 'jpg' || extension === 'jpeg') {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  return true;
}

function cleanSubtitleText(text: string): string {
  return text
    .replace(/^\uFEFF?WEBVTT[^\n]*\n?/i, '')
    .replace(/^\s*\d+\s*$/gm, '')
    .replace(/^\s*\d{2}:\d{2}:\d{2}[,.]\d{3}\s+-->.*$/gm, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function extractMarkdown(responseText: string): string {
  let payload: unknown;
  try {
    payload = JSON.parse(responseText);
  } catch {
    return responseText.trim();
  }

  if (typeof payload === 'string') return payload.trim();
  if (!payload || typeof payload !== 'object') return '';

  const record = payload as Record<string, unknown>;
  const document = record.document && typeof record.document === 'object'
    ? record.document as Record<string, unknown>
    : undefined;
  const candidates = [
    document?.md_content,
    document?.markdown,
    document?.text_content,
    record.md_content,
    record.markdown,
    record.content,
    record.text
  ];

  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
  }
  return '';
}

function splitIntoPassages(markdown: string, sourceTitle: string): Array<{ label: string; text: string; position: number }> {
  const blocks = markdown.split(/\n\s*\n/).map((block) => block.trim()).filter(Boolean);
  const passages: Array<{ label: string; text: string; position: number }> = [];
  let currentLabel = sourceTitle;
  let currentText = '';

  const flush = () => {
    const text = currentText.trim();
    if (text) {
      passages.push({ label: currentLabel.slice(0, 180), text, position: passages.length * 10 + 10 });
    }
    currentText = '';
  };

  for (const originalBlock of blocks) {
    const heading = originalBlock.match(/^#{1,6}\s+(.+)$/m);
    let block = originalBlock;
    if (heading) {
      flush();
      currentLabel = heading[1].trim() || sourceTitle;
      block = originalBlock.replace(/^#{1,6}\s+.+\n?/, '').trim();
      if (!block) continue;
    }

    while (block.length > MAX_PASSAGE_LENGTH) {
      const splitAt = block.lastIndexOf(' ', MAX_PASSAGE_LENGTH);
      const boundary = splitAt > MAX_PASSAGE_LENGTH / 2 ? splitAt : MAX_PASSAGE_LENGTH;
      const part = block.slice(0, boundary).trim();
      if (currentText && `${currentText}\n\n${part}`.length > MAX_PASSAGE_LENGTH) flush();
      currentText = currentText ? `${currentText}\n\n${part}` : part;
      flush();
      block = block.slice(boundary).trim();
    }

    if (currentText && `${currentText}\n\n${block}`.length > MAX_PASSAGE_LENGTH) flush();
    currentText = currentText ? `${currentText}\n\n${block}` : block;
  }
  flush();

  return passages;
}

export const POST: RequestHandler = async ({ request, params, cookies }) => {
  const user = requireLogin(cookies);
  const trackId = params.trackId;

  try {
    const track = await prisma.track.findFirst({
      where: { id: trackId, userId: user.id },
      select: { id: true }
    });
    if (!track) {
      return json({ success: false, error: 'Track not found' }, { status: 404 });
    }

    const form = await request.formData();
    const file = form.get('file');
    if (!(file instanceof File) || file.size === 0) {
      return json({ success: false, error: 'Choose a source file to upload.' }, { status: 400 });
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      return json({ success: false, error: 'The file must be 50 MB or smaller.' }, { status: 413 });
    }

    const extension = safeExtension(file.name);
    if (!ALLOWED_EXTENSIONS.has(extension)) {
      return json({ success: false, error: 'This file format is not supported.' }, { status: 415 });
    }

    const title = String(form.get('title') ?? '').trim();
    const creators = String(form.get('creators') ?? '').trim();
    const sourceUrl = String(form.get('sourceUrl') ?? '').trim();
    const licenceId = String(form.get('licenceId') ?? '').trim();
    const licenceUrl = String(form.get('licenceUrl') ?? '').trim();
    const language = String(form.get('language') ?? 'de').trim() || 'de';
    const doi = String(form.get('doi') ?? '').trim() || null;
    const adaptationNote = String(form.get('adaptationNote') ?? '').trim() || `Imported from ${file.name}`;

    if (!title || !creators || !sourceUrl || !licenceId || !licenceUrl) {
      return json({ success: false, error: 'Title, creator, source URL, licence, and licence URL are required.' }, { status: 400 });
    }
    try {
      const parsedSourceUrl = new URL(sourceUrl);
      const parsedLicenceUrl = new URL(licenceUrl);
      if (!['http:', 'https:'].includes(parsedSourceUrl.protocol) || !['http:', 'https:'].includes(parsedLicenceUrl.protocol)) {
        return json({ success: false, error: 'Source and licence URLs must use HTTP or HTTPS.' }, { status: 400 });
      }
    } catch {
      return json({ success: false, error: 'Enter valid source and licence URLs.' }, { status: 400 });
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!hasExpectedSignature(extension, bytes)) {
      return json({ success: false, error: 'The file content does not match its filename.' }, { status: 415 });
    }

    let markdown: string;
    if (LOCAL_TEXT_EXTENSIONS.has(extension)) {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      markdown = extension === 'vtt' || extension === 'srt' ? cleanSubtitleText(text) : text.trim();
    } else {
      const doclingKey = await prisma.apiKey.findFirst({
        where: { userId: user.id, endpoint: 'docling' },
        orderBy: { createdDate: 'desc' },
        select: { key: true }
      });
      if (!doclingKey?.key) {
        return json({ success: false, error: 'Add your TU Graz Docling key in Studio before uploading this format.' }, { status: 400 });
      }

      const upload = new FormData();
      upload.append('file', file, file.name);
      const response = await fetch(DOCLING_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${doclingKey.key}` },
        body: upload,
        signal: AbortSignal.timeout(5 * 60 * 1000)
      });
      const responseText = await response.text();
      if (!response.ok) {
        return json({ success: false, error: `Docling conversion failed (${response.status}).` }, { status: 502 });
      }
      markdown = extractMarkdown(responseText);
    }

    if (!markdown.trim()) {
      return json({ success: false, error: 'No readable text was extracted from this file.' }, { status: 422 });
    }

    const passages = splitIntoPassages(markdown, title);
    if (passages.length === 0) {
      return json({ success: false, error: 'No source passages could be created from this file.' }, { status: 422 });
    }

    await prisma.oerSource.create({
      data: {
        trackId: track.id,
        title,
        creators,
        sourceUrl,
        doi,
        licenceId,
        licenceUrl,
        language,
        retrievedDate: new Date(),
        adaptationNote,
        passages: { create: passages }
      }
    });

    const oerSources = await prisma.oerSource.findMany({
      where: { trackId },
      include: { passages: { orderBy: { position: 'asc' } } },
      orderBy: { createdDate: 'asc' }
    });

    return json({ success: true, oerSources, passageCount: passages.length });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'The source could not be uploaded.';
    if (message.toLowerCase().includes('timeout') || message.toLowerCase().includes('timed out')) {
      return json({ success: false, error: 'Docling took too long to process the file. Try a smaller file.' }, { status: 504 });
    }
    if (message.includes('decoder')) {
      return json({ success: false, error: 'This text file is not valid UTF-8.' }, { status: 400 });
    }
    console.error('OER source upload failed:', message);
    return json({ success: false, error: 'The source could not be uploaded or converted.' }, { status: 500 });
  }
};
