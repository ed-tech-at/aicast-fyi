<script lang="ts">
    import Footer from '#lib/Footer.svelte';

    let { data } = $props();

    const openaiKeys = $derived(data.apiKeys.filter((k) => k.endpoint === 'openai'));
    const audioKeys = $derived(data.apiKeys.filter((k) => k.endpoint === 'elevenlabs'));

    let mode = $state<'file' | 'text'>('file');
    let file = $state<File | null>(null);
    let text = $state('');
    let apiKeyLLMId = $state<number | ''>('');
    let apiKeyAudioId = $state<number | ''>('');
    let message = $state('');
    let busy = $state(false);

    $effect.pre(() => {
        if (apiKeyLLMId === '' && openaiKeys[0]) apiKeyLLMId = openaiKeys[0].id;
        if (apiKeyAudioId === '' && audioKeys[0]) apiKeyAudioId = audioKeys[0].id;
    });

    const statusLabel: Record<string, string> = {
        converting: 'Konvertierung …',
        analysing: 'Analyse …',
        awaiting_answers: 'Wartet auf deine Antworten',
        building: 'Agent baut den AIcast …',
        done: 'Fertig',
        error: 'Fehler'
    };

    async function start() {
        message = '';
        if (mode === 'file' && !file) {
            message = 'Bitte eine Datei auswählen.';
            return;
        }
        if (mode === 'text' && !text.trim()) {
            message = 'Bitte Text einfügen.';
            return;
        }

        const form = new FormData();
        if (mode === 'file' && file) form.append('file', file);
        if (mode === 'text') form.append('text', text);
        form.append('apiKeyLLMId', String(apiKeyLLMId));
        form.append('apiKeyAudioId', String(apiKeyAudioId));

        busy = true;
        const res = await fetch('/studio/import', { method: 'POST', body: form });
        const result = await res.json();
        busy = false;

        if (result.success) {
            window.location.href = `/studio/import/${result.importId}`;
        } else {
            message = `Fehler: ${result.error}`;
        }
    }
</script>

<main>
    <p><a href="/studio">← Studio</a></p>

    <h1>AIcast aus OER erstellen</h1>
    <p>
        Lade Lernmaterial hoch (PDF, DOCX, PPTX, HTML, Untertitel VTT/SRT, Markdown, Text). Ein Agent analysiert das Material,
        stellt dir bis zu vier Rückfragen und baut daraus einen AIcast mit fixen und personalisierten Segmenten, den er auch testet.
        Danach kannst du alles im Editor anpassen.
    </p>

    <div>
        <label><input type="radio" bind:group={mode} value="file" /> Datei hochladen</label>
        <label><input type="radio" bind:group={mode} value="text" /> Text einfügen</label>
    </div>

    {#if mode === 'file'}
        <input
            type="file"
            accept=".pdf,.docx,.pptx,.xlsx,.html,.htm,.md,.markdown,.txt,.vtt,.srt,.png,.jpg,.jpeg"
            onchange={(e) => (file = e.currentTarget.files?.[0] ?? null)}
        />
        {#if !data.hasDocling}
            <p class="disabled">
                Für PDF, DOCX & Co. wird ein Docling-Key benötigt (im Studio unter API Keys mit Anbieter „Docling (TU Graz)“ anlegen).
                Text, Markdown und Untertitel funktionieren ohne.
            </p>
        {/if}
    {:else}
        <textarea bind:value={text} rows="12" placeholder="Material als Text oder Markdown einfügen …"></textarea>
    {/if}

    <label for="llmKey">OpenAI Key</label>
    <select id="llmKey" bind:value={apiKeyLLMId}>
        {#each openaiKeys as key}
            <option value={key.id}>{key.key}</option>
        {/each}
    </select>

    <label for="audioKey">ElevenLabs Key</label>
    <select id="audioKey" bind:value={apiKeyAudioId}>
        <option value="">–</option>
        {#each audioKeys as key}
            <option value={key.id}>{key.key}</option>
        {/each}
    </select>

    {#if openaiKeys.length === 0}
        <p>Bitte zuerst im <a href="/studio">Studio</a> einen OpenAI Key anlegen.</p>
    {:else}
        <button onclick={start} disabled={busy}>{busy ? 'Wird hochgeladen …' : 'Analyse starten'}</button>
    {/if}
    <p>{message}</p>

    {#if data.imports.length > 0}
        <h2>Bisherige Imports</h2>
        <ul>
            {#each data.imports as imp}
                <li>
                    <a href={`/studio/import/${imp.id}`}>{imp.fileName}</a>
                    – {statusLabel[imp.status] ?? imp.status}
                    ({new Date(imp.createdAt).toLocaleString()})
                    {#if imp.trackId}· <a href={`/studio/${imp.trackId}`}>Track öffnen</a>{/if}
                </li>
            {/each}
        </ul>
    {/if}
</main>

<Footer />
