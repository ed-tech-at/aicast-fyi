
<script lang="ts">
  import { onMount } from 'svelte';
  import type { Track, Segment } from '@prisma/client';
  
  import Footer from '$lib/Footer.svelte';
  
  

  export let data: {
    track: Track;
    accessCodeRequired: boolean;
    trackUrl: string;
    email: string;
    voices: Array<{ voiceInt: number | null; voice_id: string; displayName: string; language_code: string | null }>;
  };

  const participantSessionKey = `aicast:participant:${data.track.id}`;
  const trackRequiresAccessCode = data.accessCodeRequired;
  let isRestoringSession = true;

  let selectedVoiceId = '';

  let audioTag: HTMLAudioElement;


  let accessCodeInput = '';
  let segments: Segment[] = [];
  let fragen: string[] = [];
  let answers: Record<string, string> = {}; // Object to store answers keyed by the question

  console.log('data:', data.voices);

  let episodeMessage = '';
  let createdEpisodeId = '';
  let isCreatingEpisode = false;
  let episodeTitle = '';
  let hasSubmittedAnswers = false;
  type SessionEpisode = { id: string; title: string; createdAt: string };
  let sessionEpisodes: SessionEpisode[] = [];
  let participantType: 'student_id' | 'guest_code' = 'guest_code';
  let signInMethod: '' | 'matriculation_number' | 'email' | 'guest_code' = '';
  let matriculationNumber = '';
  let matriculationFieldFocused = false;
  let emailAddress = '';
  let studentPassword = '';
  let guestMode: 'create' | 'resume' = 'resume';
  let guestName = '';
  let guestCodeInput = '';
  let guestCodeToSave = '';
  let participantDisplayName = '';
  let participantIdentifier = '';
  let trackAccessError = '';
  let isEnteringTrack = false;

  let voiceFileName = "";

  onMount(() => {
    let hasSavedSession = false;
    try {
      const savedSession = sessionStorage.getItem(participantSessionKey);
      if (savedSession) {
        const session = JSON.parse(savedSession) as {
          participantType?: string;
          signInMethod?: string;
          participantDisplayName?: string;
          episodes?: SessionEpisode[];
          answers?: Record<string, string>;
          hasSubmittedAnswers?: boolean;
        };
        if (
          (session.participantType === 'student_id' || session.participantType === 'guest_code') &&
          typeof session.participantDisplayName === 'string' &&
          session.participantDisplayName
        ) {
          participantType = session.participantType;
          signInMethod = session.participantType === 'guest_code'
            ? 'guest_code'
            : session.signInMethod === 'email' ? 'email' : 'matriculation_number';
          participantDisplayName = session.participantDisplayName;
          sessionEpisodes = Array.isArray(session.episodes) ? session.episodes : [];
          data.accessCodeRequired = false;
          hasSavedSession = true;
        } else {
          sessionStorage.removeItem(participantSessionKey);
        }
      }
    } catch {
      sessionStorage.removeItem(participantSessionKey);
    }
    if (hasSavedSession) {
      void getSegments(true).finally(() => { isRestoringSession = false; });
    } else {
      isRestoringSession = false;
    }
  });

  function escapeHtml(str: string): string {
    if (typeof str !== 'string') {
      return '';
    }
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function formatDesc(str: string | null): string {
    if (typeof str !== 'string') {
      return '';
    }
    const escaped = escapeHtml(str);

    // Convert **bold** to <strong>bold</strong>
    const withBold = escaped.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');

    // Convert newlines to <br>
    return withBold.replace(/\n/g, '<br>');
  }

  function saveParticipantSession() {
    sessionStorage.setItem(participantSessionKey, JSON.stringify({
      participantType,
      signInMethod,
      episodes: sessionEpisodes,
      participantDisplayName,
    }));
  }

  const formattedDesc = formatDesc(data.track.desc);

  function resetSignInFields() {
    matriculationNumber = '';
    matriculationFieldFocused = false;
    emailAddress = '';
    studentPassword = '';
    guestName = '';
    guestCodeInput = '';
    guestMode = 'resume';
    trackAccessError = '';
  }

  async function updateVoice() {
    const selectedVoice = data.voices.find((voice) => voice.voice_id === selectedVoiceId);
    if (!selectedVoice) {
      voiceFileName = '';
      return;
    }
    
    try {
      const response = await fetch('/api/episode', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        formData: {
          voiceInt: selectedVoice?.voiceInt ?? null,
          voiceId: selectedVoice?.voice_id,
          trackId: data.track.id,
        },
        action: 'getEpisodeVoiceDemo',
      }),
      });

      if (!response.ok) {
      throw new Error(`Failed to fetch voice demo: ${response.statusText}`);
      }

      const result = await response.json();

      if (result.success) {
        voiceFileName = result.filename;

        setTimeout(() => {
          audioTag.load();
        }, 100);

      } else {
      console.error('Error fetching voice demo:', result.error);
      }
    } catch (error) {
      console.error('Error in updateVoice:', error);
    }



  }

  async function enterTrack(event: Event) {
    event.preventDefault();
    trackAccessError = '';
    isEnteringTrack = true;
    try {
      await getSegments(false);
    } finally {
      isEnteringTrack = false;
    }
  }

  async function getSegments(resumeSession = false) {
    try {
      if (!resumeSession) {
        if (!signInMethod) {
          trackAccessError = 'Choose a student or guest ID option.';
          return;
        }
        const studentIdentifier = signInMethod === 'email' ? emailAddress.trim() : matriculationNumber.trim();
        if (signInMethod !== 'guest_code' && (!studentIdentifier || !studentPassword)) {
          trackAccessError = `Enter your ${signInMethod === 'email' ? 'email address' : 'matriculation number'} and password.`;
          return;
        }
        if (signInMethod === 'guest_code' && guestMode === 'create' && !guestName.trim()) {
          trackAccessError = 'Enter your name to create a guest code.';
          return;
        }
        if (signInMethod === 'guest_code' && guestMode === 'resume' && !guestCodeInput.trim()) {
          trackAccessError = 'Enter your guest code.';
          return;
        }
      }

      const response = await fetch('/api/track-participant', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          formData: {
            id: data.track.id,
            accessCode: accessCodeInput,
            participantType: signInMethod === 'guest_code' ? 'guest_code' : 'student_id',
            studentIdentifierType: signInMethod,
            studentId: signInMethod === 'email' ? emailAddress : matriculationNumber,
            password: studentPassword,
            guestMode,
            guestName,
            guestCode: guestCodeInput,
            resumeSession,
          },
          action: 'access',
        }),
      });


      

      const result = await response.json();
      if (!response.ok || !result.participantIdentifier) {
        trackAccessError = result.error || 'Could not start the student session.';
        return;
      }

      segments = result.segments;
      participantType = result.participantType === 'guest_code' ? 'guest_code' : 'student_id';
      signInMethod = result.participantType === 'guest_code'
        ? 'guest_code'
        : result.participantType === 'student_email' ? 'email' : 'matriculation_number';
      participantIdentifier = result.participantIdentifier;
      participantDisplayName = result.participantDisplayName;
      guestCodeToSave = result.guestCode || '';
      answers = result.answers ?? {};
      hasSubmittedAnswers = result.hasSubmittedAnswers === true;
      sessionEpisodes = (result.episodes ?? []).map((episode: { id: string; title: string | null; createdDate: string }) => ({
        id: episode.id,
        title: episode.title || 'Untitled episode',
        createdAt: episode.createdDate,
      }));
      saveParticipantSession();
      if (!episodeTitle) episodeTitle = suggestedEpisodeTitle();

      data.accessCodeRequired = false; // Hide access code input after successful fetch

      updateVoice();

      // Extract unique questions from segments
      fragen = [
        ...new Set(
          segments
            .map((segment) => segment.studentQuestion)
            .filter((frage): frage is string => frage !== null && frage.length > 0)
        )
      ];
      return;
    } catch (error) {
      console.error('Error fetching segments:', error);
      trackAccessError = 'Could not start. Check the access code and try again.';
    }
  }

  function handleInputChange(frage: string, event: Event) {
    const target = event.target as HTMLInputElement;
    answers[frage] = target.value;
    saveParticipantSession();
  }

  function suggestedEpisodeTitle() {
    const trackTitle = data.track.title?.trim() || 'Podcast';
    return `${trackTitle} — Episode ${sessionEpisodes.length + 1}`.slice(0, 120);
  }

  function createAnotherEpisode() {
    episodeTitle = suggestedEpisodeTitle();
    episodeMessage = '';
    createdEpisodeId = '';
  }

  function endStudentSession() {
    void fetch('/api/track-participant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'logout' }),
    }).catch((error) => console.error('Could not end participant session:', error));
    sessionStorage.removeItem(participantSessionKey);
    participantType = 'guest_code';
    signInMethod = '';
    participantIdentifier = '';
    participantDisplayName = '';
    matriculationNumber = '';
    emailAddress = '';
    studentPassword = '';
    guestMode = 'resume';
    guestName = '';
    guestCodeInput = '';
    guestCodeToSave = '';
    accessCodeInput = '';
    segments = [];
    fragen = [];
    answers = {};
    sessionEpisodes = [];
    hasSubmittedAnswers = false;
    episodeTitle = '';
    episodeMessage = '';
    createdEpisodeId = '';
    data.accessCodeRequired = trackRequiresAccessCode;
  }

  async function createEpisode() {
    const selectedVoice = data.voices.find((voice) => voice.voice_id === selectedVoiceId);
    if (!selectedVoice) {
      episodeMessage = 'Select a voice before creating your Episode.';
      return;
    }
    const title = episodeTitle.trim() || suggestedEpisodeTitle();
    episodeTitle = title;
    isCreatingEpisode = true;
    episodeMessage = 'Your episode is being generated…';
    createdEpisodeId = '';
    try {

      const response = await fetch('/api/episode', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          formData: {
            fragen: answers,
            trackId: data.track.id,
            accessCode: accessCodeInput,
            voiceInt: selectedVoice?.voiceInt ?? null,
            voiceId: selectedVoice?.voice_id,
            participantType,
            participantIdentifier,
            episodeTitle: title,
          },
          action: 'createEpisode',
        }),
      });

      const result = await response.json();

      if (!response.ok || result.success !== true) {
        episodeMessage = result.error || `Episode creation failed (${response.status}).`;
        return;
      }

      createdEpisodeId = result.episode.id;
      sessionEpisodes = [
        {
          id: result.episode.id,
          title: result.episode.title || title,
          createdAt: result.episode.createdDate || new Date().toISOString(),
        },
        ...sessionEpisodes,
      ];
      hasSubmittedAnswers = true;
      saveParticipantSession();
      episodeMessage = 'Episode created successfully.';
    } catch (error) {
      console.error('Error creating episode:', error);
      episodeMessage = 'The episode could not be created. Please try again.';
    } finally {
      isCreatingEpisode = false;
    }
  }
