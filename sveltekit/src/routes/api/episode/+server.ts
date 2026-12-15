// import { PrismaClient } from '@prisma/client';
// const prisma = new PrismaClient();
import { prisma } from '$lib/server/db'


import { json } from '@sveltejs/kit';

import { checkOrGenerateLLMResponse } from '$lib/server/llm.js';
import { generateAudio } from '$lib/server/audio';
import { verifyParticipantJWT } from '$lib/server/jwt';
import { choosePedagogicalVoices, getPreferredVoiceId, listElevenLabsVoices } from '$lib/server/elevenlabs';


export async function POST({ request, cookies }) {
  try {
    const { formData, action } = await request.json();

    // requireLogin(cookies);
    if (action == 'createEpisode') {
      const { fragen, trackId, voiceId } = formData;
      if (typeof trackId !== 'string' || typeof voiceId !== 'string' || !voiceId) {
        return json({ success: false, error: 'Choose a voice before creating the Episode.' }, { status: 400 });
      }
      const episodeTitle = typeof formData.episodeTitle === 'string' ? formData.episodeTitle.trim() : '';
      if (!episodeTitle || episodeTitle.length > 120) {
        return json({ success: false, error: 'Enter an episode title (up to 120 characters).' }, { status: 400 });
      }

      const participantToken = cookies.get('aicast_participant_session');
      const participantPayload = participantToken ? verifyParticipantJWT(participantToken) : null;
      if (!participantPayload || participantPayload.trackId !== trackId) {
        return json({ success: false, error: 'Your participant session has expired. Sign in again.' }, { status: 401 });
      }
      const participant = await prisma.trackParticipant.findUnique({ where: { id: participantPayload.participantId } });
      if (!participant || participant.trackId !== trackId) {
        return json({ success: false, error: 'Participant session not found. Sign in again.' }, { status: 401 });
      }

      const submittedAnswers = fragen && typeof fragen === 'object' && !Array.isArray(fragen)
        ? Object.fromEntries(Object.entries(fragen).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
        : {};
      let episodeAnswers: Record<string, string> = submittedAnswers;
      if (participant.answers) {
        try {
          const savedAnswers: unknown = JSON.parse(participant.answers);
          if (savedAnswers && typeof savedAnswers === 'object' && !Array.isArray(savedAnswers)) {
            episodeAnswers = Object.fromEntries(Object.entries(savedAnswers).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
          }
        } catch {
          return json({ success: false, error: 'Saved participant answers could not be read.' }, { status: 500 });
        }
      } else {
        if (Object.keys(submittedAnswers).length === 0) {
          return json({ success: false, error: 'Answer the Track questions before creating your first Episode.' }, { status: 400 });
        }
        await prisma.trackParticipant.update({
          where: { id: participant.id },
          data: { answers: JSON.stringify(submittedAnswers) },
        });
      }


      const track = await prisma.track.findFirst({
        where: { id: trackId },
        include: {
          apiKeyAudio: { include: { voices: true } },
          segments: {
            include: {
              oerPassages: {
                include: { source: true },
                orderBy: { position: 'asc' },
              },
            },
            orderBy: { position: 'asc' },
          },
        },
      });
      if (!track) {
        return json({ success: false, error: 'Track not found.' }, { status: 404 });
      }
      const voiceChoices = track?.apiKeyAudio?.key
        ? await listElevenLabsVoices(track.apiKeyAudio.key).catch(() => [])
        : [];
      const configuredVoices = (track.apiKeyAudio?.voices ?? []).flatMap((voice) => voice.voice_id ? [{
        voiceInt: voice.voiceInt,
        voice_id: voice.voice_id,
        displayName: voice.displayName || voice.voice_id,
        language_code: voice.language_code,
      }] : []);
      const preferredVoiceId = getPreferredVoiceId(configuredVoices, voiceChoices);
      const allowedVoices = choosePedagogicalVoices(configuredVoices, voiceChoices, preferredVoiceId);
      const selectedVoice = allowedVoices.find((voice) => voice.voice_id === voiceId);
      if (!selectedVoice) {
        return json({ success: false, error: 'The selected voice is not available for this Track.' }, { status: 400 });
      }
      const selectedVoiceInt = selectedVoice.voiceInt;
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
          title: episodeTitle,
          answers: JSON.stringify(episodeAnswers),
          trackId,
          participantType: participant.participantType,
          participantIdentifier: participant.participantType === 'student_id' || participant.participantType === 'student_email'
            ? participant.identifier
            : null,
          participantName: participant.participantType === 'guest_code' ? participant.displayName : null,
          participantId: participant.id,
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
          const studentAnswer = segment.studentQuestion ? episodeAnswers[segment.studentQuestion] : null;
          const systemPrompt = segment.systemPrompt;
          const segmentId = segment.id;

          if (!studentAnswer || !systemPrompt) {
            throw new Error('AI segments require a student question, answer, and system prompt');
          }

          const { response } = await checkOrGenerateLLMResponse(systemPrompt, studentAnswer, segmentId);
          await generateAudio(response, voiceId, selectedVoiceInt, segmentId, selectedVoice.language_code);

        } else if (segment.type == 'text') {
          if (segment.text) {
            await generateAudio(segment.text, voiceId, selectedVoiceInt, segment.id, selectedVoice.language_code);
          }

        }

      }
      
      return json({ success: true, episode });
      
    } else if (action == 'getEpisodeVoiceDemo') {
      const { trackId, voiceId } = formData;

      

      const segment = await prisma.segment.findFirst({
        where: { trackId: trackId },
        orderBy: {
          position: 'asc',
        },
        include: {
          track: { include: { apiKeyAudio: { include: { voices: true } } } },
        },
      });

      // const text = "Willkommen bei: " + segment?.track.title;
      const text = "a-i-cast track: " + segment?.track.title;

      if (!segment?.id || typeof voiceId !== 'string' || !voiceId) {
        return json({ success: false, error: 'Track segment and voice are required' }, { status: 400 });
      }

      const voiceChoices = segment.track.apiKeyAudio?.key
        ? await listElevenLabsVoices(segment.track.apiKeyAudio.key).catch(() => [])
        : [];
      const configuredVoices = (segment.track.apiKeyAudio?.voices ?? []).flatMap((voice) => voice.voice_id ? [{
        voiceInt: voice.voiceInt,
        voice_id: voice.voice_id,
        displayName: voice.displayName || voice.voice_id,
        language_code: voice.language_code,
      }] : []);
      const preferredVoiceId = getPreferredVoiceId(configuredVoices, voiceChoices);
      const allowedVoices = choosePedagogicalVoices(configuredVoices, voiceChoices, preferredVoiceId);
      const selectedVoice = allowedVoices.find((voice) => voice.voice_id === voiceId);
      if (!selectedVoice) {
        return json({ success: false, error: 'The selected voice is not available for this Track.' }, { status: 400 });
      }

      const { filename } = await generateAudio(text, voiceId, selectedVoice.voiceInt, segment.id, selectedVoice.language_code);
      return json({ success: true, filename });
    }


  } catch (error) {
      console.error('Error creating episode:', error);
      const message = error instanceof Error ? error.message : 'Unexpected error';
      return json({
        success: false,
        error: process.env.NODE_ENV === 'production' ? 'Episode generation failed. Please try again.' : message,
      }, { status: 500 });
  }

}
