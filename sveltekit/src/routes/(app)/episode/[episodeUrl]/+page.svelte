<script lang="ts">
  import Footer from '$lib/Footer.svelte';
import { onMount } from 'svelte';
  


  type OerSourceSnapshot = {
    title: string;
    creators: string;
    sourceUrl: string;
    doi: string | null;
    licenceId: string;
    licenceUrl: string;
    adaptationNote: string | null;
    passages: { id: string; label: string; pageNumber: number | null }[];
  };

  type EpisodeSegment = { fileName: string; text: string; type: string; itemId?: string };
  type EpisodeTrack = { title: string | null; desc: string | null; email: string; URL: string | null };

  export let data: { track: EpisodeTrack; episodeUrl: string; episodeTitle: string | null; abuseMail: string; episodeData: EpisodeSegment[]; oerSources: OerSourceSnapshot[]; canAddPersonalAudio: boolean; availableEpisodes: Array<{ id: string; title: string | null; createdDate: string }> };

  let personalAudioDialog: HTMLDialogElement;
  let personalAudioFileInput: HTMLInputElement;
  let personalAudioFile: File | null = null;
  let personalAudioMessage = '';
  let isPersonalAudioDragging = false;
  let isSavingPersonalAudio = false;
  let selectedSourceEpisodeId = '';

  console.log('Episode data:', data);


  function playAudioAt(index: number) {
    if (!audioPlayer || index < 0 || index >= audioPlaylist.length) return;
    currentAudioIndex = index;
    audioPlayer.src = `/api/audio/${audioPlaylist[index]}`;
    audioPlayer.load();
    void audioPlayer.play().catch((error: unknown) => console.error('Audio playback failed:', error));
  }

  function startPlaylist() {
    playAudioAt(0);
  }

  function handleAudioEnd() {
    if (currentAudioIndex + 1 < audioPlaylist.length) playAudioAt(currentAudioIndex + 1);
  }

  function playPreviousAudio() {
    if (currentAudioIndex > 0) playAudioAt(currentAudioIndex - 1);
    else if (audioPlayer) audioPlayer.currentTime = 0;
  }

  function playNextAudio() {
    if (currentAudioIndex + 1 < audioPlaylist.length) playAudioAt(currentAudioIndex + 1);
  }

  function playAudioNumber(index: number) {
    playAudioAt(index);
  }

  function choosePersonalAudio(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    personalAudioFile = input.files?.[0] ?? null;
  }

  function dropPersonalAudio(event: DragEvent) {
    event.preventDefault();
    isPersonalAudioDragging = false;
    personalAudioFile = event.dataTransfer?.files[0] ?? null;
    if (personalAudioFileInput && personalAudioFile) {
      const transfer = new DataTransfer();
      transfer.items.add(personalAudioFile);
      personalAudioFileInput.files = transfer.files;
    }
  }

  async function addPersonalAudio(event: Event) {
    event.preventDefault();
    if (!personalAudioFile) {
      personalAudioMessage = 'Choose or drop an audio file first.';
      return;
    }

    isSavingPersonalAudio = true;
    personalAudioMessage = 'Adding audio to your Episode…';
    const formData = new FormData();
    formData.set('episodeId', data.episodeUrl);
    formData.set('file', personalAudioFile, personalAudioFile.name);
    try {
      const response = await fetch('/api/episode-audio', { method: 'POST', body: formData });
      const result = await response.json();
      if (!response.ok || !result.success) {
        personalAudioMessage = result.error || 'Audio could not be added.';
        return;
      }
      data.episodeData = [...data.episodeData, result.item as EpisodeSegment];
      audioPlaylist = data.episodeData.map((item) => item.fileName);
      personalAudioFile = null;
      if (personalAudioFileInput) personalAudioFileInput.value = '';
      personalAudioMessage = 'Audio added to your Episode. The shared Track was not changed.';
    } catch {
      personalAudioMessage = 'Audio could not be added. Check your connection and try again.';
    } finally {
      isSavingPersonalAudio = false;
    }
  }

  async function addEpisodeClips() {
    if (!selectedSourceEpisodeId) {
      personalAudioMessage = 'Select one of your previous Episodes first.';
      return;
    }
    isSavingPersonalAudio = true;
    personalAudioMessage = 'Adding your previous Episode audio…';
    try {
      const response = await fetch('/api/episode-audio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ episodeId: data.episodeUrl, sourceEpisodeId: selectedSourceEpisodeId }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        personalAudioMessage = result.error || 'Episode audio could not be added.';
        return;
      }
      data.episodeData = [...data.episodeData, ...(result.items as EpisodeSegment[])];
      audioPlaylist = data.episodeData.map((item) => item.fileName);
      selectedSourceEpisodeId = '';
      personalAudioMessage = 'Audio from your previous Episode was added. The shared Track was not changed.';
    } catch {
      personalAudioMessage = 'Episode audio could not be added. Check your connection and try again.';
    } finally {
      isSavingPersonalAudio = false;
    }
  }

  async function removePersonalAudio(itemId: string) {
    const response = await fetch('/api/episode-audio', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ episodeId: data.episodeUrl, itemId }),
    });
    const result = await response.json();
    if (response.ok && result.success) {
      data.episodeData = data.episodeData.filter((item) => item.itemId !== itemId);
      audioPlaylist = data.episodeData.map((item) => item.fileName);
      if (currentAudioIndex >= audioPlaylist.length) currentAudioIndex = Math.max(0, audioPlaylist.length - 1);
    }
  }

  function backToTrack() {
    const trackPath = `/track/${encodeURIComponent(data.track.email)}/${encodeURIComponent(data.track.URL ?? '')}`;
    const previousUrl = document.referrer;
    if (previousUrl) {
      try {
        const previous = new URL(previousUrl);
        if (previous.origin === window.location.origin && previous.pathname.startsWith('/track/')) {
          window.history.back();
          return;
        }
      } catch {
        // Fall back to the public Track URL below.
      }
    }
    window.location.assign(trackPath);
  }

  let audioPlaylist: string[] = []; // Store audio filenames
  let currentAudioIndex = 0;
  let audioPlayer : HTMLAudioElement;

  onMount(() => {
    audioPlaylist = data.episodeData.map((episode) => episode.fileName);
    if (audioPlaylist.length > 0) {
      audioPlayer.src = `/api/audio/${audioPlaylist[currentAudioIndex]}`;
      audioPlayer.load();
    }
    
    console.log('Audio playlist:', audioPlaylist);
  });