</script>
<!-- <div class="bg-loop-circles"> -->

<main class="">
  <a class="back-to-role" href="/">Back to role selection</a>
  <h1>Track: {data.track.title}</h1>
  <p>{@html formattedDesc}</p>
  {#if participantDisplayName}
    <details class="participant-badge">
      <summary>{participantDisplayName}</summary>
      <div class="participant-badge-menu">
        <button type="button" on:click={endStudentSession}>Log out</button>
      </div>
    </details>
  {/if}

  {#if isRestoringSession}
    <p>Restoring your student session…</p>
  {:else if !participantIdentifier}
    <section class="student-entry">
      <h2>Student / Guest access</h2>
      <form on:submit|preventDefault={enterTrack}>
        <fieldset>
          <div class="participant-select-wrap">
          <select
            id="sign-in-method"
            class:placeholder-selected={!signInMethod}
            bind:value={signInMethod}
            on:change={resetSignInFields}
            aria-label="Student or guest ID"
          >
            <option value="" disabled>Student / Guest ID</option>
            <option value="matriculation_number">Matriculation number</option>
            <option value="email">Email address</option>
            <option value="guest_code">Guest code</option>
          </select>
          </div>
          {#if signInMethod === 'matriculation_number'}
            <label for="matriculation-number">Matriculation number</label>
            <input
              id="matriculation-number"
              name="matriculationNumber"
              type="text"
              bind:value={matriculationNumber}
              required
              readonly={!matriculationFieldFocused}
              on:focus={() => { matriculationFieldFocused = true; }}
              autocomplete="off"
              inputmode="numeric"
              placeholder="Enter your matriculation number"
            />
            <label for="student-password">Password</label>
            <input id="student-password" name="password" type="password" bind:value={studentPassword} required minlength="8" autocomplete="current-password" />
            <small>On first use, this creates your Track login. Use the same password when you return.</small>
          {:else if signInMethod === 'email'}
            <label for="email-address">Email address</label>
            <input
              id="email-address"
              name="emailAddress"
              type="email"
              bind:value={emailAddress}
              required
              autocomplete="email"
              placeholder="Enter your email address"
            />
            <label for="student-password">Password</label>
            <input id="student-password" name="password" type="password" bind:value={studentPassword} required minlength="8" autocomplete="current-password" />
            <small>On first use, this creates your Track login. Use the same password when you return.</small>
          {:else if signInMethod === 'guest_code'}
            {#if guestMode === 'create'}
              <label for="guest-name">Your name</label>
              <input id="guest-name" name="guestName" bind:value={guestName} required autocomplete="name" />
              <small>We’ll create a guest code for you to use when you return.</small>
              <button
                class="guest-mode-link"
                type="button"
                on:click={() => { guestMode = 'resume'; guestName = ''; trackAccessError = ''; }}
              >I already have a guest code</button>
            {:else}
              <label for="guest-code">Guest code</label>
              <input id="guest-code" name="guestCode" bind:value={guestCodeInput} required autocomplete="off" placeholder="GUEST-…" />
              <button
                class="guest-mode-link"
                type="button"
                on:click={() => { guestMode = 'create'; guestCodeInput = ''; trackAccessError = ''; }}
              >Don’t have a guest code? Create one</button>
            {/if}
          {/if}
        </fieldset>
        {#if data.accessCodeRequired}
          <label for="accessCode">Track Access Code</label>
          <input
            type="text"
            id="accessCode"
            required
            bind:value={accessCodeInput}
            placeholder="Enter the code provided by your lecturer"
          />
        {/if}
        {#if trackAccessError}<p class="error-message" aria-live="polite">{trackAccessError}</p>{/if}
        <button type="submit" disabled={isEnteringTrack}>
          {isEnteringTrack ? 'Opening Track…' : 'Continue'}
        </button>
      </form>
    </section>
  {:else}
    {#if guestCodeToSave}
      <p class="guest-code-notice">Save your guest code to return later: <strong>{guestCodeToSave}</strong></p>
    {/if}
    {#if sessionEpisodes.length}
      <section class="session-episodes">
        <h2>Your episodes in this session</h2>
        <ol>
          {#each sessionEpisodes as episode}
            <li>
              <a href="/episode/{episode.id}">{episode.title}</a>
              <small> · Episode ID: {episode.id} · {new Date(episode.createdAt).toLocaleString()}</small>
            </li>
          {/each}
        </ol>
      </section>
    {/if}

    {#if fragen.length}

    <div>
      <div class="participant-select-wrap voice-select-wrap">
      <select id="voice" aria-label="Select voice" bind:value={selectedVoiceId} on:change={() => updateVoice()}>
        <option value="" disabled>Select voice</option>
        {#each data.voices as voice}
          <option value={voice.voice_id}>{voice.displayName}</option>
        {/each}
      </select>
      </div>

      <p>Listen to Voice</p>
      {#if voiceFileName}
        <audio controls  bind:this={audioTag}>
          <source src={`/api/audio/${voiceFileName}`} type="audio/mpeg" />
          Your browser does not support the audio element.
        </audio>
      {/if}

    </div>

    {#if hasSubmittedAnswers}
      <p>Your answers from the first Episode will be reused for new Episodes in this session.</p>
    {:else}
      <h2>Questions for your first Episode</h2>
    {/if}

    <form on:submit|preventDefault={createEpisode}>
    {#if !hasSubmittedAnswers}
      {#each fragen as frage, index}
        <div class="frage">
          <label for="answer-{index}">{frage}</label>
          <input
            id="answer-{index}"
            type="text"
            placeholder="Your answer here"
            value={answers[frage] ?? ''}
            required
            on:input={(event) => handleInputChange(frage, event)}
          />
        </div>
      {/each}
    {/if}

    <label for="episode-title">Episode title</label>
    <input
      id="episode-title"
      name="episodeTitle"
      maxlength="120"
      bind:value={episodeTitle}
      placeholder="Enter a title separate from your answers"
    />

    {#if episodeMessage}<p aria-live="polite">{episodeMessage}</p>{/if}
    {#if createdEpisodeId}
      <p>Your Episode is saved. The Track owner can find it in Studio under Generated Episodes.</p>
      <p>Title: <strong>{episodeTitle}</strong></p>
      <p>Episode ID: <code>{createdEpisodeId}</code></p>
      <a class="button" href="/episode/{createdEpisodeId}">Open your episode</a>
      <button type="button" on:click={createAnotherEpisode}>Create another episode</button>
    {:else}
      <button type="submit" disabled={isCreatingEpisode}>
        {isCreatingEpisode ? 'Creating episode…' : 'Submit and create Episode'}
      </button>
    {/if}

    </form>
  {:else}
    <p>No questions available to generate episode. Please add an AI segment to the track.</p>
  {/if}
  {/if}
</main>

<Footer abuseMail={data.email} abuseSubject="Abuse at aicast.fyi/track/{data.email}/{data.trackUrl}" />

<style>
  .student-entry {
    max-width: 42rem;
    margin: 2rem auto;
    padding: 1.5rem;
    border: 1px solid #d7c6ec;
    border-radius: 0.75rem;
    background: #fcfaff;
  }

  .back-to-role {
    display: inline-block;
    margin-bottom: 0.75rem;
  }

  .student-entry form,
  .student-entry fieldset {
    display: grid;
    gap: 0.8rem;
  }

  .student-entry fieldset label {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .participant-select-wrap {
    position: relative;
    width: 100%;
  }

  .participant-select-wrap select {
    box-sizing: border-box;
    width: 100%;
    min-height: 2.75rem;
    margin-bottom: 0.3rem;
    padding: 0.65rem 2.75rem 0.65rem 0.9rem;
    appearance: none;
    -webkit-appearance: none;
    line-height: 1.4;
    background: #fff;
  }

  .voice-select-wrap {
    max-width: 32rem;
  }

  .student-entry .guest-mode-link {
    justify-self: start;
    margin: 0 0 0.6rem;
    padding: 0;
    background: transparent;
    color: #54228f;
    text-decoration: underline;
  }

  .participant-select-wrap::after {
    position: absolute;
    top: 50%;
    right: 1rem;
    width: 0.55rem;
    height: 0.55rem;
    border-right: 2px solid #665877;
    border-bottom: 2px solid #665877;
    content: '';
    pointer-events: none;
    transform: translateY(-70%) rotate(45deg);
  }

  select.placeholder-selected {
    color: #85818a;
  }

  .guest-code-notice {
    padding: 0.8rem 1rem;
    border-left: 4px solid #7136b8;
    background: #f5effb;
  }

  .participant-badge {
    position: fixed;
    top: 1rem;
    right: 1rem;
    z-index: 20;
    max-width: calc(100vw - 2rem);
    padding: 0;
    border-radius: 0.75rem;
    background: #fff;
    color: #54228f;
    box-shadow: 0 2px 10px #0002;
    font-weight: 600;
  }

  .participant-badge summary {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    max-width: min(24rem, calc(100vw - 2rem));
    padding: 0.7rem 1rem;
    cursor: pointer;
    list-style: none;
  }

  .participant-badge summary::-webkit-details-marker {
    display: none;
  }

  .participant-badge summary::after {
    width: 0.45rem;
    height: 0.45rem;
    border-right: 2px solid currentColor;
    border-bottom: 2px solid currentColor;
    content: '';
    transform: translateY(-0.15rem) rotate(45deg);
  }

  .participant-badge-menu {
    padding: 0.25rem 0.5rem 0.5rem;
    border-top: 1px solid #eee6f5;
  }

  .participant-badge-menu button {
    width: 100%;
    margin: 0;
    padding: 0.55rem 0.75rem;
    border-radius: 0.5rem;
    background: #7136b8;
    color: #fff;
    font-size: 0.85rem;
  }
</style>

