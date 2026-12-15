// src/routes/track/[trackUrl]/+page.server.ts
import { checkAudioForTextAndVoice } from "$lib/server/audio";
import { verifyParticipantJWT } from '$lib/server/jwt';
import type { PageServerLoad } from "./$types";
import { error } from '@sveltejs/kit';

import type { Voice } from '@prisma/client';
// import { PrismaClient } from '@prisma/client';
// const prisma = new PrismaClient();
import { prisma } from '$lib/server/db'



export const load: PageServerLoad = async ({ params, cookies }) => {

    const episodeUrl = params.episodeUrl as string;
    const episode = await prisma.episode.findFirst({
        where: { id: episodeUrl },
        include: {
            audioItems: {
                include: { audio: true },
                orderBy: { position: 'asc' },
            },
            track: {
                include: {
                    segments: {
                        include: { audio: true },
                        orderBy: {
                            position: 'asc',
                        },
                    },
                    user: true,
                },
            },
        },
    });


    let episodeData: { fileName: string; text: string; type: string; itemId?: string }[] = [];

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
        if (segment.type === 'audio') {
            if (!segment.audio?.folder) continue;
            episodeData.push({
                fileName: `${segment.audio.folder}/${segment.audio.fileName || `${segment.audio.id}.mp3`}`,
                text: segment.audio.text || 'Audio segment',
                type: segment.type
            });
        } else if (segment.type === 'text') {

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

    for (const item of episode.audioItems) {
        if (!item.audio.folder) continue;
        episodeData.push({
            fileName: `${item.audio.folder}/${item.audio.fileName || `${item.audio.id}.mp3`}`,
            text: item.title,
            type: 'personal-audio',
            itemId: item.id,
        });
    }

    const participantToken = cookies.get('aicast_participant_session');
    const participantPayload = participantToken ? verifyParticipantJWT(participantToken) : null;
    const canAddPersonalAudio = Boolean(
        participantPayload &&
        participantPayload.trackId === episode.trackId &&
        participantPayload.participantId === episode.participantId
    );
    const availableEpisodes = canAddPersonalAudio
        ? await prisma.episode.findMany({
            where: {
                trackId: episode.trackId,
                participantId: episode.participantId,
                id: { not: episode.id },
            },
            orderBy: { createdDate: 'desc' },
            select: { id: true, title: true, createdDate: true },
        })
        : [];


    return {
        episodeData,
        canAddPersonalAudio,
        availableEpisodes,
        episodeUrl,
        episodeTitle: episode.title,
        abuseMail,
        track,
        oerSources,
    };
};
