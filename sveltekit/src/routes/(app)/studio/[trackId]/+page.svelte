<script lang="ts">
  import SegmentRender from './SegmentRender.svelte';
import type { Voice, ApiKey, Episode, OerSource, OerPassage, Audio } from '@prisma/client';
import type { JwtUserPayload } from '$lib/server/jwt.ts';

import Footer from '$lib/Footer.svelte';

  
  import type { Track, Segment } from '@prisma/client';

  type ApiKeyWithVoices = ApiKey & { voices: Voice[] };
  type OerSourceWithPassages = OerSource & { passages: OerPassage[] };
  type SegmentWithOerPassages = Segment & { oerPassages: OerPassage[]; audio: Audio | null };

  export let data: { user: JwtUserPayload; trackId: string; track: Track; segments: SegmentWithOerPassages[]; apiKeys: ApiKeyWithVoices[]; voices: Voice[], episodes: Episode[]; oerSources: OerSourceWithPassages[] };

  let oerMessage = '';
  let selectedOerFile: File | null = null;
  let oerFileInput: HTMLInputElement;
  let oerUploadTitle = '';
  let isOerDragging = false;
  let isUploadingOer = false;

  let audioDialog: HTMLDialogElement;
  let audioMessage = '';
  let audioPlaylistMessage = '';
  let selectedAudioFile: File | null = null;
  let audioFileInput: HTMLInputElement;
  let isAudioDragging = false;
  let isAddingAudio = false;
  let selectedEpisodeId = '';
  let audioSourceId = '';
  let appendSourceType: 'episode' | 'upload' = 'episode';

  function chooseAudioFile(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    selectedAudioFile = input.files?.[0] ?? null;
  }

  function dropAudioFile(event: DragEvent) {
    event.preventDefault();
    isAudioDragging = false;
    selectedAudioFile = event.dataTransfer?.files[0] ?? null;
    if (audioFileInput && selectedAudioFile) {
      const transfer = new DataTransfer();
      transfer.items.add(selectedAudioFile);
      audioFileInput.files = transfer.files;
    }
  }

  function clearAudioFile() {
    selectedAudioFile = null;
    if (audioFileInput) audioFileInput.value = '';
  }

  function closeAudioDialog() {
    audioDialog?.close();
    audioMessage = '';
    clearAudioFile();
    selectedEpisodeId = '';
    audioSourceId = '';
    appendSourceType = 'episode';
  }

  function getAudioUrl(filename: string): string {
    return `/api/audio/${filename.split('/').map(encodeURIComponent).join('/')}`;
  }

  async function decodeAudio(source: Blob | string, context: AudioContext): Promise<AudioBuffer> {
    const response = typeof source === 'string' ? await fetch(getAudioUrl(source)) : null;
    if (response && !response.ok) throw new Error('An audio file could not be loaded.');
    const bytes = response ? await response.arrayBuffer() : await (source as Blob).arrayBuffer();
    return context.decodeAudioData(bytes.slice(0));
  }

  function encodeWav(buffer: AudioBuffer): Blob {
    const channels = Math.min(buffer.numberOfChannels, 2);
    const bytesPerSample = 2;
    const dataLength = buffer.length * channels * bytesPerSample;
    const wav = new ArrayBuffer(44 + dataLength);
    const view = new DataView(wav);
    const writeText = (offset: number, value: string) => {
      for (let index = 0; index < value.length; index += 1) view.setUint8(offset + index, value.charCodeAt(index));
    };
    writeText(0, 'RIFF');
    view.setUint32(4, 36 + dataLength, true);
    writeText(8, 'WAVE');
    writeText(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, channels, true);
    view.setUint32(24, buffer.sampleRate, true);
    view.setUint32(28, buffer.sampleRate * channels * bytesPerSample, true);
    view.setUint16(32, channels * bytesPerSample, true);
    view.setUint16(34, 16, true);
    writeText(36, 'data');
    view.setUint32(40, dataLength, true);
    let offset = 44;
    for (let frame = 0; frame < buffer.length; frame += 1) {
      for (let channel = 0; channel < channels; channel += 1) {
        const sample = Math.max(-1, Math.min(1, buffer.getChannelData(channel)[frame]));
        view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
        offset += bytesPerSample;
      }
    }
    return new Blob([wav], { type: 'audio/wav' });
  }

  async function combineAudio(sources: Array<Blob | string>): Promise<{ file: Blob; duration: number }> {
    const audioContext = new AudioContext();
    try {
      const clips = await Promise.all(sources.map((source) => decodeAudio(source, audioContext)));
      const duration = clips.reduce((sum, clip) => sum + clip.duration, 0);
      const sampleRate = 44100;
      const offlineContext = new OfflineAudioContext(2, Math.ceil(duration * sampleRate), sampleRate);
      let startAt = 0;
      for (const clip of clips) {
        const source = offlineContext.createBufferSource();
        source.buffer = clip;
        source.connect(offlineContext.destination);
        source.start(startAt);
        startAt += clip.duration;
      }
      return { file: encodeWav(await offlineContext.startRendering()), duration };
    } finally {
      await audioContext.close();
    }
  }

  async function composeAudioVersion(event: Event) {
    event.preventDefault();
    if (!audioSourceId) {
      audioMessage = 'Choose the Track or an existing version to extend.';
      return;
    }
    if (appendSourceType === 'episode' && !selectedEpisodeId) {
      audioMessage = 'Choose an Episode to append.';
      return;
    }
    if (appendSourceType === 'upload' && !selectedAudioFile) {
      audioMessage = 'Choose or drop an audio file to append.';
      return;
    }
    if (audioSourceId === 'track' && audioPlaylist.length === 0) {
      audioMessage = 'The Track has no playable audio yet.';
      return;
    }

    isAddingAudio = true;
    try {
      audioMessage = 'Preparing the combined audio…';
      const baseAudioFiles = audioSourceId === 'track'
        ? audioPlaylist.slice()
        : [(() => {
            const base = visibleAudioSegments.find((segment) => segment.audioId === audioSourceId)?.audio;
            if (!base?.folder) throw new Error('Choose an existing audio version to extend.');
            return `${base.folder}/${base.fileName || `${base.id}.mp3`}`;
          })()];

      let appendedSources: Array<Blob | string>;
      let episodeId = '';
      if (appendSourceType === 'episode') {
        episodeId = selectedEpisodeId;
        const response = await fetch(`/studio/${data.trackId}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'getEpisodeAudioFiles', episodeId })
        });
        const result = await response.json();
        if (!response.ok || !result.success || !Array.isArray(result.files) || result.files.length === 0) {
          throw new Error(result.error || 'The selected Episode has no playable audio.');
        }
        appendedSources = result.files.map((item: { filename: string }) => item.filename);
      } else {
        appendedSources = [selectedAudioFile as File];
      }

      const combined = await combineAudio([...baseAudioFiles, ...appendedSources]);
      if (combined.file.size > 50 * 1024 * 1024) {
        throw new Error('The combined audio exceeds the 50 MB upload limit.');
      }
      const formData = new FormData();
      formData.set('file', combined.file, 'combined-track-audio.wav');
      formData.set('baseAudioId', audioSourceId === 'track' ? '' : audioSourceId);
      if (episodeId) formData.set('episodeId', episodeId);
      if (appendSourceType === 'upload' && selectedAudioFile) {
        formData.set('appendName', selectedAudioFile.name.replace(/\.[^.]+$/, ''));
      }
      const response = await fetch(`/studio/${data.trackId}/audio-upload`, { method: 'POST', body: formData });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error || 'The combined audio could not be saved.');
      data.segments = result.segments;
      audioMessage = `Combined version created · ${Math.round(combined.duration)} seconds. The source audio remains unchanged.`;
      clearAudioFile();
      selectedEpisodeId = '';
      audioSourceId = '';
    } catch (caught) {
      audioMessage = caught instanceof Error ? caught.message : 'The combined audio could not be created.';
    } finally {
      isAddingAudio = false;
    }
  }

  async function deleteAudioVersion(segmentId: string) {
    audioPlaylistMessage = 'Removing this audio version…';
    try {
      const response = await fetch(`/studio/${data.trackId}/audio-upload`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ segmentId })
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        audioPlaylistMessage = result.error || `The audio version could not be removed (HTTP ${response.status}).`;
        return;
      }
      data.segments = result.segments;
      audioPlaylistMessage = 'Audio version removed. The source audio remains unchanged.';
    } catch (caught) {
      audioPlaylistMessage = caught instanceof Error
        ? `The audio version could not be removed: ${caught.message}`
        : 'The audio version could not be removed. Check your connection and try again.';
    }
  }

  function chooseOerFile(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    selectedOerFile = input.files?.[0] ?? null;
    if (selectedOerFile && !oerUploadTitle) {
      oerUploadTitle = selectedOerFile.name.replace(/\.[^.]+$/, '');
    }
  }

  function dropOerFile(event: DragEvent) {
    event.preventDefault();
    isOerDragging = false;
    selectedOerFile = event.dataTransfer?.files[0] ?? null;
    if (selectedOerFile && !oerUploadTitle) {
      oerUploadTitle = selectedOerFile.name.replace(/\.[^.]+$/, '');
    }
  }

  function clearOerFile() {
    selectedOerFile = null;
    if (oerFileInput) oerFileInput.value = '';
  }

  function formatFileSize(bytes: number): string {
    return bytes < 1024 * 1024
      ? `${(bytes / 1024).toFixed(0)} KB`
      : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  function audioLabel(audio: Audio | null, fallback: string): string {
    const label = audio?.text?.trim() || audio?.fileName || fallback;
    return label.length > 72 ? `${label.slice(0, 69).trimEnd()}…` : label;
  }

  async function uploadOerFile(event: Event) {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    if (!selectedOerFile) {
      oerMessage = 'Choose or drop a source file first.';
      return;
    }

    isUploadingOer = true;
    oerMessage = 'Uploading and extracting source passages…';
    const formData = new FormData(form);
    formData.set('file', selectedOerFile, selectedOerFile.name);

    try {
      const response = await fetch(`/studio/${data.trackId}/oer-upload`, {
        method: 'POST',
        body: formData
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        oerMessage = result.error || 'The source could not be uploaded.';
        return;
      }

      data.oerSources = result.oerSources;
      oerMessage = `Source imported. ${result.passageCount} passages are ready to review.`;
      form.reset();
      clearOerFile();
      oerUploadTitle = '';
    } catch {
      oerMessage = 'The upload could not be completed. Check your connection and try again.';
    } finally {
      isUploadingOer = false;
    }
  }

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
  $: visibleAudioSegments = data.segments.filter((segment) => segment.type === 'audio' && Boolean(segment.audio?.folder));

    // Use an object to store audio in the correct order
  let audioMap: Record<number, string> = {};

    // When audio is loaded, store it in the correct order
  function onAudioLoaded(position: number, filename: string) {
    if (data.segments.find((segment) => segment.position === position)?.type === 'audio') {
      delete audioMap[position];
      return;
    }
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

  function playAudioFile(filename: string) {
    audioPlayer.src = `/api/audio/${filename}`;
    audioPlayer.load();
    void audioPlayer.play().catch((error: unknown) => console.error('Audio playback failed:', error));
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

      <details class="oer-upload-panel" open>
        <summary>Import a source file</summary>
        <p>Drop a file here or choose it from your device. One file can be imported per source.</p>
        <p class="upload-note">Text and subtitle files are processed locally. PDF, Office, HTML, and image files are processed by the configured TU Graz Docling service.</p>
        <p class="upload-note">The file contents are extracted into passages; the original file is not stored. Check the source and licence details yourself before importing: this tool does not verify whether a file is openly licensed.</p>
        {#if !data.apiKeys.some((key) => key.endpoint === 'docling' && key.key)}
          <p class="upload-note">Add a Docling (TU Graz) key in <a href="/studio">Studio</a> to import PDF, Office, HTML, and image files. Text and subtitle files work without it.</p>
        {/if}

        <form class="oer-upload-form" on:submit={uploadOerFile}>
          <div
            class="oer-dropzone"
            class:drag-active={isOerDragging}
            role="region"
            aria-label="OER file drop area"
            on:dragover|preventDefault={() => (isOerDragging = true)}
            on:dragleave={() => (isOerDragging = false)}
            on:drop={dropOerFile}
          >
            <p><strong>Drag and drop your source file here</strong></p>
            <label class="file-picker" for="oer-upload-file">Choose file from device</label>
            <input
              id="oer-upload-file"
              bind:this={oerFileInput}
              class="visually-hidden"
              type="file"
              accept=".pdf,.docx,.pptx,.xlsx,.html,.htm,.md,.markdown,.txt,.vtt,.srt,.png,.jpg,.jpeg"
              on:change={chooseOerFile}
            />
            {#if selectedOerFile}
              <div class="selected-file-row">
                <p class="selected-file">{selectedOerFile.name} · {formatFileSize(selectedOerFile.size)}</p>
                <button
                  class="remove-file"
                  type="button"
                  aria-label={`Remove ${selectedOerFile.name}`}
                  title="Remove selected file"
                  on:click={clearOerFile}
                >×</button>
              </div>
            {:else}
              <p>PDF, DOCX, PPTX, XLSX, HTML, Markdown, text, subtitles, PNG, or JPEG · max. 50 MB</p>
            {/if}
          </div>

          <div class="oer-upload-fields">
            <label for="upload-source-title">Source title</label>
            <input id="upload-source-title" name="title" bind:value={oerUploadTitle} required />

            <label for="upload-source-creators">Creator(s)</label>
            <input id="upload-source-creators" name="creators" required />

            <label for="upload-source-url">Original source URL</label>
            <input id="upload-source-url" name="sourceUrl" type="url" placeholder="https://…" required />

            <div class="oer-grid">
              <div>
                <label for="upload-source-licence">Licence identifier</label>
                <input id="upload-source-licence" name="licenceId" placeholder="CC BY 4.0" required />
              </div>
              <div>
                <label for="upload-source-licence-url">Licence URL</label>
                <input id="upload-source-licence-url" name="licenceUrl" type="url" placeholder="https://creativecommons.org/licenses/…" required />
              </div>
              <div>
                <label for="upload-source-language">Language</label>
                <input id="upload-source-language" name="language" value="de" />
              </div>
              <div>
                <label for="upload-source-doi">DOI (optional)</label>
                <input id="upload-source-doi" name="doi" />
              </div>
            </div>

            <label for="upload-source-adaptation">Adaptation note (optional)</label>
            <textarea id="upload-source-adaptation" name="adaptationNote" placeholder="For example: passages selected and adapted for a personalised educational podcast."></textarea>
          </div>

          <button type="submit" disabled={!selectedOerFile || isUploadingOer}>
            {isUploadingOer ? 'Uploading and extracting…' : 'Upload and extract passages'}
          </button>
        </form>
      </details>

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

      {#if oerMessage}<p aria-live="polite">{oerMessage}</p>{/if}
    </section>

    <hr />


  <div class="audio-playlist">
    <h3>Audio Playlist</h3>
    <div class="playlist-actions">
      <button on:click={startPlaylist} class="play">Play All</button>
      <button type="button" class="add-audio-icon" aria-label="Add audio" title="Add audio" on:click={() => audioDialog.showModal()}>+</button>
    </div>
    <audio bind:this={audioPlayer} on:ended={handleAudioEnd} controls></audio>

    {#if visibleAudioSegments.length > 0}
      <div class="audio-segment-list" aria-label="Audio segments in this Track">
        {#each visibleAudioSegments as segment, index (segment.id)}
          {@const filename = `${segment.audio!.folder}/${segment.audio!.fileName || `${segment.audio!.id}.mp3`}`}
          <div class="audio-segment-row">
            <span>{segment.audio?.text || `Audio version ${index + 1}`}</span>
            <div class="audio-row-actions">
              <button type="button" class="audio-row-play" on:click={() => playAudioFile(filename)}>Play</button>
              <button type="button" class="audio-row-delete" aria-label={`Delete ${segment.audio?.text || `audio version ${index + 1}`}`} on:click={() => deleteAudioVersion(segment.id)}>×</button>
            </div>
          </div>
        {/each}
      </div>
    {/if}
    {#if audioPlaylistMessage}<p class="audio-status" aria-live="polite">{audioPlaylistMessage}</p>{/if}

    <!-- 

    {#each audioPlaylist as audioFile}

      <div>{audioFile}</div>
    {/each} -->
  
  </div>

  <dialog bind:this={audioDialog} class="audio-dialog" aria-labelledby="audio-dialog-title">
    <div class="audio-dialog-header">
      <h2 id="audio-dialog-title">Add audio to this Track</h2>
      <button type="button" aria-label="Close" on:click={closeAudioDialog}>×</button>
    </div>

    <form on:submit={composeAudioVersion}>
      <label for="audio-version-source">Extend this audio</label>
      <select id="audio-version-source" bind:value={audioSourceId} required>
        <option value="">Select a starting audio</option>
        <option value="track">Current Track audio (Play All)</option>
        {#each visibleAudioSegments as segment, index (segment.id)}
          {#if segment.audio}<option value={segment.audio.id}>{audioLabel(segment.audio, `Audio version ${index + 1}`)}</option>{/if}
        {/each}
      </select>

      <label for="append-source-type">Append from</label>
      <select id="append-source-type" bind:value={appendSourceType}>
        <option value="episode">Generated Episode</option>
        <option value="upload">Audio file</option>
      </select>

      {#if appendSourceType === 'episode'}
        <label for="episode-audio-source">Episode</label>
        <select id="episode-audio-source" bind:value={selectedEpisodeId} required>
          <option value="">Select an Episode</option>
          {#each data.episodes as episode}
            <option value={episode.id}>{episode.title || `Episode ${episode.id.slice(0, 8)}`}</option>
          {/each}
        </select>
      {:else}
        <div
          class:dragging={isAudioDragging}
          class="audio-dropzone"
          role="button"
          tabindex="0"
          on:dragover={(event) => { event.preventDefault(); isAudioDragging = true; }}
          on:dragleave={() => isAudioDragging = false}
          on:drop={dropAudioFile}
          on:keydown={(event) => { if (event.key === 'Enter' || event.key === ' ') audioFileInput?.click(); }}
          on:click={() => audioFileInput?.click()}
        >
          <p>Drop an audio file here or choose a file to append</p>
          <input bind:this={audioFileInput} type="file" accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.webm" on:change={chooseAudioFile} />
          {#if selectedAudioFile}<p>{selectedAudioFile.name} · {formatFileSize(selectedAudioFile.size)}</p>{/if}
        </div>
      {/if}

      <button type="submit" disabled={isAddingAudio}>
        {isAddingAudio ? 'Creating combined version…' : 'Create combined version'}
      </button>
    </form>

    {#if audioMessage}<p aria-live="polite">{audioMessage}</p>{/if}
  </dialog>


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
        <th>Title</th>
        <th>Created Date</th>
        <th>Participant</th>
        <th>Answers</th>
      </tr>
    </thead>
    <tbody>

  {#each data.episodes as episode}
    <tr>
      <td><a href="/episode/{episode.id}" target="_blank" rel="external">{episode.id}</a></td>
      <td>{episode.title ?? 'Untitled episode'}</td>
      <td>{new Date(episode.createdDate).toLocaleString()}</td>
      <td>{episode.participantType === 'student_id'
        ? `Matriculation number: ${episode.participantIdentifier ?? episode.studentName ?? '—'}`
        : episode.participantType === 'student_email'
          ? `Email: ${episode.participantIdentifier ?? '—'}`
        : episode.participantType === 'guest_code'
          ? `Guest: ${episode.participantName ?? episode.participantIdentifier ?? '—'}`
          : `Legacy: ${episode.participantIdentifier ?? episode.studentName ?? '—'}`}</td>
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

<style>
  .oer-upload-panel {
    margin: 1.5rem 0;
    padding: 1rem;
    border: 1px solid #d7c6ec;
    border-radius: 0.6rem;
    background: #fcfaff;
  }

  .oer-upload-form,
  .oer-upload-fields {
    display: grid;
    gap: 0.65rem;
  }

  .oer-dropzone {
    display: grid;
    justify-items: center;
    gap: 0.35rem;
    margin: 1rem 0;
    padding: 2rem 1rem;
    border: 2px dashed #8a58bd;
    border-radius: 0.6rem;
    text-align: center;
    background: #fff;
  }

  .oer-dropzone.drag-active {
    border-color: #54208d;
    background: #f0e5fb;
  }

  .oer-dropzone p {
    margin: 0.2rem;
  }

  .file-picker {
    display: inline-block;
    padding: 0.5rem 0.9rem;
    border-radius: 0.35rem;
    color: #fff;
    background: #7136b8;
    cursor: pointer;
  }

  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }

  .selected-file {
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  .selected-file-row {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.6rem;
    max-width: 100%;
  }

  .remove-file {
    flex: 0 0 auto;
    width: 2rem;
    height: 2rem;
    padding: 0;
    border: 1px solid #8a58bd;
    border-radius: 50%;
    color: #54208d;
    background: #fff;
    font-size: 1.25rem;
    line-height: 1;
    cursor: pointer;
  }

  .upload-note {
    font-size: 0.9rem;
    opacity: 0.8;
  }

  .oer-upload-form button:disabled {
    cursor: not-allowed;
    opacity: 0.6;
  }

  .audio-dialog {
    width: min(42rem, calc(100vw - 2rem));
    max-height: calc(100vh - 2rem);
    overflow: auto;
    border: 0;
    border-radius: 0.8rem;
    padding: 1.5rem;
    box-shadow: 0 1rem 3rem #0004;
  }

  .playlist-actions {
    display: flex;
    align-items: center;
    gap: 0.6rem;
  }

  .add-audio-icon {
    display: inline-grid;
    place-items: center;
    width: 2.25rem;
    height: 2.25rem;
    padding: 0;
    border-radius: 50%;
    font-size: 1.5rem;
    line-height: 1;
  }

  .audio-segment-list {
    display: grid;
    gap: 0.4rem;
    width: 100%;
    min-width: 0;
    margin-top: 0.8rem;
  }

  .audio-segment-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.8rem;
    width: 100%;
    min-width: 0;
    box-sizing: border-box;
    padding: 0.5rem 0.75rem;
    border: 1px solid #d7c6ec;
    border-radius: 0.45rem;
    background: #fcfaff;
  }

  .audio-segment-row span {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .audio-row-actions {
    display: flex;
    flex: 0 0 auto;
    align-items: center;
    gap: 0.4rem;
  }

  .audio-row-play {
    width: auto;
    min-width: 4.5rem;
    padding: 0.45rem 0.85rem;
  }

  .audio-row-delete {
    width: 2rem;
    height: 2rem;
    padding: 0;
    border-radius: 50%;
    background: #fff;
    color: #842d38;
    border: 1px solid #d6a8ad;
    font-size: 1.2rem;
    line-height: 1;
  }

  .audio-status {
    margin: 0.5rem 0 0;
    color: #54208d;
    font-size: 0.95rem;
  }

  .audio-dialog::backdrop {
    background: #21152b99;
  }

  .audio-dialog-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
  }

  .audio-dialog-header h2 {
    margin: 0;
  }

  .audio-dialog form {
    display: grid;
    gap: 0.7rem;
  }

  .audio-dropzone {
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

  .audio-dropzone.dragging {
    background: #f0e5fb;
  }

  .audio-dropzone input {
    max-width: 100%;
  }
</style>
