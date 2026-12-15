import { json, type Cookies, type RequestHandler } from '@sveltejs/kit';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { prisma } from '$lib/server/db';
import { verifyParticipantJWT } from '$lib/server/jwt';
import { findAudioForTextAndVoice } from '$lib/server/audio';

const cookieName = 'aicast_participant_session';
const allowedExtensions = new Set(['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.webm']);
const maxFileSize = 50 * 1024 * 1024;

async function getAuthorizedEpisode(episodeId: string, cookies: Cookies) {
  const token = cookies.get(cookieName);
  const payload = token ? verifyParticipantJWT(token) : null;
  if (!payload) return null;

  const episode = await prisma.episode.findFirst({
    where: {
      id: episodeId,
      trackId: payload.trackId,
      participantId: payload.participantId,
    },
    select: { id: true, trackId: true, title: true },
  });
  return episode ? { episode, participantId: payload.participantId } : null;
}

export const POST: RequestHandler = async ({ request, cookies }) => {
  try {
    if (request.headers.get('content-type')?.includes('application/json')) {
      const { episodeId, sourceEpisodeId } = await request.json();
      const authorized = await getAuthorizedEpisode(String(episodeId ?? ''), cookies);
      if (!authorized) return json({ success: false, error: 'You can only edit your own Episode.' }, { status: 403 });

      const sourceEpisode = await prisma.episode.findFirst({
        where: {
          id: String(sourceEpisodeId ?? ''),
          trackId: authorized.episode.trackId,
          participantId: authorized.participantId,
        },
        include: {
          track: { include: { segments: { include: { audio: true }, orderBy: { position: 'asc' } } } },
          audioItems: { include: { audio: true }, orderBy: { position: 'asc' } },
        },
      });
      if (!sourceEpisode || sourceEpisode.id === authorized.episode.id) {
        return json({ success: false, error: 'Choose another Episode from your own list.' }, { status: 400 });
      }
      if (!sourceEpisode.voice_id) return json({ success: false, error: 'The selected Episode has no voice.' }, { status: 400 });

      let answers: Record<string, string> = {};
      try {
        const parsed: unknown = JSON.parse(sourceEpisode.answers ?? '{}');
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          answers = Object.fromEntries(Object.entries(parsed).map(([question, answer]) => [question, String(answer)]));
        }
      } catch {
        return json({ success: false, error: 'The selected Episode answers could not be read.' }, { status: 400 });
      }

      const clips: Array<{ audioId: string; title: string }> = [];
      for (const segment of sourceEpisode.track.segments) {
        let audio = segment.type === 'audio' ? segment.audio : null;
        let text = segment.text;
        if (segment.type === 'text' && text) {
          audio = await findAudioForTextAndVoice(text, sourceEpisode.voice_id);
        } else if (segment.type === 'ai') {
          const answer = segment.studentQuestion ? answers[segment.studentQuestion] : undefined;
          if (!answer || !segment.systemPrompt) continue;
          const generated = await prisma.lLMGeneratedText.findFirst({
            where: { segmentId: segment.id, studentAnswer: answer, systemPrompt: segment.systemPrompt },
            orderBy: { createdDate: 'desc' },
          });
          text = generated?.result ?? null;
          audio = text ? await findAudioForTextAndVoice(text, sourceEpisode.voice_id) : null;
        }
        if (!audio?.folder) continue;
        const spokenName = audio.text?.trim() || text?.trim() || `Audio ${audio.id.slice(0, 8)}`;
        const shortName = spokenName.length > 60 ? `${spokenName.slice(0, 57).trimEnd()}…` : spokenName;
        clips.push({ audioId: audio.id, title: `${shortName}_${sourceEpisode.title || `Episode ${sourceEpisode.id.slice(0, 8)}`}` });
      }
      for (const item of sourceEpisode.audioItems) {
        if (item.audio.folder) clips.push({ audioId: item.audioId, title: item.title });
      }
      if (clips.length === 0) return json({ success: false, error: 'No audio clips could be resolved for that Episode.' }, { status: 400 });

      const latestItem = await prisma.episodeAudioItem.findFirst({
        where: { episodeId: authorized.episode.id },
        orderBy: { position: 'desc' },
        select: { position: true },
      });
      const items = await prisma.$transaction(clips.map((clip, index) => prisma.episodeAudioItem.create({
        data: {
          episodeId: authorized.episode.id,
          audioId: clip.audioId,
          title: clip.title,
          position: (latestItem?.position ?? 0) + (index + 1) * 10,
        },
        include: { audio: true },
      })));
      return json({
        success: true,
        items: items.map((item) => ({
          itemId: item.id,
          fileName: `${item.audio.folder}/${item.audio.fileName || `${item.audio.id}.mp3`}`,
          text: item.title,
          type: 'personal-audio',
        })),
      });
    }

    const formData = await request.formData();
    const episodeId = String(formData.get('episodeId') ?? '').trim();
    const authorized = await getAuthorizedEpisode(episodeId, cookies);
    if (!authorized) return json({ success: false, error: 'You can only add audio to your own Episode.' }, { status: 403 });

    const file = formData.get('file');
    if (!(file instanceof File)) return json({ success: false, error: 'Choose an audio file first.' }, { status: 400 });
    if (!file.size || file.size > maxFileSize) return json({ success: false, error: 'Audio files must be smaller than 50 MB.' }, { status: 400 });

    const extension = path.extname(file.name).toLowerCase();
    if (!allowedExtensions.has(extension) || !file.type.startsWith('audio/')) {
      return json({ success: false, error: 'Use an MP3, WAV, M4A, AAC, OGG, or WebM audio file.' }, { status: 400 });
    }

    const sourceName = path.basename(file.name, extension).trim() || 'Audio';
    const episodeName = authorized.episode.title?.trim() || `Episode ${authorized.episode.id.slice(0, 8)}`;
    const title = `${sourceName}_${episodeName}`;
    const folder = 'uploads';
    const fileName = `${randomUUID()}${extension}`;
    const uploadDirectory = path.join(process.cwd(), 'data', 'audio', folder);
    await mkdir(uploadDirectory, { recursive: true });
    await writeFile(path.join(uploadDirectory, fileName), Buffer.from(await file.arrayBuffer()));

    const audio = await prisma.audio.create({
      data: { folder, fileName, text: title },
      select: { id: true },
    });
    const latestItem = await prisma.episodeAudioItem.findFirst({
      where: { episodeId: authorized.episode.id },
      orderBy: { position: 'desc' },
      select: { position: true },
    });
    const item = await prisma.episodeAudioItem.create({
      data: {
        episodeId: authorized.episode.id,
        audioId: audio.id,
        position: (latestItem?.position ?? 0) + 10,
        title,
      },
      include: { audio: true },
    });

    return json({
      success: true,
      item: {
        itemId: item.id,
        fileName: `${item.audio.folder}/${item.audio.fileName}`,
        text: item.title,
        type: 'personal-audio',
      },
    });
  } catch (caught) {
    const message = caught instanceof Error ? caught.message : 'Audio upload failed.';
    return json({ success: false, error: message }, { status: 500 });
  }
};

export const DELETE: RequestHandler = async ({ request, cookies }) => {
  try {
    const { episodeId, itemId } = await request.json();
    const authorized = await getAuthorizedEpisode(String(episodeId ?? ''), cookies);
    if (!authorized) return json({ success: false, error: 'You can only edit your own Episode.' }, { status: 403 });

    const item = await prisma.episodeAudioItem.findFirst({
      where: { id: String(itemId ?? ''), episodeId: authorized.episode.id },
      select: { id: true },
    });
    if (!item) return json({ success: false, error: 'Episode audio item not found.' }, { status: 404 });

    await prisma.episodeAudioItem.delete({ where: { id: item.id } });
    return json({ success: true, itemId: item.id });
  } catch (caught) {
    const message = caught instanceof Error ? caught.message : 'Audio item could not be removed.';
    return json({ success: false, error: message }, { status: 500 });
  }
};
