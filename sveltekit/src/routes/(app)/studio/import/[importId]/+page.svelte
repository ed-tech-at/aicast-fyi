<script lang="ts">
    import { onMount, untrack } from 'svelte';
    import Footer from '#lib/Footer.svelte';

    let { data } = $props();

    interface LogEntry { at: string; kind: string; message: string; detail?: any }
    interface Question { id: string; text: string; options: string[] }

    // initial value only, afterwards updated by polling
    let imp = $state<any>(untrack(() => data.imp));
    let running = $state(true);
    let answers = $state<Record<string, string>>({});
    let message = $state('');
    let busy = $state(false);

    const ACTIVE = ['converting', 'analysing', 'building'];
    const steps = [
        { status: 'converting', label: 'Konvertieren' },
        { status: 'analysing', label: 'Analysieren' },
        { status: 'awaiting_answers', label: 'Rückfragen' },
        { status: 'building', label: 'Aufbauen & Testen' },
        { status: 'done', label: 'Fertig' }
    ];

    const questions = $derived<Question[]>(imp.questions ?? []);
    const log = $derived<LogEntry[]>(imp.agentLog ?? []);
    const stepIndex = $derived(steps.findIndex((s) => s.status === imp.status));
    // a server restart leaves a row in an active status without a running task
    const stalled = $derived(ACTIVE.includes(imp.status) && !running);

    async function post(body: object) {
        const res = await fetch(`/studio/import/${imp.id}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });
        return res.json();
    }

    async function refresh() {
        const result = await post({ action: 'status' });
        if (result.success) {
            imp = result.imp;
            running = result.imp.running;
        }
    }

    onMount(() => {
        refresh();
        const timer = setInterval(() => {
            if (ACTIVE.includes(imp.status)) refresh();
        }, 2500);
        return () => clearInterval(timer);
    });

    async function submitAnswers() {
        busy = true;
        const result = await post({ action: 'answer', answers });
        busy = false;
        if (result.success) {
            imp = { ...imp, status: 'building', agentLog: [] };
            running = true;
        } else {
            message = `Fehler: ${result.error}`;
        }
    }

    async function retry() {
        message = '';
        const result = await post({ action: 'retry' });
        if (result.success) {
            await refresh();
        } else {
            message = `Fehler: ${result.error}`;
        }
    }

    async function remove() {
        if (!confirm('Import löschen? Ein bereits erstellter Track bleibt erhalten.')) return;
        const result = await post({ action: 'delete' });
        if (result.success) window.location.href = '/studio/import';
        else message = `Fehler: ${result.error}`;
    }
</script>

<main>
    <p><a href="/studio/import">← Imports</a> · <a href="/studio">Studio</a></p>

    <h1>{imp.analysis?.title ?? imp.fileName}</h1>

    <ol class="steps">
        {#each steps as step, i}
            <li class:current={i === stepIndex} class:past={stepIndex > i}>{step.label}</li>
        {/each}
    </ol>

    {#if imp.status === 'error' || stalled}
        <div class="segment">
            <p><strong>{imp.status === 'error' ? 'Fehler:' : 'Der Vorgang wurde unterbrochen.'}</strong> {imp.error ?? ''}</p>
            <button onclick={retry}>Erneut versuchen</button>
        </div>
    {:else if imp.status === 'converting'}
        <p>Das Material wird mit Docling in Text umgewandelt …</p>
    {:else if imp.status === 'analysing'}
        <p>Das Material wird analysiert …</p>
    {/if}

    {#if imp.analysis}
        <details open={imp.status === 'awaiting_answers'}>
            <summary><strong>Analyse</strong></summary>
            <p>{imp.analysis.summary}</p>
            <p><em>Zielgruppe:</em> {imp.analysis.audience}</p>
            <p><em>Kernkonzepte:</em> {imp.analysis.keyConcepts?.join(', ')}</p>
            <p><em>Gut als Audio geeignet:</em></p>
            <ul>{#each imp.analysis.suitable ?? [] as s}<li>{s}</li>{/each}</ul>
            {#if imp.analysis.unsuitable?.length}
                <p><em>Weniger geeignet:</em></p>
                <ul>{#each imp.analysis.unsuitable as s}<li>{s}</li>{/each}</ul>
            {/if}
            <p><em>Vorgeschlagene Struktur:</em></p>
            <ol>
                {#each imp.analysis.outline ?? [] as o}
                    <li>{o.type === 'dynamic' ? '🎯 personalisiert' : '📄 fix'} – {o.purpose}{o.note ? `: ${o.note}` : ''}</li>
                {/each}
            </ol>
        </details>
    {/if}

    {#if imp.status === 'awaiting_answers'}
        <h2>Rückfragen</h2>
        {#each questions as q}
            <div class="segment">
                <label for={q.id}>{q.text}</label>
                {#if q.options.length > 0}
                    <div>
                        {#each q.options as option}
                            <label><input type="radio" name={q.id} value={option} bind:group={answers[q.id]} /> {option}</label>
                        {/each}
                    </div>
                {/if}
                <textarea id={q.id} rows="2" bind:value={answers[q.id]} placeholder="Eigene Antwort …"></textarea>
            </div>
        {/each}
        <button onclick={submitAnswers} disabled={busy}>AIcast erstellen</button>
    {/if}

    {#if log.length > 0}
        <h2>Agent</h2>
        <ul class="agent-log">
            {#each log as entry}
                <li class={entry.kind}>
                    {entry.message}
                    {#if entry.kind === 'test' && entry.detail?.results}
                        <details>
                            <summary>Testausgaben</summary>
                            {#each entry.detail.results as r}
                                <p><em>Antwort:</em> {r.answer}</p>
                                <p class="developer-prompt">{r.output}</p>
                                {#if r.issues.length}<p><em>Hinweise:</em> {r.issues.join('; ')}</p>{/if}
                            {/each}
                        </details>
                    {/if}
                    {#if entry.detail?.warnings?.length}<small> – {entry.detail.warnings.join('; ')}</small>{/if}
                </li>
            {/each}
        </ul>
    {/if}

    {#if imp.status === 'done' && imp.trackId}
        <p><a class="button" href={`/studio/${imp.trackId}`}>Track im Editor öffnen</a></p>
    {/if}

    <p>{message}</p>
    {#if !ACTIVE.includes(imp.status) || stalled}
        <span class="button tiny" role="button" tabindex="0" onclick={remove} onkeydown={(e) => e.key === 'Enter' && remove()}>Import löschen</span>
    {/if}
</main>

<Footer />

<style>
    .steps {
        display: flex;
        flex-wrap: wrap;
        gap: 0.5rem;
        list-style: none;
        padding: 0;
    }
    .steps li {
        opacity: 0.5;
    }
    .steps li.past {
        opacity: 0.8;
    }
    .steps li.current {
        opacity: 1;
        font-weight: bold;
    }
    .agent-log li.test {
        list-style: '🧪 ';
    }
    .agent-log li.warning {
        list-style: '⚠️ ';
    }
    .agent-log li.done {
        list-style: '✅ ';
        font-weight: bold;
    }
</style>
