import { describe, expect, it } from 'vitest';
import { choosePedagogicalVoices, getPreferredVoiceId, type ElevenLabsVoiceOption } from './elevenlabs';

describe('pedagogical voice choices', () => {
  it('returns all API voices and puts the preferred voice first', () => {
    const configured: ElevenLabsVoiceOption[] = [{
      voiceInt: 4,
      voice_id: 'configured-default',
      displayName: 'Rachel',
      language_code: 'en',
    }];
    const accountVoices: ElevenLabsVoiceOption[] = [
      { voiceInt: null, voice_id: 'configured-default', displayName: 'Rachel', language_code: 'en', gender: 'female', age: 'middle_aged', accent: 'American' },
      { voiceInt: null, voice_id: 'adult-woman-2', displayName: 'Maya', language_code: 'en', gender: 'female', age: 'adult', accent: 'American' },
      { voiceInt: null, voice_id: 'adult-man', displayName: 'Adam', language_code: 'en', gender: 'male', age: 'middle_aged', accent: 'American' },
      { voiceInt: null, voice_id: 'british-man', displayName: 'Oliver', language_code: 'en', gender: 'male', age: 'adult', accent: 'British' },
      { voiceInt: null, voice_id: 'child-girl', displayName: 'Lily', language_code: 'en', gender: 'female', age: 'child', accent: 'American' },
    ];

    const choices = choosePedagogicalVoices(configured, accountVoices, 'configured-default');

    expect(choices.map((voice) => voice.voice_id)).toEqual([
      'configured-default', 'adult-woman-2', 'adult-man', 'british-man', 'child-girl',
    ]);
    expect(choices[0].voiceInt).toBe(4);
    expect(choices.map((voice) => voice.displayName)).toEqual(['Rachel', 'Maya', 'Adam', 'Oliver', 'Lily']);
    expect(choices.map((voice) => voice.accent)).toContain('British');
  });

  it('returns all available voices if accent metadata is missing', () => {
    const available = Array.from({ length: 6 }, (_, index) => ({
      voiceInt: index + 1,
      voice_id: `voice-${index + 1}`,
      displayName: `Voice ${index + 1}`,
      language_code: null,
    }));

    expect(choosePedagogicalVoices(available, [], 'voice-3').map((voice) => voice.voice_id)).toEqual([
      'voice-3', 'voice-1', 'voice-2', 'voice-4', 'voice-5', 'voice-6',
    ]);
  });

  it('removes a Friendly suffix from the displayed voice name', () => {
    const voices: ElevenLabsVoiceOption[] = [{
      voiceInt: 4,
      voice_id: 'rachel',
      displayName: 'Irene - Friendly and Approachable',
      language_code: 'en',
      gender: 'female',
      age: 'adult',
      accent: 'American',
    }];

    expect(choosePedagogicalVoices(voices, [], 'rachel')[0].displayName).toBe('Irene');
  });

  it('keeps Irene as the preferred voice even if another voice is listed first', () => {
    const voices: ElevenLabsVoiceOption[] = [
      { voiceInt: 1, voice_id: 'arabella', displayName: 'Arabella', language_code: 'en' },
      { voiceInt: 2, voice_id: 'irene', displayName: 'Irene - Friendly', language_code: 'en' },
    ];

    expect(getPreferredVoiceId(voices)).toBe('irene');
    expect(choosePedagogicalVoices(voices, [], 'irene').map((voice) => voice.voice_id)).toEqual(['irene', 'arabella']);
  });

  it('uses the account voice Irene even when the Track only has a configured Rachel voice', () => {
    const configured: ElevenLabsVoiceOption[] = [{
      voiceInt: 1,
      voice_id: 'rachel',
      displayName: 'Rachel',
      language_code: 'en',
    }];
    const account: ElevenLabsVoiceOption[] = [
      { voiceInt: null, voice_id: 'rachel', displayName: 'Rachel', language_code: 'en', accent: 'american', gender: 'female', age: 'middle-aged' },
      { voiceInt: null, voice_id: 'irene', displayName: 'Irene - Friendly and Approachable', language_code: 'de', accent: 'standard', gender: 'female', age: 'middle-aged' },
      { voiceInt: null, voice_id: 'christian', displayName: 'Christian Plasa - Warm Voice', language_code: 'de', accent: 'standard', gender: 'male', age: 'middle-aged' },
    ];
    const preferred = getPreferredVoiceId(configured, account);
    const choices = choosePedagogicalVoices(configured, account, preferred);

    expect(preferred).toBe('irene');
    expect(choices.map((voice) => voice.voice_id)).toEqual(['irene', 'rachel', 'christian']);
    expect(choices.map((voice) => voice.displayName)).toEqual(['Irene', 'Rachel', 'Christian Plasa']);
  });
});
