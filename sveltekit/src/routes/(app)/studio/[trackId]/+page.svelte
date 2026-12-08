<script lang="ts">
  import SegmentRender from './SegmentRender.svelte';
import type { Voice, ApiKey, Episode, OerSource, OerPassage } from '@prisma/client';
import type { JwtUserPayload } from '$lib/server/jwt.ts';

import Footer from '$lib/Footer.svelte';

  
  import type { Track, Segment } from '@prisma/client';

  type ApiKeyWithVoices = ApiKey & { voices: Voice[] };
  type OerSourceWithPassages = OerSource & { passages: OerPassage[] };
  type SegmentWithOerPassages = Segment & { oerPassages: OerPassage[] };

  export let data: { user: JwtUserPayload; trackId: string; track: Track; segments: SegmentWithOerPassages[]; apiKeys: ApiKeyWithVoices[]; voices: Voice[], episodes: Episode[]; oerSources: OerSourceWithPassages[] };

  let oerMessage = '';

  async function sendOerAction(action: string, form: Record<string, unknown>) {
    oerMessage = 'Saving...';
    const response = await fetch(`/studio/${data.trackId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, form })
    });
    const result = await response.json();
    if (!response.ok || !result.success) {
      oerMessage = result.error || 'The OER change could not be saved.';
      return false;
    }
    data.oerSources = result.oerSources;
    oerMessage = 'OER information saved.';
    return true;
  }

  function formValues(form: HTMLFormElement) {
    return Object.fromEntries(new FormData(form).entries());
  }

  async function createOerSource(event: Event) {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    if (await sendOerAction('createOerSource', formValues(form))) {
      form.reset();
    }
  }

  async function updateOerSource(event: Event, sourceId: string) {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    await sendOerAction('updateOerSource', { ...formValues(form), sourceId });
  }

  async function deleteOerSource(sourceId: string) {
    await sendOerAction('deleteOerSource', { sourceId });
  }

  async function createOerPassage(sourceId: string) {
    await sendOerAction('createOerPassage', { sourceId, label: 'New passage' });
  }

  async function updateOerPassage(event: Event, passageId: string) {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    await sendOerAction('updateOerPassage', { ...formValues(form), passageId });
  }

  async function deleteOerPassage(passageId: string) {
    await sendOerAction('deleteOerPassage', { passageId });
  }

  let showDelForm = false;

  let audioPlaylist: string[] = []; // Store audio filenames
  let currentAudioIndex = 0;
  let audioPlayer : HTMLAudioElement;

    // Use an object to store audio in the correct order
  let audioMap: Record<number, string> = {};

    // When audio is loaded, store it in the correct order
  function onAudioLoaded(position: number, filename: string) {
    // console.log('Audio loaded:', position, filename);
    audioMap[position] = filename;
    // console.log('Audio audioMap:', audioMap);

    // Once all segments are processed, rebuild the ordered playlist
    audioPlaylist = Object.entries(audioMap)
      .sort(([a], [b]) => Number(a) - Number(b)) // Sort by numeric position
      .map(([_, filename]) => filename); // Extract filenames

    // console.log('Audio playlist:', audioPlaylist);
  }

  function parseEpisodeAnswers(answers: string | null): Record<string, string> {
    if (!answers) return {};

    try {
      const parsed: unknown = JSON.parse(answers);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};

      return Object.fromEntries(
        Object.entries(parsed).map(([question, answer]) => [question, String(answer)])
      );
    } catch {
      return {};
    }
  }


  function playNextAudio() {
    if (currentAudioIndex < audioPlaylist.length) {
      audioPlayer.src = `/api/audio/${audioPlaylist[currentAudioIndex]}`;
      audioPlayer.play();
      currentAudioIndex++;
    }
  }

  function startPlaylist() {
    if (audioPlaylist.length > 0) {
      currentAudioIndex = 0;
      playNextAudio();
    }
  }

  function handleAudioEnd() {
    playNextAudio();
  }



  async function updateTrack(event: Event) {
    event.preventDefault();

    const response = await fetch(`/studio/${data.trackId}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        form: data.track,
        action: 'updateTrack'
      }),
    });

    const result = await response.json();
    
    if (result.success) {
      
      // console.log('Track updated successfully:', result);

      data.track = result.track;

    } else {
      console.error('Error updating track:', result.error);
    }
  }
  
  
  async function segmentSubmit(event: Event) {
    
    event.preventDefault();
    const form = event.target as HTMLFormElement;
    const formData = new FormData(form);

    // Extract the segment ID and text
    const segmentId = formData.get("id") as string;
    const text = formData.get("text") as string;
    const studentQuestion = formData.get("studentQuestion") as string; // Change this line to correctly get the user input
    const type = formData.get("type") as string; // Change this line to correctly get the user input
    const systemPrompt = formData.get("systemPrompt") as string; // Change this line to correctly get the user input
    const defaultAnswer = formData.get("defaultAnswer") as string; // Change this line to correctly get the user input
    const oerPassageIds = formData.getAll("oerPassageIds").map(String);


    // console.log("Form Data:", formData);

    // console.log("Segment ID:", segmentId);
    // console.log("Text:", text);
    // console.log("User Question:", userQuestion); // Log userQuestion for debugging
    // console.log("Type:", type); // Log type for debugging
    

    const response = await fetch(`/studio/${data.trackId}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        form: JSON.stringify({ text, studentQuestion, systemPrompt, defaultAnswer, type, segmentId, oerPassageIds }),
        action: 'updateSegment'
      }),
    });

    const result = await response.json();
    
    if (result.success) {
      
      // console.log('Segment updated successfully:', result);

      data.segments = result.segments; // Update track segments

    } else {
      console.error('Error updating segment:', result.error); // Update error message
    }
  }

  async function createSegment(event: Event) {
    event.preventDefault();

    const response = await fetch(`/studio/${data.trackId}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        action: 'createSegment',
      }),
    });

    const result = await response.json();
    
    if (result.success) {
      data.segments = result.segments;

    } else {
      console.error('Error creating segment:', result.error);
    }
  }


  // console.log('data:', data);

  async function moveSegmentDown(segmentId: string) {
    // Logic for moving the segment down will be implemented here.
    // console.log('Moving segment down:', segmentId);
  
    const response = await fetch(`/studio/${data.trackId}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        action: 'moveDown',
        segmentId,
      }),
    });

    const result = await response.json();

    if (result.success) {
      data.segments = result.segments;
      // console.log('Segments updated successfully:', result);
    } else {
      console.error('Error moving segment down:', result.error);
    }
  }


  async function deleteSegment(segmentId: string) {
    
    const response = await fetch(`/studio/${data.trackId}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        action: 'deleteSegment',
        segmentId,
      }),
    });

    const result = await response.json();

    if (result.success) {
      data.segments = result.segments;
      // console.log('Segments updated successfully:', result);
    } else {
      console.error('Error moving segment down:', result.error);
    }
  }


  async function moveSegmentUp(segmentId: string) {
    // Logic for moving the segment up will be implemented here.
    // console.log('Moving segment up:', segmentId);
  
    const response = await fetch(`/studio/${data.trackId}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        action: 'moveUp',
        segmentId,
      }),
    });

    const result = await response.json();

    if (result.success) {
      data.segments = result.segments;
      // console.log('Segments updated successfully:', result);
    } else {
      console.error('Error moving segment down:', result.error);
    }
  }

  async function deleteTrack(event: Event) {
    event.preventDefault();

    const response = await fetch(`/studio/${data.trackId}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        action: 'deleteTrack',
        trackId: data.trackId,
      }),
    });

    const result = await response.json();
    
    if (result.success) {
      // Redirect to the studio overview page
      window.location.href = '/studio';
    } else {
      console.error('Error deleting track:', result.error);
    }
  }

