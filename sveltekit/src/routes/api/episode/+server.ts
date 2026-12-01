import { requireLogin } from '$lib/server/jwt.js';
// import { PrismaClient } from '@prisma/client';
// const prisma = new PrismaClient();
import { prisma } from '$lib/server/db'


import { json } from '@sveltejs/kit';

import { checkOrGenerateLLMResponse } from '$lib/server/llm.js';
import { generateAudio } from '$lib/server/audio';


export async function POST({ request, cookies }) {
  try {
    const { formData, action } = await request.json();

    // requireLogin(cookies);
    if (action == 'createEpisode') {
      const { fragen, trackId, accessCode, voiceId, voiceInt } = formData;


      const track = await prisma.track.findFirst({
        where: { id: trackId },
        include: {
          segments: {
            include: {
              oerPassages: {
                include: { source: true },
                orderBy: { position: 'asc' },
              },
            },
            orderBy: {
              position: 'asc',
            },
          },
        },
      });

      if (!track) {
        return json({
          status: 404,
          error: 'Track not found',
        });
      }
      let accessCodes: string[] = [];
      if (track?.accessCode) {
        accessCodes = track.accessCode.split('\n');
      }
      if (accessCodes.length > 0 && !accessCodes.includes(accessCode)) {
        return json({
          status: 403,
          error: 'Access code is incorrect, retry.',
        });
      }


      const sourceSnapshots = new Map<string, {
        id: string;
        title: string;
        creators: string;
        sourceUrl: string;
        doi: string | null;
        licenceId: string;
        licenceUrl: string;
        language: string;
        publicationYear: number | null;
        retrievedDate: string | null;
        adaptationNote: string | null;
        passages: { id: string; label: string; pageNumber: number | null; text: string }[];
      }>();

      for (const segment of track.segments) {
        for (const passage of segment.oerPassages) {
          const source = passage.source;
          const snapshot = sourceSnapshots.get(source.id) ?? {
            id: source.id,
            title: source.title,
            creators: source.creators,
            sourceUrl: source.sourceUrl,
            doi: source.doi,
            licenceId: source.licenceId,
            licenceUrl: source.licenceUrl,
            language: source.language,
            publicationYear: source.publicationYear,
            retrievedDate: source.retrievedDate?.toISOString() ?? null,
            adaptationNote: source.adaptationNote,
            passages: []
          };

          if (!snapshot.passages.some((item) => item.id === passage.id)) {
            snapshot.passages.push({
              id: passage.id,
              label: passage.label,
              pageNumber: passage.pageNumber,
              text: passage.text
            });
          }
          sourceSnapshots.set(source.id, snapshot);
        }
      }

      const episode = await prisma.episode.create({
        data: {
          answers: JSON.stringify(fragen),
          trackId,
          studentName: accessCode,
          voice_id: voiceId,
          oerSourceSnapshot: JSON.stringify({
            version: 1,
            capturedAt: new Date().toISOString(),
            sources: [...sourceSnapshots.values()]
          }),
        },
      });

      const segments = track.segments;
      for (let i = 0; i < segments.length; i++) {
        const segment = segments[i];

        if (segment.type == 'ai') {
          const studentAnswer = segment.studentQuestion ? fragen[segment.studentQuestion] : null;
          const systemPrompt = segment.systemPrompt;
          const segmentId = segment.id;

          if (!studentAnswer || !systemPrompt) {
            throw new Error('AI segments require a student question, answer, and system prompt');
          }

          const { response } = await checkOrGenerateLLMResponse(systemPrompt, studentAnswer, segmentId);
          await generateAudio(response, voiceId, voiceInt, segmentId);

        } else if (segment.type == 'text') {
          if (segment.text) {
            await generateAudio(segment.text, voiceId, voiceInt, segment.id);
          }

        }

      }
      
      return json({ success: true, episode });
      
    } else if (action == 'getEpisodeVoiceDemo') {
      const { trackId, voiceId, voiceInt } = formData;

      

      const segment = await prisma.segment.findFirst({
        where: { trackId: trackId },
        orderBy: {
          position: 'asc',
        },
        include: {
          track: true,
        },
      });

      // const text = "Willkommen bei: " + segment?.track.title;
      const text = "a-i-cast track: " + segment?.track.title;

      if (!segment?.id || !voiceId || typeof voiceInt !== 'number') {
        return json({ success: false, error: 'Track segment and voice are required' }, { status: 400 });
      }

      const { filename } = await generateAudio(text, voiceId, voiceInt, segment.id);
      return json({ success: true, filename });
    }


  } catch (error) {
      console.error('Error creating episode:', error);
      return json({ success: false, error: 'Ein Fehler ist aufgetreten.' }, { status: 500 });
  }

}
