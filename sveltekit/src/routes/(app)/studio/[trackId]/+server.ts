import { json, type RequestHandler } from '@sveltejs/kit';
// import { PrismaClient } from '@prisma/client';

import { newSegmentUUID, getMaxPosition, spaceSegmentPositionForTrack } from '$lib/server/utils';
import { checkAudioForTextAndVoice, findAudioForTextAndVoice, generateAudio } from '$lib/server/audio';
import { generateLLMResponse } from '$lib/server/llm.js';
import { requireLogin } from '$lib/server/jwt.js';

// const prisma = new PrismaClient();
import { prisma } from '$lib/server/db'

async function loadOerSources(trackId: string) {
    return prisma.oerSource.findMany({
        where: { trackId },
        include: {
            passages: {
                orderBy: { position: 'asc' }
            }
        },
        orderBy: { createdDate: 'asc' }
    });
}


export const POST: RequestHandler = async ({ request, params, cookies }) => {
    const user = requireLogin(cookies);

    try {
        // console.log('params', params);
        let { form, action, segmentId, episodeId: requestedEpisodeId } = await request.json();
        // console.log('action', action);
        
        if (typeof form === 'string') {
            form = JSON.parse(form);
        }

        const trackId = params.trackId;

        if (!trackId) {
            return json({ success: false, error: 'Track not found' }, { status: 404 });
        }

        const ownedTrack = await prisma.track.findFirst({
            where: {
                id: trackId,
                userId: user.id
            },
            select: { id: true }
        });

        if (!ownedTrack) {
            return json({ success: false, error: 'Track not found' }, { status: 404 });
        }

        if (action === 'getEpisodeAudioFiles') {
            const episodeId = String(requestedEpisodeId ?? '');
            const episode = await prisma.episode.findFirst({
                where: { id: episodeId, trackId },
                include: {
                    track: { include: { segments: { include: { audio: true }, orderBy: { position: 'asc' } } } }
                }
            });
            if (!episode) return json({ success: false, error: 'Episode not found for this Track.' }, { status: 404 });
            if (!episode.voice_id) return json({ success: false, error: 'The Episode has no selected voice.' }, { status: 400 });

            let answers: Record<string, string> = {};
            try {
                const parsed: unknown = JSON.parse(episode.answers ?? '{}');
                if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                    answers = Object.fromEntries(Object.entries(parsed).map(([question, answer]) => [question, String(answer)]));
                }
            } catch {
                return json({ success: false, error: 'The Episode answers could not be read.' }, { status: 400 });
            }

            const files: Array<{ filename: string; title: string }> = [];
            for (const segment of episode.track.segments) {
                let sourceAudio = segment.type === 'audio' && segment.audio?.sourceAudioId === null ? segment.audio : null;
                let spokenText = segment.text;
                if (segment.type === 'ai') {
                    const answer = segment.studentQuestion ? answers[segment.studentQuestion] : undefined;
                    if (!answer || !segment.systemPrompt) continue;
                    const generated = await prisma.lLMGeneratedText.findFirst({
                        where: { segmentId: segment.id, studentAnswer: answer, systemPrompt: segment.systemPrompt },
                        orderBy: { createdDate: 'desc' }
                    });
                    spokenText = generated?.result ?? null;
                    sourceAudio = spokenText ? await findAudioForTextAndVoice(spokenText, episode.voice_id) : null;
                } else if (segment.type === 'text' && spokenText) {
                    sourceAudio = await findAudioForTextAndVoice(spokenText, episode.voice_id);
                }

                if (!sourceAudio?.folder) continue;
                files.push({
                    filename: `${sourceAudio.folder}/${sourceAudio.fileName || `${sourceAudio.id}.mp3`}`,
                    title: sourceAudio.text?.trim() || spokenText?.trim() || 'Episode audio'
                });
            }

            return json({ success: true, files });
        }

        if (action === 'addEpisodeAudio') {
            const episodeId = String(requestedEpisodeId ?? '');
            const episode = await prisma.episode.findFirst({
                where: { id: episodeId, trackId },
                include: {
                    track: { include: { segments: { include: { audio: true }, orderBy: { position: 'asc' } } } }
                }
            });
            if (!episode) return json({ success: false, error: 'Episode not found for this Track.' }, { status: 404 });
            if (!episode.voice_id) return json({ success: false, error: 'The episode has no selected voice.' }, { status: 400 });

            const existingImport = await prisma.segment.findFirst({
                where: {
                    trackId,
                    type: 'audio',
                    audio: { is: { sourceEpisodeId: episode.id } },
                },
                select: { id: true },
            });
            if (existingImport) {
                return json({ success: false, error: 'This Episode has already been added to the Track.' }, { status: 409 });
            }

            let answers: Record<string, string> = {};
            try {
                const parsed: unknown = JSON.parse(episode.answers ?? '{}');
                if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                    answers = Object.fromEntries(Object.entries(parsed).map(([question, answer]) => [question, String(answer)]));
                }
            } catch {
                answers = {};
            }

            const clips: Array<{ audioId: string; folder: string; fileName: string; sourceName: string }> = [];
            for (const segment of episode.track.segments) {
                let sourceAudio = segment.type === 'audio' && segment.audio?.sourceAudioId === null
                    ? segment.audio
                    : null;
                let spokenText = segment.text;

                if (segment.type === 'ai') {
                    const studentAnswer = segment.studentQuestion ? answers[segment.studentQuestion] : undefined;
                    if (!studentAnswer || !segment.systemPrompt) continue;
                    const generated = await prisma.lLMGeneratedText.findFirst({
                        where: { segmentId: segment.id, studentAnswer, systemPrompt: segment.systemPrompt },
                        orderBy: { createdDate: 'desc' }
                    });
                    spokenText = generated?.result ?? null;
                    sourceAudio = spokenText ? await findAudioForTextAndVoice(spokenText, episode.voice_id) : null;
                } else if (segment.type === 'text' && spokenText) {
                    sourceAudio = await findAudioForTextAndVoice(spokenText, episode.voice_id);
                }

                if (!sourceAudio?.folder) continue;
                const fileName = sourceAudio.fileName || `${sourceAudio.id}.mp3`;
                const rawSourceName = sourceAudio.text?.trim() || spokenText?.trim() || `Audio ${sourceAudio.id.slice(0, 8)}`;
                const sourceName = rawSourceName.length > 60 ? `${rawSourceName.slice(0, 57).trimEnd()}…` : rawSourceName;
                clips.push({ audioId: sourceAudio.id, folder: sourceAudio.folder, fileName, sourceName });
            }

            if (clips.length === 0) {
                return json({ success: false, error: 'No audio clips could be resolved for this episode.' }, { status: 400 });
            }

            const episodeName = episode.title?.trim() || `Episode ${episode.id.slice(0, 8)}`;
            const startPosition = await getMaxPosition(trackId);
            await prisma.$transaction(async (transaction) => {
                for (const [index, clip] of clips.entries()) {
                    const version = await transaction.audio.create({
                        data: {
                            folder: clip.folder,
                            fileName: clip.fileName,
                            sourceAudioId: clip.audioId,
                            sourceEpisodeId: episode.id,
                            text: `${clip.sourceName}_${episodeName}`
                        }
                    });
                    await transaction.segment.create({
                        data: {
                            trackId,
                            type: 'audio',
                            audioId: version.id,
                            position: startPosition + (index + 1) * 10
                        }
                    });
                }
            });

            const segments = await prisma.segment.findMany({
                where: { trackId },
                include: { audio: true, oerPassages: true },
                orderBy: { position: 'asc' }
            });
            return json({ success: true, addedCount: clips.length, segments });
        }

        if (action === 'createOerSource') {
            const title = String(form?.title ?? '').trim();
            const creators = String(form?.creators ?? '').trim();
            const sourceUrl = String(form?.sourceUrl ?? '').trim();
            const licenceId = String(form?.licenceId ?? '').trim();
            const licenceUrl = String(form?.licenceUrl ?? '').trim();

            if (!title || !creators || !sourceUrl || !licenceId || !licenceUrl) {
                return json({ success: false, error: 'Title, creators, source URL, licence, and licence URL are required' }, { status: 400 });
            }

            await prisma.oerSource.create({
                data: {
                    trackId,
                    title,
                    creators,
                    sourceUrl,
                    doi: String(form?.doi ?? '').trim() || null,
                    licenceId,
                    licenceUrl,
                    language: String(form?.language ?? 'de').trim() || 'de',
                    publicationYear: form?.publicationYear ? Number(form.publicationYear) : null,
                    retrievedDate: form?.retrievedDate ? new Date(form.retrievedDate) : null,
                    adaptationNote: String(form?.adaptationNote ?? '').trim() || null
                }
            });

            return json({ success: true, oerSources: await loadOerSources(trackId) });
        }

        if (action === 'updateOerSource' || action === 'deleteOerSource') {
            const sourceId = String(form?.sourceId ?? '');
            const source = await prisma.oerSource.findFirst({
                where: { id: sourceId, trackId },
                select: { id: true }
            });

            if (!source) {
                return json({ success: false, error: 'OER source not found' }, { status: 404 });
            }

            if (action === 'deleteOerSource') {
                await prisma.oerSource.delete({ where: { id: sourceId } });
            } else {
                const title = String(form?.title ?? '').trim();
                const creators = String(form?.creators ?? '').trim();
                const sourceUrl = String(form?.sourceUrl ?? '').trim();
                const licenceId = String(form?.licenceId ?? '').trim();
                const licenceUrl = String(form?.licenceUrl ?? '').trim();

                if (!title || !creators || !sourceUrl || !licenceId || !licenceUrl) {
                    return json({ success: false, error: 'Title, creators, source URL, licence, and licence URL are required' }, { status: 400 });
                }

                await prisma.oerSource.update({
                    where: { id: sourceId },
                    data: {
                        title,
                        creators,
                        sourceUrl,
                        doi: String(form?.doi ?? '').trim() || null,
                        licenceId,
                        licenceUrl,
                        language: String(form?.language ?? 'de').trim() || 'de',
                        publicationYear: form?.publicationYear ? Number(form.publicationYear) : null,
                        retrievedDate: form?.retrievedDate ? new Date(form.retrievedDate) : null,
                        adaptationNote: String(form?.adaptationNote ?? '').trim() || null
                    }
                });
            }

            return json({ success: true, oerSources: await loadOerSources(trackId) });
        }

        if (action === 'createOerPassage') {
            const sourceId = String(form?.sourceId ?? '');
            const source = await prisma.oerSource.findFirst({
                where: { id: sourceId, trackId },
                select: { id: true }
            });

            if (!source) {
                return json({ success: false, error: 'OER source not found' }, { status: 404 });
            }

            const position = (await prisma.oerPassage.aggregate({
                where: { sourceId },
                _max: { position: true }
            }))._max.position ?? 0;

            await prisma.oerPassage.create({
                data: {
                    sourceId,
                    label: String(form?.label ?? 'New passage').trim() || 'New passage',
                    text: String(form?.text ?? '').trim(),
                    pageNumber: form?.pageNumber ? Number(form.pageNumber) : null,
                    position: position + 10
                }
            });

            return json({ success: true, oerSources: await loadOerSources(trackId) });
        }

        if (action === 'updateOerPassage' || action === 'deleteOerPassage') {
            const passageId = String(form?.passageId ?? '');
            const passage = await prisma.oerPassage.findFirst({
                where: {
                    id: passageId,
                    source: { trackId }
                },
                select: { id: true }
            });

            if (!passage) {
                return json({ success: false, error: 'OER passage not found' }, { status: 404 });
            }

            if (action === 'deleteOerPassage') {
                await prisma.oerPassage.delete({ where: { id: passageId } });
            } else {
                const label = String(form?.label ?? '').trim();
                const text = String(form?.text ?? '').trim();

                if (!label || !text) {
                    return json({ success: false, error: 'Passage label and text are required' }, { status: 400 });
                }

                await prisma.oerPassage.update({
                    where: { id: passageId },
                    data: {
                        label,
                        text,
                        pageNumber: form?.pageNumber ? Number(form.pageNumber) : null
                    }
                });
            }

            return json({ success: true, oerSources: await loadOerSources(trackId) });
        }

        const actionsWithSegment = new Set([
            'updateSegment',
            'moveDown',
            'moveUp',
            'deleteSegment',
            'checkAudioGenerated',
            'checkAudioVersion',
            'generateAudio',
            'generateLLMResponse'
        ]);

        if (actionsWithSegment.has(action)) {
            const requestedSegmentId = action === 'updateSegment'
                ? form?.segmentId
                : segmentId ?? form?.segmentId;

            if (!requestedSegmentId) {
                return json({ success: false, error: 'Segment not found' }, { status: 404 });
            }

            const ownedSegment = await prisma.segment.findFirst({
                where: {
                    id: requestedSegmentId,
                    trackId
                },
                select: { id: true }
            });

            if (!ownedSegment) {
                return json({ success: false, error: 'Segment not found' }, { status: 404 });
            }
        }

        // console.log('form', form);

        if (action == "updateTrack") {
            // console.log('title', form);
            

            // if (!title || !desc) {
                // return json({ success: false, error: 'Title and Description are required' }, { status: 400 });
            // }

            const selectedApiKeyIds = [form.apiKeyLLMId, form.apiKeyAudioId]
                .filter((id): id is number => typeof id === 'number');

            if (selectedApiKeyIds.length > 0) {
                const ownedApiKeyCount = await prisma.apiKey.count({
                    where: {
                        id: { in: selectedApiKeyIds },
                        userId: user.id
                    }
                });

                if (ownedApiKeyCount !== new Set(selectedApiKeyIds).size) {
                    return json({ success: false, error: 'Invalid API key selection' }, { status: 400 });
                }
            }

            const updatedTrack = await prisma.track.update({
                where: { id: trackId },
                data: {
                    title: form.title,
                    desc: form.desc,
                    URL: form.URL,
                    accessCode: form.accessCode,
                    apiKeyLLMId: form.apiKeyLLMId,
                    apiKeyAudioId: form.apiKeyAudioId,
                    updatedDate: new Date(),
                },
            });

            return json({ success: true, track: updatedTrack });

        }
        if (action == "updateSegment") {
            // console.log('update segment', form.segmentId);
            const segmentId = form.segmentId;

            // if (!title || !desc) {
                // return json({ success: false, error: 'Title and Description are required' }, { status: 400 });
            // }

            const oldSegment = await prisma.segment.findUnique({
                where: { id: segmentId },
            });

            const oerPassageIds: string[] = Array.isArray(form.oerPassageIds)
                ? Array.from(new Set<string>(form.oerPassageIds.filter((id: unknown): id is string => typeof id === 'string')))
                : [];

            if (oerPassageIds.length > 0) {
                const ownedPassageCount = await prisma.oerPassage.count({
                    where: {
                        id: { in: oerPassageIds },
                        source: { trackId }
                    }
                });

                if (ownedPassageCount !== oerPassageIds.length) {
                    return json({ success: false, error: 'Invalid OER passage selection' }, { status: 400 });
                }
            }


            if (oldSegment?.text !== form.text) {
                await prisma.segment.update({
                    where: { id: segmentId },
                    data: {
                        audioId: null,
                    }
                });
            }
            
            const updatedSegment = await prisma.segment.update({
                where: { id: segmentId },
                data: {
                    text: form.text,
                    studentQuestion: form.studentQuestion,
                    systemPrompt: form.systemPrompt,
                    defaultAnswer: form.defaultAnswer,
                    type: form.type,
                    oerPassages: {
                        set: form.type === 'ai' ? oerPassageIds.map((id) => ({ id })) : []
                    }
                },
            });

            const updatedSegments = await prisma.segment.findMany({
                where: { trackId: trackId },
                include: { oerPassages: true },
                orderBy: { position: 'asc' }
            });
    
            return json({ success: true, segments: updatedSegments });

        } else if (action == 'createSegment') {
        // console.log('createSegment!');

        const position = await getMaxPosition(trackId) + 10;

        const uuid = await newSegmentUUID();

        const newSegment = await prisma.segment.create({
            data: {
                trackId: trackId,
                id: uuid,
                createdDate: new Date(),
                position: position,
                type: 'text',
            }
        });

        // console.log('newSegment', newSegment);

        // / Fetch updated segments
        const updatedSegments = await prisma.segment.findMany({
            where: { trackId: trackId },
            include: { oerPassages: true },
            orderBy: { position: 'asc' }
        });

        return json({ success: true, segments: updatedSegments });


      } else if (action == "moveDown") {


        
        // console.log('segmentId::', segmentId);
        const segment = await prisma.segment.update({
            where: { id: segmentId },
            data: {
                position: { increment: 15 }
            }
            });
        


        await spaceSegmentPositionForTrack(trackId);

         // / Fetch updated segments
        const updatedSegments = await prisma.segment.findMany({
            where: { trackId: trackId },
            include: { oerPassages: true },
            orderBy: { position: 'asc' }
        });

        return json({ success: true, segments: updatedSegments });

      } else if (action == "moveUp") {


        
        // console.log('segmentId::', segmentId);
        const segment = await prisma.segment.update({
            where: { id: segmentId },
            data: {
                position: { decrement: 15 }
            }
            });
        


        await spaceSegmentPositionForTrack(trackId);

         // / Fetch updated segments
        const updatedSegments = await prisma.segment.findMany({
            where: { trackId: trackId },
            include: { oerPassages: true },
            orderBy: { position: 'asc' }
        });

        return json({ success: true, segments: updatedSegments });

      } else if (action == "deleteSegment") {


        
        // console.log('segmentId::', segmentId);
        const trackId = params.trackId;

        const segment = await prisma.segment.delete({
            where: { id: segmentId },
        });

        
        const updatedSegments = await prisma.segment.findMany({
            where: { trackId: trackId },
            include: { oerPassages: true },
            orderBy: { position: 'asc' }
        });

        return json({ success: true, segments: updatedSegments });

      } else if (action === "checkAudioGenerated") {
        // console.log('Checking audio cache for text:', form.text);

        const existingAudio = await findAudioForTextAndVoice(form.text, form.voiceId);

        if (existingAudio) {
            await prisma.segment.update({
                where: { id: form.segmentId },
                data: {
                    audioId: existingAudio.id
                }
            });


            // const AUDIO_DIR = path.join(process.cwd(), 'static', 'data', 'audio'); // Directory for storing MP3s
            
            // const existingAudioPath = path.join(AUDIO_DIR, `${existingAudio.id}.mp3`);
            // // console.log(`1. Returning existing audio file: ${existingAudioPath}`);
            // if (fs.existsSync(existingAudioPath)) {
            //     console.log(`Returning existing audio file: ${existingAudioPath}`);
            //     // return {filename: `${existingAudio.id}.mp3`, cached: true}; // Return the existing file
            // }

            return json({ success: true, cached: true, filename: `${existingAudio.folder}/${existingAudio.id}.mp3` });
        }
         else {
            // console.log('Audio not found, generating new audio...');
            // const generatedAudioFilename = await generateAudio(form.text, form.voiceId, form.segmentId);
            // return json({ success: true, cached: false, filename: generatedAudioFilename });
            return json({ success: false, cached: false, filename: null });
        }
    } else if (action === "checkAudioVersion") {
        // console.log('Checking audio cache for text:', form.text);

        const existingAudio = await checkAudioForTextAndVoice(form.text, form.voiceId);

        if (existingAudio) {
            // console.log('Audio is already generated in checkAudioGenerated:', existingAudio.id);

            // await prisma.segment.update({
            //     where: { id: form.segmentId },
            //     data: {
            //         audioId: existingAudio.id
            //     }
            // });


            // const AUDIO_DIR = path.join(process.cwd(), 'static', 'data', 'audio'); // Directory for storing MP3s
            
            // const existingAudioPath = path.join(AUDIO_DIR, `${existingAudio.id}.mp3`);
            // // console.log(`1. Returning existing audio file: ${existingAudioPath}`);
            // if (fs.existsSync(existingAudioPath)) {
            //     console.log(`Returning existing audio file: ${existingAudioPath}`);
            //     // return {filename: `${existingAudio.id}.mp3`, cached: true}; // Return the existing file
            // }

            return json({ success: true, cached: true, filename: existingAudio });
        }
         else {
            // console.log('Audio not found, generating new audio...');
            // const generatedAudioFilename = await generateAudio(form.text, form.voiceId, form.segmentId);
            // return json({ success: true, cached: false, filename: generatedAudioFilename });
            return json({ success: false, cached: false, filename: null });
        }
    } else if (action === "generateAudio") {

            // console.log('Audio not found, generating new audio...');
            // const { filename2, cached2 } = await generateAudio(form.text, voiceIdF, form.segmentId);
            const { filename, cached } = await generateAudio(form.text, form.voiceId, form.voiceInt, form.segmentId);
            return json({ success: true, cached: cached, filename: filename });
        
     } else if (action === "generateLLMResponse") {

            const { response } = await generateLLMResponse(form.systemPrompt, form.defaultAnswer, form.segmentId);
            return json({ success: true, response: response });
        
     } else if (action === "deleteTrack") {
        // console.log('segmentId::', segmentId);
        const track = await prisma.track.delete({
            where: { id: trackId },
        });

        return json({ success: true, track: track });

      }

      return json({ success: false, error: 'Unknown action' }, { status: 400 });

    } catch (error) {
        const message = error instanceof Error ? error.message : 'Server error';
        return json({ success: false, error: message }, { status: 500 });
    }
};
