import type { PageServerLoad } from './$types';
import { error } from '@sveltejs/kit';
import { prisma } from '#lib/server/db.ts';
import { requireLogin } from '#lib/server/jwt.ts';

export const load: PageServerLoad = async ({ params, cookies }) => {
    const user = requireLogin(cookies);

    const imp = await prisma.oerImport.findFirst({
        where: { id: params.importId, userId: user.id },
        select: {
            id: true, status: true, fileName: true, analysis: true, questions: true,
            teacherAnswers: true, agentLog: true, error: true, trackId: true, createdAt: true
        }
    });
    if (!imp) error(404, 'Import not found');

    return { user, imp };
};
