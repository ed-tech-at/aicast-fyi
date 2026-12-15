// import { PrismaClient } from '@prisma/client';
import type { PageServerLoad } from './$types';
// const prisma = new PrismaClient();
import { prisma } from '$lib/server/db'


import { error } from '@sveltejs/kit';
import { choosePedagogicalVoices, getPreferredVoiceId, listElevenLabsVoices, type ElevenLabsVoiceOption } from '$lib/server/elevenlabs';


export const load: PageServerLoad = async ({ params }) => {
  const trackUrl = params.trackUrl as string;
  const email = params.email as string;

  const user = await prisma.user.findFirst({
    where: { email },
  });

  if (!user) {
    throw error(404, 'Track not found');
  }

  const track = await prisma.track.findFirst({
    where: { userId: user.id, URL: trackUrl },
    include: {
      apiKeyAudio: {
        include: {
          voices: true,
        },
      },
    }
  });

  if (!track) {
    throw error(404, 'Track not found');
  }

  // Safely check if accessCode exists and has a length
  const accessCodeRequired = Boolean(track.accessCode && track.accessCode.length > 0);

  // Mask the access code for security
  
  const configuredVoices: ElevenLabsVoiceOption[] = (track.apiKeyAudio?.voices || [])
    .filter((voice) => Boolean(voice.voice_id))
    .map((voice) => ({
      voiceInt: voice.voiceInt,
      voice_id: voice.voice_id as string,
      displayName: voice.displayName || voice.voice_id as string,
      language_code: voice.language_code,
    }));
  let accountVoices: ElevenLabsVoiceOption[] = [];
  if (track.apiKeyAudio?.key) {
    try {
      accountVoices = await listElevenLabsVoices(track.apiKeyAudio.key);
    } catch (voiceError) {
      console.error('Could not load ElevenLabs voice options:', voiceError);
    }
  }
  const preferredVoiceId = getPreferredVoiceId(configuredVoices, accountVoices);
  const voices = choosePedagogicalVoices(configuredVoices, accountVoices, preferredVoiceId);

  // keep from track only title, desc and id
  return {
    email,
    trackUrl,
    track: {
      id: track.id,
      title: track.title,
      desc: track.desc,
    },
    voices,
    accessCodeRequired,
  };
};