</script>

<!-- <div class="bg-loop-circles"> -->
<main>
  <h1>{data.episodeTitle || 'Personalized aicast Episode'}</h1>
  <p>Episode ID: <code>{data.episodeUrl}</code></p>
  <h2>Track: <b>{data.track.title}</b></h2>
  <p>{data.track.desc}</p>

  <p>Link to this episode: <a class="jetbrains-mono" href={`https://aicast.fyi/episode/${data.episodeUrl}`}>{`https://aicast.fyi/episode/${data.episodeUrl}`}</a></p>
  <p>
    <a class="button" href={`/track/${encodeURIComponent(data.track.email)}/${encodeURIComponent(data.track.URL ?? '')}`} on:click|preventDefault={backToTrack}>
      Back to Track / Create another episode
    </a>
  </p>

  <div>
    <h2>Audio</h2>
    {#if data.canAddPersonalAudio}
      <button type="button" on:click={() => personalAudioDialog.showModal()}>+ Add audio to my Episode</button>
    {/if}
    <button on:click={startPlaylist} class="play">&#9658; Play All</button>
    <button type="button" on:click={playPreviousAudio} disabled={currentAudioIndex === 0 || audioPlaylist.length === 0}>Previous segment</button>
    <button type="button" on:click={playNextAudio} disabled={currentAudioIndex >= audioPlaylist.length - 1 || audioPlaylist.length === 0}>Next segment</button>
    <audio bind:this={audioPlayer} on:ended={handleAudioEnd} controls></audio>
    
  </div>

  <!-- {#if data.episodeData.length} -->
    <div class="episode-data">
      {#each data.episodeData as episode, index}

        <p class="segments segment-{episode.type} number-{index}">{episode.text} <button type="button" class="button tiny btn-green" on:click={() => playAudioNumber(index)} aria-label={`Play segment ${index + 1}`}>&#9658;</button>
          {#if episode.itemId}<button type="button" on:click={() => removePersonalAudio(episode.itemId!)}>Remove</button>{/if}
        </p>

      {/each}

    {#if data.oerSources.length > 0}
      <section class="episode-sources">
        <h2>Sources and licences</h2>
        <p>This episode contains translated and adapted material from the following Open Educational Resources.</p>
        {#each data.oerSources as source}
          <article>
            <h3>{source.title}</h3>
            <p>By {source.creators}</p>
            <p>
              <a href={source.sourceUrl} target="_blank" rel="external">Original source</a>
              · <a href={source.licenceUrl} target="_blank" rel="external">{source.licenceId}</a>
            </p>
            {#if source.adaptationNote}<p>{source.adaptationNote}</p>{/if}
            <p>Passages used:</p>
            <ul>
              {#each source.passages as passage}
                <li>{passage.label}{passage.pageNumber ? ` (PDF page ${passage.pageNumber})` : ''}</li>
              {/each}
            </ul>
          </article>
        {/each}
      </section>
    {/if}
    </div>
      

  <!-- {/if} -->

  <div style="margin-top: 5rem;">
    <p><i>Want to create your own episode? <a href="/track/{data.track.email}/{data.track.URL}">Go to track page</a></i></p>
  </div>

  {#if data.canAddPersonalAudio}
    <dialog bind:this={personalAudioDialog} aria-labelledby="personal-audio-title">
      <h2 id="personal-audio-title">Add audio to your Episode</h2>
      <p>This audio belongs to your Episode and does not change the lecturer’s shared Track.</p>
      <section>
        <label for="student-source-episode">Add audio from one of your previous Episodes</label>
        <select id="student-source-episode" bind:value={selectedSourceEpisodeId}>
          <option value="">Select an Episode</option>
          {#each data.availableEpisodes as sourceEpisode}
            <option value={sourceEpisode.id}>{sourceEpisode.title || `Episode ${sourceEpisode.id.slice(0, 8)}`}</option>
          {/each}
        </select>
        <button type="button" on:click={addEpisodeClips} disabled={isSavingPersonalAudio || !selectedSourceEpisodeId}>Add Episode audio</button>
      </section>
      <hr />
      <h3>Or upload an audio file</h3>
      <form on:submit={addPersonalAudio}>
        <div
          class:dragging={isPersonalAudioDragging}
          class="personal-audio-dropzone"
          role="button"
          tabindex="0"
          on:dragover={(event) => { event.preventDefault(); isPersonalAudioDragging = true; }}
          on:dragleave={() => isPersonalAudioDragging = false}
          on:drop={dropPersonalAudio}
          on:keydown={(event) => { if (event.key === 'Enter' || event.key === ' ') personalAudioFileInput?.click(); }}
          on:click={() => personalAudioFileInput?.click()}
        >
          <p>Drop an audio file here or choose a file</p>
          <input bind:this={personalAudioFileInput} type="file" accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.webm" on:change={choosePersonalAudio} />
          {#if personalAudioFile}<p>{personalAudioFile.name}</p>{/if}
        </div>
        <button type="submit" disabled={isSavingPersonalAudio || !personalAudioFile}>Add to my Episode</button>
      </form>
      {#if personalAudioMessage}<p aria-live="polite">{personalAudioMessage}</p>{/if}
      <button type="button" on:click={() => personalAudioDialog.close()}>Close</button>
    </dialog>
  {/if}

</main>


<Footer abuseMail={data.abuseMail} abuseSubject="Abuse at aicast.fyi/episode/{data.episodeUrl}" />
<!-- </div> -->

<style>
  dialog {
    width: min(38rem, calc(100vw - 2rem));
    max-height: calc(100vh - 2rem);
    overflow: auto;
    border: 0;
    border-radius: 0.8rem;
    padding: 1.5rem;
    box-shadow: 0 1rem 3rem #0004;
  }

  dialog::backdrop {
    background: #21152b99;
  }

  dialog form {
    display: grid;
    gap: 0.8rem;
  }

  dialog section {
    display: grid;
    gap: 0.8rem;
  }

  .personal-audio-dropzone {
    display: grid;
    justify-items: center;
    gap: 0.5rem;
    margin: 0.75rem 0;
    padding: 1.5rem;
    border: 2px dashed #8a58bd;
    border-radius: 0.6rem;
    cursor: pointer;
    text-align: center;
  }

  .personal-audio-dropzone.dragging {
    background: #f0e5fb;
  }
</style>
