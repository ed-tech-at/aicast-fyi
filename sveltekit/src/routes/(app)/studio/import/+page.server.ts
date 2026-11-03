import type { PageServerLoad } from './$types';
import { prisma } from '#lib/server/db.ts';
import { requireLogin } from '#lib/server/jwt.ts';
import { doclingKeyFor } from '#lib/server/oer/pipeline.ts';

export const load: PageServerLoad = async ({ cookies }) => {
    const user = requireLogin(cookies);

    const apiKeys = await prisma.apiKey.findMany({
        where: { userId: user.id, endpoint: { in: ['openai', 'elevenlabs'] } },
        select: { id: true, endpoint: true, key: true },
        orderBy: { createdDate: 'desc' }
    });

    const imports = await prisma.oerImport.findMany({
        where: { userId: user.id },
        select: { id: true, fileName: true, status: true, createdAt: true, trackId: true },
        orderBy: { createdAt: 'desc' }
    });

    return {
        user,
        imports,
        hasDocling: !!(await doclingKeyFor(user.id)),
        apiKeys: apiKeys.map((k) => ({ ...k, key: (k.key ?? '').substring(0, 10) + '***' }))
    };
};
