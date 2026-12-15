<script lang="ts">
  import Footer from '$lib/Footer.svelte';
</script>

<main class="home">
  <header>
    <h1>aicast.fyi</h1>
    <img src="/logo/aicast_v1-anim.svg" alt="aicast.fyi" width="180" />
    <h2>Personalized Educational Podcasts</h2>
    <p>We combine instructor-defined content with AI personalization.</p>
  </header>

  <section class="access-options" aria-label="Choose your access type">
    <article>
      <h2>Student / Guest</h2>
      <p>Open a Track shared by your lecturer and continue with your Student ID or a generated guest code.</p>
      <a class="button" href="/student">Continue as Student / Guest</a>
    </article>

    <article>
      <h2>Teacher / Lecturer</h2>
      <p>Sign in to create Tracks, manage learning content, and review generated episodes.</p>
      <a class="button" href="/login">Teacher login</a>
      <p>New to aicast? <a href="/register">Register as a teacher</a>.</p>
    </article>
  </section>

  <p class="repository-link">This software is open source. Find the code on <a href="https://github.com/ed-tech-at/aicast-fyi" target="_blank" rel="noreferrer">GitHub</a>.</p>
</main>

<Footer />

<style>
  .home {
    max-width: 62rem;
    margin: 0 auto;
    text-align: center;
  }

  .access-options {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr));
    gap: 1.25rem;
    margin: 3rem 0;
    text-align: left;
  }

  .access-options article {
    padding: 1.5rem;
    border: 1px solid #d7c6ec;
    border-radius: 0.75rem;
    background: #fcfaff;
  }

  .repository-link {
    margin-top: 2rem;
  }
</style>
