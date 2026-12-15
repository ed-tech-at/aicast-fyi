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

  type EpisodeSegment = { fileName: string; text: string; type: string };
  type EpisodeTrack = { title: string | null; desc: string | null; email: string; URL: string | null };

  export let data: { track: EpisodeTrack; episodeUrl: string; abuseMail: string; episodeData: EpisodeSegment[]; oerSources: OerSourceSnapshot[] };

  console.log('Episode data:', data);


  function startPlaylist() {
    if (audioPlaylist.length > 0) {
      currentAudioIndex = -1;
      playNextAudio();
    }
  }


  function handleAudioEnd() {
    playNextAudio();
  }

  function playAudioNumber(index: number) {
    currentAudioIndex = index - 1;
    playNextAudio();
  }

  function playNextAudio() {
    if (currentAudioIndex + 1 < audioPlaylist.length) {
      currentAudioIndex++;
      audioPlayer.src = `/api/audio/${audioPlaylist[currentAudioIndex]}`;
      audioPlayer.play();
      document.querySelector('.playing')?.classList.remove('playing');
      document.querySelector(`.number-${currentAudioIndex}`)?.classList.add('playing');
    }
  }

  let audioPlaylist: string[] = []; // Store audio filenames
  let currentAudioIndex = 0;
  let audioPlayer : HTMLAudioElement;

  onMount(() => {
    for (let i = 0; i < data.episodeData.length; i++) {
      audioPlaylist.push(data.episodeData[i].fileName);
    }
    audioPlayer.src = `/api/audio/${audioPlaylist[currentAudioIndex]}`;
    audioPlayer.load();
    
    console.log('Audio playlist:', audioPlaylist);
  });


</script>

<!-- <div class="bg-loop-circles"> -->
<main>
  <h1>Personalized aicast Episode</h1>
  <h2>Track: <b>{data.track.title}</b></h2>
  <p>{data.track.desc}</p>

  <p>Link to this episode: <a class="jetbrains-mono" href={`https://aicast.fyi/episode/${data.episodeUrl}`}>{`https://aicast.fyi/episode/${data.episodeUrl}`}</a></p>

  <div>
    <h2>Audio</h2>
    <button on:click={startPlaylist} class="play">&#9658; Play All</button>
    <audio bind:this={audioPlayer} on:ended={handleAudioEnd} controls></audio>
    
  </div>

  <!-- {#if data.episodeData.length} -->
    <div class="episode-data">
      {#each data.episodeData as episode, index}

        <p class="segments segment-{episode.type} number-{index}">{episode.text} <button type="button" class="button tiny btn-green" on:click={() => playAudioNumber(index)} aria-label={`Play segment ${index + 1}`}>&#9658;</button></p>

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

</main>


<Footer abuseMail={data.abuseMail} abuseSubject="Abuse at aicast.fyi/episode/{data.episodeUrl}" />
<!-- </div> -->
