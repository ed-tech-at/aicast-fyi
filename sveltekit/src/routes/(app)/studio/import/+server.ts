import { json } from '@sveltejs/kit';
import { prisma } from '#lib/server/db.ts';
import { requireLogin } from '#lib/server/jwt.ts';
import { startConversion } from '#lib/server/oer/pipeline.ts';

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

// multipart upload: file or text, apiKeyLLMId, apiKeyAudioId
export async function POST({ request, cookies }) {
    const user = requireLogin(cookies);

    try {
        const form = await request.formData();
        const file = form.get('file');
        const text = String(form.get('text') ?? '').trim();
        const apiKeyLLMId = Number(form.get('apiKeyLLMId')) || null;
        const apiKeyAudioId = Number(form.get('apiKeyAudioId')) || null;

        const hasFile = file instanceof File && file.size > 0;
        if (!hasFile && !text) {
            return json({ success: false, error: 'Please upload a file or paste text' }, { status: 400 });
        }
        if (hasFile && file.size > MAX_UPLOAD_BYTES) {
            return json({ success: false, error: 'File is larger than 50 MB' }, { status: 400 });
        }

        // only the user's own keys may be attached
        const ownKeys = await prisma.apiKey.findMany({
            where: { userId: user.id, id: { in: [apiKeyLLMId, apiKeyAudioId].filter((id): id is number => id !== null) } },
            select: { id: true }
        });
        const own = new Set(ownKeys.map((k) => k.id));
        if (!apiKeyLLMId || !own.has(apiKeyLLMId)) {
            return json({ success: false, error: 'Please select an OpenAI key' }, { status: 400 });
        }

        const imp = await prisma.oerImport.create({
            data: {
                userId: user.id,
                apiKeyLLMId,
                apiKeyAudioId: apiKeyAudioId && own.has(apiKeyAudioId) ? apiKeyAudioId : null,
                status: hasFile ? 'converting' : 'analysing',
                fileName: hasFile ? file.name : 'Text',
                mimeType: hasFile ? file.type : 'text/markdown',
                markdown: hasFile ? null : text
            }
        });

        startConversion(imp.id, hasFile ? file : null);

        return json({ success: true, importId: imp.id });
    } catch (error) {
        return json({ success: false, error: error instanceof Error ? error.message : String(error) }, { status: 500 });
    }
}
