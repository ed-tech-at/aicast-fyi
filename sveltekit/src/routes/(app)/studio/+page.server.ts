import type { PageServerLoad } from './$types';
// import { PrismaClient } from '@prisma/client';
// const prisma = new PrismaClient();
import { prisma } from '$lib/server/db'

import { requireLogin } from '$lib/server/jwt';


export const load: PageServerLoad = async ({ cookies }) => {
    const user = requireLogin(cookies);
    
    const apiKeys = (await prisma.apiKey.findMany({
        where: {
            userId: user.id
        },
        include: {
            voices: true
        }
    })).map((key) => ({
        ...key,
        key: key.key ? `${key.key.substring(0, 15)}***` : null
    }));

    const tracks = await prisma.track.findMany({
        where: {
            userId: user.id
        },
        orderBy: {
            URL: 'asc'
        },
       
    });

    return {
      user,
      tracks,
      apiKeys
    };
    
}
