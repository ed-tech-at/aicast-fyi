// import { PrismaClient } from '@prisma/client';
import type { PageServerLoad } from './$types';
// const prisma = new PrismaClient();
import { prisma } from '#lib/server/db.ts'


import { error } from '@sveltejs/kit';


export const load: PageServerLoad = async ({ params }) => {
  const trackUrl = params.trackUrl as string;
  const email = params.email as string;

  const user = await prisma.user.findFirst({
    where: { email },
  });

  const fullTrack = await prisma.track.findFirst({
    where: { userId: user?.id, URL: trackUrl },
    include: {
      apiKeyAudio: {
        include: {
          voices: true,
        },
      },
    }
  });

  if (!fullTrack) {
    throw error(404, 'Track not found');
  }

  // Safely check if accessCode exists and has a length
  const accessCodeRequired = fullTrack.accessCode && fullTrack.accessCode.length > 0;

  // Mask the access code for security
  
  const voices = fullTrack.apiKeyAudio?.voices || [];

  // keep from track only title, desc and id
  const track = {
    id: fullTrack.id,
    title: fullTrack.title,
    desc: fullTrack.desc,
  };


  return {
    email,
    trackUrl,
    track,
    voices,
    accessCodeRequired,
  };
};