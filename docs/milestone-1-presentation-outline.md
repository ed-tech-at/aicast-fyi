# Milestone 1 Presentation Outline

## 1. Thesis objective

My thesis examines how explicitly licensed Open Educational Resources can be transformed into personalised educational podcasts. I am extending the existing AIcast prototype rather than developing a new application from the beginning.

## 2. Starting point and first prototype test

I installed the application locally with PostgreSQL, Prisma, SvelteKit, OpenAI, and ElevenLabs. I created a Track with a fixed introduction and an AI segment, submitted different learner answers, and confirmed that the prototype can generate personalised text and audio.

## 3. Prototype review and security stabilisation — PR #5

I reviewed the existing Studio workflow and found that several operations did not consistently verify authentication and resource ownership. I added server-side ownership checks for Track and Segment operations, improved handling of nullable and untyped values in the central Studio workflow, and added automated ownership tests.

Main files changed:

- `.gitignore`
- `sveltekit/package.json`
- `sveltekit/package-lock.json`
- `sveltekit/src/lib/server/audio.ts`
- `sveltekit/src/lib/server/jwt.ts`
- `sveltekit/src/routes/(app)/studio/+page.server.ts`
- `sveltekit/src/routes/(app)/studio/+page.svelte`
- `sveltekit/src/routes/(app)/studio/+server.ts`
- `sveltekit/src/routes/(app)/studio/[trackId]/+page.server.ts`
- `sveltekit/src/routes/(app)/studio/[trackId]/+page.svelte`
- `sveltekit/src/routes/(app)/studio/[trackId]/+server.ts`
- `sveltekit/src/routes/(app)/studio/[trackId]/server.test.ts`

The remaining project-wide Svelte and TypeScript diagnostics are documented separately in issue #6.

## 4. Literature review

The initial literature review covers educational podcasts, personalisation, OER licensing and attribution, retrieval-augmented generation, groundedness, provenance, reproducibility, privacy, and evaluation criteria.

The main research gap is the lack of a reproducible workflow that combines licensed OER ingestion, passage-level grounding, learner personalisation, podcast generation, source traceability, and episode-level provenance.

## 5. OER-based personalised podcast extension — `oer-source-integration`

I added an end-to-end OER workflow to the prototype:

- OER source metadata and licence information can be stored in Studio.
- A source can be divided into labelled passages with original PDF page numbers.
- Selected passages can be linked to an AI segment.
- OpenAI receives a grounding instruction and only the selected passages as factual context.
- The text cache includes a hash of the source context.
- Generated text records retain links to the passages used.
- Each Episode stores an immutable snapshot of the source and passage metadata.
- The Episode page displays source, licence, adaptation, and passage information.

The first controlled source is the L3T chapter “Einführung. Das Themenfeld Lernen und Lehren mit Technologien” by Martin Ebner, Sandra Schön, and Walther Nagler, licensed under CC BY-SA 3.0 DE.

Main files changed:

- `sveltekit/prisma/schema.prisma`
- `sveltekit/prisma/migrations/20261201193000_oer_source_integration/migration.sql`
- `sveltekit/prisma/migrations/20261201231500_oer_relation_primary_keys/migration.sql`
- `sveltekit/src/lib/server/llm.ts`
- `sveltekit/src/routes/(app)/studio/[trackId]/+page.server.ts`
- `sveltekit/src/routes/(app)/studio/[trackId]/+page.svelte`
- `sveltekit/src/routes/(app)/studio/[trackId]/+server.ts`
- `sveltekit/src/routes/(app)/studio/[trackId]/SegmentRender.svelte`
- `sveltekit/src/routes/(app)/studio/[trackId]/server.test.ts`
- `sveltekit/src/routes/api/episode/+server.ts`
- `sveltekit/src/routes/(app)/episode/[episodeUrl]/+page.server.ts`
- `sveltekit/src/routes/(app)/episode/[episodeUrl]/+page.svelte`

## 6. Demonstration

1. Show the Track and its OER source metadata in Studio.
2. Show the three passages from PDF pages 3, 4, and 13.
3. Show that all three passages are selected for the AI segment.
4. Open the public Track page and enter a learner answer.
5. Generate and play the personalised Episode.
6. Show the source title, creators, DOI, licence, adaptation note, and used passages on the Episode page.
7. Explain that the Episode stores a source snapshot and the generated text stores passage links.

## 7. Validation results

- The local database migrations are applied and match the Prisma schema.
- All 7 automated tests pass, including the two new OER ownership tests.
- The production build completes successfully.
- The OER implementation files have no Svelte or TypeScript check errors.
- The complete manual workflow from OER configuration to attributed personalised audio works locally.
- The project still contains 13 existing errors and 1 warning in seven unrelated files covered by issue #6.

## 8. Current limitations and next steps

- PDF passage extraction and passage selection are still manual.
- Semantic retrieval and embeddings have not yet been added.
- Grounding instructions reduce unsupported claims but do not guarantee sentence-level support.
- A formal evaluation of groundedness, personalisation, learning usefulness, audio quality, generation time, and cost is still required.
- Public rate limits, privacy rules, and immutable storage of the complete ordered audio sequence still need further work before a study with real learners.