</script>

<main>

<div>
  <p><a href="/studio">Back to aicast Studio Overview</a></p>
  <h1>Track: {data.track.title}</h1>
  <!-- <p>Track ID: <code>{data.track.id}</code></p> -->

  {#if data.track}
    <form on:submit={updateTrack}>
      <div>

        <label for="title">Track Title</label>
        <input type="text" id="title" name="title" bind:value={data.track.title} placeholder="Untitled Track" />

        <label for="desc">Description</label>
        <textarea id="desc" class="jost" name="desc" bind:value={data.track.desc} placeholder="No description available"></textarea>

        <label for="url">URL <a href='https://aicast.fyi/track/{data.user.email}/{data.track.URL}' class="jetbrains-mono" target="_blank" rel="external">https://aicast.fyi/track/{data.user.email}/<b>{data.track.URL}</b></a></label>
        <input id="url" name="url" bind:value={data.track.URL} placeholder="No URL available" />

        <label for="llmApiKey">API LLM</label>
        <select id="llmApiKey" bind:value={data.track.apiKeyLLMId}>
          <option value="" disabled selected>Select an API Key</option>
          {#each data.apiKeys.filter(key => key.endpoint === 'openai' || key.endpoint === 'llmduckt') as key}
            <option value={key.id} selected={key.id === data.track.apiKeyLLMId}>{key.key}</option>
          {/each}
        </select>
        
        <label for="audioApiKey">API ElevenLabs</label>
        <select id="audioApiKey" bind:value={data.track.apiKeyAudioId}>
          <option value="" disabled selected>Select an API Key</option>
          {#each data.apiKeys.filter(key => key.endpoint === 'elevenlabs') as key}
            <option value={key.id} selected={key.id === data.track.apiKeyAudioId}>{key.key}</option>
          {/each}
        </select>



        <label for="accessCode">Access Codes:</label>
        <textarea id="accessCode" name="accessCode" bind:value={data.track.accessCode} placeholder="No access code set"></textarea>

        <label for="createdDate">Created Date: {new Date(data.track.createdDate).toLocaleString()}</label>
        {#if data.track.updatedDate}
          <label for="updatedDate">Updated Date: {new Date(data.track.updatedDate).toLocaleString()}</label>
        {/if}
        
        
      </div>

      <button type="submit">Update</button>
    </form>

    <hr />

    <section class="oer-sources">
      <h2>OER Sources</h2>
      <p>Add openly licensed source material and divide it into passages. AI segments can then be grounded in selected passages.</p>

      {#each data.oerSources as source}
        <article class="oer-source">
          <form on:submit={(event) => updateOerSource(event, source.id)}>
            <label for={`source-title-${source.id}`}>Title</label>
            <input id={`source-title-${source.id}`} name="title" bind:value={source.title} required />

            <label for={`source-creators-${source.id}`}>Creators</label>
            <input id={`source-creators-${source.id}`} name="creators" bind:value={source.creators} required />

            <label for={`source-url-${source.id}`}>Source URL</label>
            <input id={`source-url-${source.id}`} name="sourceUrl" type="url" bind:value={source.sourceUrl} required />

            <label for={`source-doi-${source.id}`}>DOI</label>
            <input id={`source-doi-${source.id}`} name="doi" value={source.doi ?? ''} />

            <div class="oer-grid">
              <div>
                <label for={`source-licence-${source.id}`}>Licence</label>
                <input id={`source-licence-${source.id}`} name="licenceId" bind:value={source.licenceId} required />
              </div>
              <div>
                <label for={`source-licence-url-${source.id}`}>Licence URL</label>
                <input id={`source-licence-url-${source.id}`} name="licenceUrl" type="url" bind:value={source.licenceUrl} required />
              </div>
              <div>
                <label for={`source-language-${source.id}`}>Language</label>
                <input id={`source-language-${source.id}`} name="language" bind:value={source.language} />
              </div>
              <div>
                <label for={`source-year-${source.id}`}>Publication year</label>
                <input id={`source-year-${source.id}`} name="publicationYear" type="number" value={source.publicationYear ?? ''} />
              </div>
            </div>

            <label for={`source-retrieved-${source.id}`}>Retrieved date</label>
            <input id={`source-retrieved-${source.id}`} name="retrievedDate" type="date" value={source.retrievedDate ? new Date(source.retrievedDate).toISOString().slice(0, 10) : ''} />

            <label for={`source-adaptation-${source.id}`}>Adaptation note</label>
            <textarea id={`source-adaptation-${source.id}`} name="adaptationNote" value={source.adaptationNote ?? ''}></textarea>

            <button type="submit">Save OER Source</button>
            <button type="button" class="danger" on:click={() => deleteOerSource(source.id)}>Delete OER Source</button>
          </form>

          <h3>Source Passages</h3>
          {#each source.passages as passage}
            <form class="oer-passage" on:submit={(event) => updateOerPassage(event, passage.id)}>
              <label for={`passage-label-${passage.id}`}>Passage label</label>
              <input id={`passage-label-${passage.id}`} name="label" bind:value={passage.label} required />
              <label for={`passage-page-${passage.id}`}>PDF page</label>
              <input id={`passage-page-${passage.id}`} name="pageNumber" type="number" value={passage.pageNumber ?? ''} />
              <label for={`passage-text-${passage.id}`}>Source text</label>
              <textarea id={`passage-text-${passage.id}`} name="text" bind:value={passage.text} required></textarea>
              <button type="submit">Save Passage</button>
              <button type="button" class="danger" on:click={() => deleteOerPassage(passage.id)}>Delete Passage</button>
            </form>
          {/each}
          <button type="button" on:click={() => createOerPassage(source.id)}>Add Passage</button>
        </article>
      {/each}

      <details>
        <summary>Add an OER source</summary>
        <form class="oer-source" on:submit={createOerSource}>
          <label for="new-source-title">Title</label>
          <input id="new-source-title" name="title" value={'Einführung. Das Themenfeld „Lernen und Lehren mit Technologien“'} required />
          <label for="new-source-creators">Creators</label>
          <input id="new-source-creators" name="creators" value="Martin Ebner, Sandra Schön, and Walther Nagler" required />
          <label for="new-source-url">Source URL</label>
          <input id="new-source-url" name="sourceUrl" type="url" value="https://doi.org/10.25656/01:8328" required />
          <label for="new-source-doi">DOI</label>
          <input id="new-source-doi" name="doi" value="10.25656/01:8328" />
          <label for="new-source-licence">Licence</label>
          <input id="new-source-licence" name="licenceId" value="CC BY-SA 3.0 DE" required />
          <label for="new-source-licence-url">Licence URL</label>
          <input id="new-source-licence-url" name="licenceUrl" type="url" value="https://creativecommons.org/licenses/by-sa/3.0/de/" required />
          <label for="new-source-language">Language</label>
          <input id="new-source-language" name="language" value="de" />
          <label for="new-source-year">Publication year</label>
          <input id="new-source-year" name="publicationYear" type="number" value="2013" />
          <label for="new-source-retrieved">Retrieved date</label>
          <input id="new-source-retrieved" name="retrievedDate" type="date" value="2026-12-01" />
          <label for="new-source-adaptation">Adaptation note</label>
          <textarea id="new-source-adaptation" name="adaptationNote">Translated and adapted for a personalised educational podcast.</textarea>
          <button type="submit">Add OER Source</button>
        </form>
      </details>

      {#if oerMessage}<p>{oerMessage}</p>{/if}
    </section>

    <hr />


  <div class="audio-playlist">
    <h3>Audio Playlist</h3>
    <button on:click={startPlaylist} class="play">Play All</button>
    <audio bind:this={audioPlayer} on:ended={handleAudioEnd} controls></audio>

    <!-- 

    {#each audioPlaylist as audioFile}

      <div>{audioFile}</div>
    {/each} -->
  
  </div>


  <hr />
    <h2>Segments</h2>

    <!-- <ul> -->
      {#each data.segments as segment}
        <!-- <li> -->
          <!-- {segment.createdDate} {segment.type} {segment.position} -->

          <div class="segment">
            <!-- Position:  -->
            <!-- {segment.position} {segment.id} -->
            
            <SegmentRender segment={segment} trackId={data.trackId} segmentSubmit={segmentSubmit} onAudioLoaded={onAudioLoaded} voices={data.voices} oerSources={data.oerSources} />

            <div class="move-buttons">
              <button on:click={() => moveSegmentUp(segment.id)}>Move Up</button>
              <button on:click={() => moveSegmentDown(segment.id)}>Move Down</button>
              <button on:click={() => deleteSegment(segment.id)}>Delete Segment</button>
            </div>

          </div>

        <!-- </li> -->
      {/each}
    <!-- </ul> -->


    <button on:click={createSegment}>Add Segment</button>


  {:else}
    <p>No track found.</p>
  {/if}

  
  <hr style="margin: 3em;">
  <h2>Generated Episodes</h2>


    {#if data.episodes.length === 0}
      
        <p>No episodes generated.</p>
      
    {:else}
      
        <p>Total Episodes: {data.episodes.length}</p>

        
      
    

  <table>

    <thead>
      <tr>
        <th>Episode ID</th>
        <th>Created Date</th>
        <th>Access Code</th>
        <th>Answers</th>
      </tr>
    </thead>
    <tbody>

  {#each data.episodes as episode}
    <tr>
      <td><a href="/episode/{episode.id}" target="_blank" rel="external">{episode.id}</a></td>
      <td>{new Date(episode.createdDate).toLocaleString()}</td>
      <td>{episode.studentName}</td>
      <td>
        {#each Object.entries(parseEpisodeAnswers(episode.answers)) as [question, answer]}
          <p><i style="opacity: 0.5;">{question}</i> {answer}</p>
        {/each}
      </td>
    </tr>
  {/each}
  </tbody>
  </table>


    {/if}

    <hr style="margin: 3em;">
    <h2>Delete Track and Episodes</h2>

    <button class="button small danger" on:click={() => showDelForm = !showDelForm}>Delete Track and Episodes {showDelForm ? '—' : '+'}</button>

    {#if showDelForm}
      <form on:submit|preventDefault={deleteTrack} class="delete-track-form">
        <p>Are you sure you want to delete this track and all associated episodes?</p>
        <button type="submit" class="button small danger">Delete Track</button>
      </form>
    {/if}
    

</div>


</main>

<Footer />
