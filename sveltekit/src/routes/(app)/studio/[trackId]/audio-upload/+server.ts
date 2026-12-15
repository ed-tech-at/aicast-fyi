import { json, type RequestHandler } from '@sveltejs/kit';
import { randomUUID } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { requireLogin } from '$lib/server/jwt.js';
import { getMaxPosition } from '$lib/server/utils';
import { prisma } from '$lib/server/db';

const allowedExtensions = new Set(['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.webm']);
const maxFileSize = 50 * 1024 * 1024;

export const POST: RequestHandler = async ({ request, params, cookies }) => {
  const user = requireLogin(cookies);
  const trackId = params.trackId;

  if (!trackId) return json({ success: false, error: 'Track not found' }, { status: 404 });

  const track = await prisma.track.findFirst({
    where: { id: trackId, userId: user.id },
    select: { id: true, title: true }
  });
  if (!track) return json({ success: false, error: 'Track not found' }, { status: 404 });

  try {
    const formData = await request.formData();
    const file = formData.get('file');
    if (!(file instanceof File)) {
      return json({ success: false, error: 'Choose an audio file to upload.' }, { status: 400 });
    }
    if (file.size === 0 || file.size > maxFileSize) {
      return json({ success: false, error: 'Audio files must be smaller than 50 MB.' }, { status: 400 });
    }

    const extension = path.extname(file.name).toLowerCase();
    if (!allowedExtensions.has(extension) || !file.type.startsWith('audio/')) {
      return json({ success: false, error: 'Use an MP3, WAV, M4A, AAC, OGG, or WebM audio file.' }, { status: 400 });
    }

    const sourceAudioId = String(formData.get('baseAudioId') ?? '').trim() || null;
    let sourceAudio: { id: string; text: string | null; fileName: string | null } | null = null;
    if (sourceAudioId) {
      sourceAudio = await prisma.audio.findFirst({
        where: { id: sourceAudioId, segments: { some: { trackId, type: 'audio' } } },
        select: { id: true, text: true, fileName: true }
      });
      if (!sourceAudio) {
        return json({ success: false, error: 'The selected original audio is not part of this Track.' }, { status: 400 });
      }
    }

    const episodeId = String(formData.get('episodeId') ?? '').trim();
    let episodeTitle = '';
    if (episodeId) {
      const episode = await prisma.episode.findFirst({
        where: { id: episodeId, trackId },
        select: { title: true, id: true }
      });
      if (!episode) return json({ success: false, error: 'The selected episode was not found.' }, { status: 400 });
      episodeTitle = episode.title?.trim() || `Episode ${episode.id.slice(0, 8)}`;
    }

    const appendName = String(formData.get('appendName') ?? '').trim();
    const rawSourceName = sourceAudio?.text?.trim() || track.title?.trim() || 'Track audio';
    const sourceName = rawSourceName.length > 60 ? `${rawSourceName.slice(0, 57).trimEnd()}…` : rawSourceName;
    const audioName = [sourceName, episodeTitle || appendName].filter(Boolean).join('_');
    const folder = 'uploads';
    const fileName = `${randomUUID()}${extension}`;
    const destination = path.join(process.cwd(), 'data', 'audio', folder);
    await mkdir(destination, { recursive: true });
    await writeFile(path.join(destination, fileName), Buffer.from(await file.arrayBuffer()));

    const audio = await prisma.audio.create({
      data: {
        folder,
        fileName,
        sourceAudioId,
        sourceEpisodeId: episodeId || null,
        text: audioName,
        voice_id: null
      }
    });

    await prisma.segment.create({
      data: {
        trackId,
        type: 'audio',
        audioId: audio.id,
        position: await getMaxPosition(trackId) + 10
      }
    });

    const segments = await prisma.segment.findMany({
      where: { trackId },
      include: { audio: true, oerPassages: true },
      orderBy: { position: 'asc' }
    });

    return json({ success: true, audioName, segments });
  } catch (caught) {
    const message = caught instanceof Error ? caught.message : 'Audio upload failed.';
    return json({ success: false, error: message }, { status: 500 });
  }
};

export const DELETE: RequestHandler = async ({ request, params, cookies }) => {
  const user = requireLogin(cookies);
  const trackId = params.trackId;
  if (!trackId) return json({ success: false, error: 'Track not found.' }, { status: 404 });

  const track = await prisma.track.findFirst({
    where: { id: trackId, userId: user.id },
    select: { id: true },
  });
  if (!track) return json({ success: false, error: 'Track not found.' }, { status: 404 });

  try {
    const { segmentId } = await request.json();
    const segment = await prisma.segment.findFirst({
      where: { id: String(segmentId ?? ''), trackId, type: 'audio' },
      include: { audio: true },
    });
    if (!segment?.audio) return json({ success: false, error: 'Audio version not found.' }, { status: 404 });

    const audio = segment.audio;
    await prisma.segment.delete({ where: { id: segment.id } });
    const [remainingSegments, childVersion, episodeItem] = await Promise.all([
      prisma.segment.count({ where: { audioId: audio.id } }),
      prisma.audio.findFirst({ where: { sourceAudioId: audio.id }, select: { id: true } }),
      prisma.episodeAudioItem.findFirst({ where: { audioId: audio.id }, select: { id: true } }),
    ]);
    const canDeleteAudio = remainingSegments === 0 && !childVersion && !episodeItem;
    if (canDeleteAudio) {
      await prisma.audio.delete({ where: { id: audio.id } });
      if (audio.folder && audio.fileName) {
        const audioRoot = path.resolve(process.cwd(), 'data', 'audio');
        const filePath = path.resolve(audioRoot, audio.folder, audio.fileName);
        if (filePath.startsWith(`${audioRoot}${path.sep}`)) {
          await unlink(filePath).catch(() => undefined);
        }
      }
    }

    const segments = await prisma.segment.findMany({
      where: { trackId },
      include: { audio: true, oerPassages: true },
      orderBy: { position: 'asc' },
    });
    return json({ success: true, segments });
  } catch (caught) {
    const message = caught instanceof Error ? caught.message : 'Audio version could not be removed.';
    return json({ success: false, error: message }, { status: 500 });
  }
};
