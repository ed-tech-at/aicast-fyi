// src/routes/track/[trackUrl]/+page.server.ts
import { checkAudioForTextAndVoice } from "$lib/server/audio";
import type { PageServerLoad } from "./$types";
import { error } from '@sveltejs/kit';

import type { Voice } from '@prisma/client';
// import { PrismaClient } from '@prisma/client';
// const prisma = new PrismaClient();
import { prisma } from '$lib/server/db'



export const load: PageServerLoad = async ({ params }) => {

    const episodeUrl = params.episodeUrl as string;
    const episode = await prisma.episode.findFirst({
        where: { id: episodeUrl },
        include: {
            track: {
                include: {
                    segments: {
                        
                        orderBy: {
                            position: 'asc',
                        },
                    },
                    user: true,
                },
            },
        },
    });


    let episodeData: { fileName: string; text: string, type: string }[] = [];

    if (!episode) {
        throw error(404, 'Episode not found');
    }
    if (!episode.track.user) {
        throw error(404, 'Track owner not found');
    }
    if (!episode.voice_id) {
        throw error(422, 'Episode voice is missing');
    }

    let oerSources: unknown[] = [];
    if (episode.oerSourceSnapshot) {
        try {
            const snapshot = JSON.parse(episode.oerSourceSnapshot) as { sources?: unknown[] };
            oerSources = Array.isArray(snapshot.sources) ? snapshot.sources : [];
        } catch {
            oerSources = [];
        }
    }
    const track = {
        id: episode.track.id,
        URL: episode.track.URL,
        email: episode.track.user.email,
        title: episode.track.title,
        desc: episode.track.desc
    }

    const abuseMail = episode.track.user.email;
    
    const episodeAnswers = JSON.parse(episode?.answers || '{}');

    // console.log('episodeAnswers', episodeAnswers);
    // console.log('episode', episode);

    for (const segment of episode.track.segments) {
        if (segment.type === 'text') {

            if (!segment.text) continue;

            const existingAudio = await checkAudioForTextAndVoice(segment.text, episode.voice_id);

            if (existingAudio) {
                episodeData.push({
                    fileName: existingAudio,
                    text: segment.text,
                    type: segment.type
                });
            }
        } else if (segment.type === 'ai') {

            if (!segment.studentQuestion || !segment.systemPrompt) continue;
            const studentAnswer = episodeAnswers[segment.studentQuestion];

            

            const llmText = await prisma.lLMGeneratedText.findFirst({
                where: { segmentId: segment.id, studentAnswer: studentAnswer, systemPrompt: segment.systemPrompt
                    
                 },
                  orderBy: { createdDate: 'desc' },
            });

            if (!llmText?.result) continue;
            const existingAudio = await checkAudioForTextAndVoice(llmText.result, episode.voice_id);
            if (existingAudio) {
                episodeData.push({
                    fileName: existingAudio,
                    text: llmText.result,
                    type: segment.type
                });
            } else {
                console.log('warning: No audio found for this segment');
            }
        }

    }


    return {
        episodeData,
        episodeUrl,
        abuseMail,
        track,
        oerSources,
    };
};
