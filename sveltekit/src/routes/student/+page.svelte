<script lang="ts">
  import Footer from '$lib/Footer.svelte';

  let trackLink = '';
  let errorMessage = '';

  function openTrack(event: Event) {
    event.preventDefault();
    errorMessage = '';

    try {
      const parsed = new URL(trackLink.trim(), window.location.origin);
      if (!/^\/track\/[^/]+\/[^/]+\/?$/.test(parsed.pathname)) {
        errorMessage = 'Enter the Track link shared by your lecturer.';
        return;
      }

      window.location.assign(parsed.pathname);
    } catch {
      errorMessage = 'Enter a valid Track link.';
    }
  }
</script>

<main class="student-entry-page">
  <a href="/">Back to role selection</a>
  <h1>Student / Guest access</h1>
  <p>Paste the Track link shared by your lecturer. On the Track page, choose Student ID or request a guest code.</p>

  <form on:submit|preventDefault={openTrack}>
    <label for="track-link">Track link</label>
    <input
      id="track-link"
      type="text"
      bind:value={trackLink}
      placeholder="https://aicast.fyi/track/…/…"
      autocomplete="url"
      required
    />
    {#if errorMessage}<p role="alert">{errorMessage}</p>{/if}
    <button class="button" type="submit">Open Track</button>
  </form>
</main>

<Footer />

<style>
  .student-entry-page {
    max-width: 42rem;
    margin: 0 auto;
  }

  .student-entry-page form {
    display: grid;
    gap: 0.8rem;
    margin-top: 2rem;
  }
</style>
