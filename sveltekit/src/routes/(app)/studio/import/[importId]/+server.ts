import { json } from '@sveltejs/kit';
import type { Prisma } from '@prisma/client';
import { prisma } from '#lib/server/db.ts';
import { requireLogin } from '#lib/server/jwt.ts';
import { isRunning, retry, startBuild } from '#lib/server/oer/pipeline.ts';

export async function POST({ request, params, cookies }) {
    const user = requireLogin(cookies);

    try {
        const { action, answers } = await request.json();

        const imp = await prisma.oerImport.findFirst({ where: { id: params.importId, userId: user.id } });
        if (!imp) {
            return json({ success: false, error: 'Import not found' }, { status: 404 });
        }

        if (action === 'status') {
            return json({
                success: true,
                imp: {
                    id: imp.id, status: imp.status, fileName: imp.fileName, analysis: imp.analysis,
                    questions: imp.questions, teacherAnswers: imp.teacherAnswers, agentLog: imp.agentLog,
                    error: imp.error, trackId: imp.trackId, running: isRunning(imp.id)
                }
            });
        } else if (action === 'answer') {
            if (imp.status !== 'awaiting_answers') {
                return json({ success: false, error: 'Import is not waiting for answers' }, { status: 409 });
            }
            const cleaned: Record<string, string> = {};
            for (const [id, value] of Object.entries(answers ?? {})) {
                cleaned[id] = String(value).slice(0, 2000);
            }
            await prisma.oerImport.update({
                where: { id: imp.id },
                data: { teacherAnswers: cleaned as Prisma.InputJsonValue }
            });
            startBuild(imp.id);
            return json({ success: true });
        } else if (action === 'retry') {
            if (isRunning(imp.id)) {
                return json({ success: false, error: 'Import is still running' }, { status: 409 });
            }
            await retry(imp.id);
            return json({ success: true });
        } else if (action === 'delete') {
            if (isRunning(imp.id)) {
                return json({ success: false, error: 'Import is still running' }, { status: 409 });
            }
            await prisma.oerImport.delete({ where: { id: imp.id } });
            return json({ success: true });
        }

        return json({ success: false, error: 'Unknown action' }, { status: 400 });
    } catch (error) {
        return json({ success: false, error: error instanceof Error ? error.message : String(error) }, { status: 500 });
    }
}
