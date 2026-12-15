import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { json } from '@sveltejs/kit';
import { prisma } from '$lib/server/db';
import { comparePasswordV2, hashPasswordV2 } from '$lib/server/pw';
import { createParticipantJWT, verifyParticipantJWT } from '$lib/server/jwt';

const participantCookieName = 'aicast_participant_session';
const guestCodePattern = /^GUEST-[A-F0-9]{12,24}$/;

function hashGuestCode(code: string) {
  return createHash('sha256').update(code).digest('hex');
}

function parseSavedAnswers(value: string | null) {
  if (!value) return {};
  try {
    const parsed: unknown = JSON.parse(value);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
    }
  } catch {
    // Ignore malformed legacy answers.
  }
  return {};
}

export async function POST({ request, cookies }) {
  try {
    const { formData = {}, action } = await request.json();

    if (action === 'logout') {
      cookies.delete(participantCookieName, { path: '/' });
      return json({ success: true });
    }

    if (action !== 'access') {
      return json({ error: 'Unsupported action.' }, { status: 400 });
    }

    const trackId = typeof formData.id === 'string' ? formData.id : '';
    const track = await prisma.track.findUnique({
      where: { id: trackId },
      include: { segments: { orderBy: { position: 'asc' } } },
    });
    if (!track) return json({ error: 'Track not found.' }, { status: 404 });

    let participant = null;
    const existingToken = cookies.get(participantCookieName);
    const tokenPayload = existingToken ? verifyParticipantJWT(existingToken) : null;
    if (tokenPayload?.trackId === track.id) {
      participant = await prisma.trackParticipant.findUnique({ where: { id: tokenPayload.participantId } });
      if (participant?.trackId !== track.id) participant = null;
    }

    let issuedGuestCode: string | null = null;

    if (!participant) {
      const accessCodes = track.accessCode ? track.accessCode.split('\n').map((code) => code.trim()).filter(Boolean) : [];
      const accessCode = typeof formData.accessCode === 'string' ? formData.accessCode.trim() : '';
      if (accessCodes.length > 0 && !accessCodes.includes(accessCode)) {
        return json({ error: 'Track access code is incorrect.' }, { status: 403 });
      }

      let participantType = formData.participantType;
      if (participantType === 'student_id') {
        const identifierType = formData.studentIdentifierType === 'email' ? 'email' : 'matriculation_number';
        participantType = identifierType === 'email' ? 'student_email' : 'student_id';
        const enteredIdentifier = typeof formData.studentId === 'string' ? formData.studentId.trim() : '';
        const studentId = identifierType === 'email' ? enteredIdentifier.toLowerCase() : enteredIdentifier;
        const password = typeof formData.password === 'string' ? formData.password : '';
        if (!studentId) return json({ error: `Enter your ${identifierType === 'email' ? 'email address' : 'matriculation number'}.` }, { status: 400 });
        if (identifierType === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(studentId)) {
          return json({ error: 'Enter a valid email address.' }, { status: 400 });
        }
        if (password.length < 8) return json({ error: 'Use a password with at least 8 characters.' }, { status: 400 });

        participant = await prisma.trackParticipant.findUnique({
          where: { trackId_participantType_identifier: { trackId: track.id, participantType, identifier: studentId } },
        });

        if (participant) {
          const passwordMatches = participant.passwordHash
            ? await comparePasswordV2(password, participant.passwordHash, participant.id)
            : false;
          if (!passwordMatches) return json({ error: 'Identifier or password is incorrect.' }, { status: 401 });
        } else {
          const previousEpisode = await prisma.episode.findFirst({
            where: { trackId: track.id, participantType, participantIdentifier: studentId },
            orderBy: { createdDate: 'desc' },
          });
          const id = randomUUID();
          const passwordHash = await hashPasswordV2(password, id);
          participant = await prisma.trackParticipant.create({
            data: {
              id,
              trackId: track.id,
              participantType,
              identifier: studentId,
              displayName: studentId,
              passwordHash,
              answers: previousEpisode?.answers ?? null,
            },
          });
        }
      } else if (participantType === 'guest_code') {
        const guestMode = formData.guestMode;
        if (guestMode !== 'create' && guestMode !== 'resume') {
          return json({ error: 'Choose a guest code option.' }, { status: 400 });
        }
        if (guestMode === 'create') {
          const guestName = typeof formData.guestName === 'string' ? formData.guestName.trim() : '';
          if (!guestName) return json({ error: 'Enter your name to create a guest code.' }, { status: 400 });

          issuedGuestCode = `GUEST-${randomBytes(12).toString('hex').toUpperCase()}`;
          participant = await prisma.trackParticipant.create({
            data: {
              trackId: track.id,
              participantType,
              identifier: hashGuestCode(issuedGuestCode),
              displayName: guestName,
            },
          });
        } else {
          const guestCode = typeof formData.guestCode === 'string' ? formData.guestCode.trim().toUpperCase() : '';
          if (!guestCodePattern.test(guestCode)) return json({ error: 'Enter a valid guest code.' }, { status: 400 });

          const guestCodeHash = hashGuestCode(guestCode);
          participant = await prisma.trackParticipant.findUnique({
            where: { trackId_participantType_identifier: { trackId: track.id, participantType, identifier: guestCodeHash } },
          });

          if (!participant) {
            const previousEpisode = await prisma.episode.findFirst({
              where: { trackId: track.id, participantType, participantIdentifier: guestCode },
              orderBy: { createdDate: 'desc' },
            });
            if (previousEpisode) {
              participant = await prisma.trackParticipant.create({
                data: {
                  trackId: track.id,
                  participantType,
                  identifier: guestCodeHash,
                  displayName: previousEpisode.participantName || 'Guest',
                  answers: previousEpisode.answers,
                },
              });
            }
          }
          if (!participant) return json({ error: 'Guest code not found for this Track.' }, { status: 401 });
        }
      } else {
        return json({ error: 'Choose student or guest access.' }, { status: 400 });
      }
    }

    const token = createParticipantJWT({ participantId: participant.id, trackId: track.id });
    cookies.set(participantCookieName, token, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 60 * 60 * 24 * 30,
    });

    const episodes = await prisma.episode.findMany({
      where: { participantId: participant.id },
      orderBy: { createdDate: 'desc' },
      select: { id: true, title: true, createdDate: true },
    });

    return json({
      segments: track.segments,
      participantType: participant.participantType,
      participantIdentifier: participant.participantType === 'student_id' || participant.participantType === 'student_email'
        ? participant.identifier
        : participant.displayName,
      participantDisplayName: participant.displayName,
      guestCode: issuedGuestCode,
      answers: parseSavedAnswers(participant.answers),
      hasSubmittedAnswers: Boolean(participant.answers),
      episodes,
    });
  } catch (error) {
    console.error('Error opening Track for participant:', error);
    return json({ success: false, error: 'Could not open the Track.' }, { status: 500 });
  }
}
