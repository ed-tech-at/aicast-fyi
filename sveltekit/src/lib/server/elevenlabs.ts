export type ElevenLabsVoiceOption = {
  voiceInt: number | null;
  voice_id: string;
  displayName: string;
  language_code: string | null;
  accent?: string | null;
  gender?: string | null;
  age?: string | null;
};

type ElevenLabsVoiceResponse = {
  voices?: Array<{
    voice_id?: string;
    name?: string;
    labels?: Record<string, string> | null;
  }>;
};

export async function listElevenLabsVoices(apiKey: string): Promise<ElevenLabsVoiceOption[]> {
  const response = await fetch('https://api.elevenlabs.io/v2/voices?page_size=100', {
    headers: { 'xi-api-key': apiKey },
  });
  if (!response.ok) throw new Error(`Could not load ElevenLabs voices (${response.status}).`);

  const payload = (await response.json()) as ElevenLabsVoiceResponse;
  return (payload.voices ?? []).flatMap((voice) => {
    if (!voice.voice_id) return [];
    return [{
      voiceInt: null,
      voice_id: voice.voice_id,
      displayName: voice.name?.trim() || voice.voice_id,
      language_code: voice.labels?.language ?? null,
      accent: voice.labels?.accent?.trim() ?? null,
      gender: voice.labels?.gender?.toLowerCase() ?? null,
      age: voice.labels?.age?.toLowerCase() ?? null,
    }];
  });
}

export function getPreferredVoiceId(
  configuredVoices: ElevenLabsVoiceOption[],
  accountVoices: ElevenLabsVoiceOption[] = [],
): string | undefined {
  const allVoices = [...configuredVoices, ...accountVoices];
  const irene = allVoices.find((voice) => cleanVoiceName(voice.displayName).toLowerCase() === 'irene');
  return irene?.voice_id ?? configuredVoices[0]?.voice_id ?? accountVoices[0]?.voice_id;
}

export function choosePedagogicalVoices(
  configuredVoices: ElevenLabsVoiceOption[],
  accountVoices: ElevenLabsVoiceOption[],
  preferredVoiceId?: string,
): ElevenLabsVoiceOption[] {
  const configuredById = new Map(configuredVoices.map((voice) => [voice.voice_id, voice]));
  const merged = accountVoices.map((accountVoice) => {
    const configured = configuredById.get(accountVoice.voice_id);
    return {
      ...accountVoice,
      voiceInt: configured?.voiceInt ?? null,
      displayName: cleanVoiceName(configured?.displayName || accountVoice.displayName),
    };
  });
  for (const configured of configuredVoices) {
    if (!merged.some((voice) => voice.voice_id === configured.voice_id)) {
      merged.push({ ...configured, displayName: cleanVoiceName(configured.displayName) });
    }
  }

  const eligible = merged.map((voice) => ({ ...voice, displayName: cleanVoiceName(voice.displayName) }));
  if (preferredVoiceId) {
    eligible.sort((left, right) => Number(right.voice_id === preferredVoiceId) - Number(left.voice_id === preferredVoiceId));
  }
  return eligible;
}

function cleanVoiceName(name: string): string {
  return name.replace(/\s+[-–—|]\s+.*$/, '').trim();
}
