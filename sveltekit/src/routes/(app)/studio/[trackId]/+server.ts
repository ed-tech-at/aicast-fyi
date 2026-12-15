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
        let { form, action, segmentId } = await request.json();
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
