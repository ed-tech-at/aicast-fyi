# Step 1 OER Integration: Implementation Notes

## Objective

I extended the existing AIcast prototype with a small end-to-end OER workflow. The purpose of this implementation is to demonstrate that a personalised podcast segment can be generated from explicitly selected, openly licensed source passages and that the source information remains visible and traceable in the generated episode.

## What I changed

### 1. OER data model

**Files:**

- `sveltekit/prisma/schema.prisma`
- `sveltekit/prisma/migrations/20261201193000_oer_source_integration/migration.sql`
- `sveltekit/prisma/migrations/20261201231500_oer_relation_primary_keys/migration.sql`

I added two new database entities:

- `OerSource` stores the title, creators, source URL, DOI, licence, language, publication year, retrieval date, and adaptation note.
- `OerPassage` stores a labelled passage, its PDF page, text, and position within an OER source.

AI segments can now be linked to selected OER passages. Generated AI texts also retain links to the passages used during generation. The Episode model contains an immutable JSON snapshot of the relevant source metadata and passage text.

### 2. OER management in Studio

**Files:**

- `sveltekit/src/routes/(app)/studio/[trackId]/+page.server.ts`
- `sveltekit/src/routes/(app)/studio/[trackId]/+page.svelte`
- `sveltekit/src/routes/(app)/studio/[trackId]/+server.ts`

I added a new OER Sources section to the Track editor. A creator can:

- add, update, and delete an OER source;
- record its licence and attribution metadata;
- divide the source into labelled passages;
- record the original PDF page of each passage;
- update or delete individual passages.

The form is prefilled with the metadata of the selected L3T chapter so that the first prototype can be configured consistently.

All source and passage operations verify that the current user owns the Track. Passage IDs submitted by the browser are checked again on the server and are accepted only when they belong to the same Track.

### 3. Passage selection for AI segments

**File:**

- `sveltekit/src/routes/(app)/studio/[trackId]/SegmentRender.svelte`

Each AI segment now displays the available OER passages. The creator can select which passages are allowed to support that segment. Text segments do not retain OER passage selections.

### 4. Grounded text generation

**File:**

- `sveltekit/src/lib/server/llm.ts`

Before an AI request is sent, the server loads the selected passages and appends a grounding instruction to the system prompt. The model is instructed to:

- use only the supplied OER passages for factual claims;
- avoid facts and examples from general knowledge;
- state when the source does not contain enough information;
- produce plain text suitable for spoken narration.

The source title, creators, licence, passage label, PDF page, and passage text are included in the generation context.

I also added a source-context hash to the cache lookup. A cached response is reused only when the learner answer, system prompt, and selected OER content are unchanged. Changing a passage therefore causes a new response to be generated.

The generated text record is linked to the exact passages used during generation.

### 5. Episode-level provenance

**Files:**

- `sveltekit/src/routes/api/episode/+server.ts`
- `sveltekit/src/routes/(app)/episode/[episodeUrl]/+page.server.ts`
- `sveltekit/src/routes/(app)/episode/[episodeUrl]/+page.svelte`

When an Episode is created, the server stores an immutable source snapshot containing:

- source title and creators;
- source URL and DOI;
- licence identifier and licence URL;
- language, publication year, and retrieval date;
- adaptation note;
- passage IDs, labels, PDF pages, and text.

The Episode page displays a Sources and licences section with the original source link, licence, adaptation notice, and passages used. The attribution remains available even if the Track source is edited later.

### 6. Ownership tests

**File:**

- `sveltekit/src/routes/(app)/studio/[trackId]/server.test.ts`

I added tests that verify:

- an OER source belonging to another Track cannot be modified;
- an AI segment cannot select an OER passage belonging to another Track.

## Resulting workflow

1. The creator registers an openly licensed OER source in Studio.
2. The creator extracts and stores relevant source passages.
3. The creator selects passages for an AI segment.
4. The listener answers the segment question.
5. The server combines the answer with only the selected passages.
6. OpenAI generates the personalised narration under the grounding restriction.
7. ElevenLabs converts the generated narration into audio.
8. The Episode stores the source snapshot and displays the attribution and licence.

## Suggested Milestone 1 demonstration

1. Open the Track in Studio and show the L3T source metadata and CC BY-SA licence.
2. Show the three stored passages and their PDF page numbers.
3. Open the AI segment and show which passages are selected.
4. Enter one learner answer and generate an Episode.
5. Play the personalised audio.
6. Show the Sources and licences section on the Episode page.
7. Explain that the Episode stores a source snapshot and the generated text stores passage links.
8. Repeat the generation with a different learner answer to demonstrate personalisation while preserving the same factual source boundary.

## Validation performed

- `npx prisma validate`: passed.
- `npx prisma migrate deploy`: both OER migrations were applied successfully to the local PostgreSQL database.
- `npx prisma migrate status`: the local database schema is up to date.
- `npx prisma migrate diff`: empty; the database and Prisma data model match.
- `npm test`: 7 tests passed, including the two new OER ownership tests.
- `npm run build`: completed successfully.
- `npm run check`: the OER implementation files report no errors. The project still has 13 existing errors and 1 warning in seven unrelated files tracked separately in issue #6.
- `git diff --check`: passed.

I also completed a manual Studio test with the selected L3T chapter. I stored three passages from PDF pages 3, 4, and 13, linked all three passages to the AI segment, saved the segment, and reloaded the page. The passage selections remained stored after the reload. I then generated a new personalised response with the existing learner answer. The generation completed successfully with the selected OER context.

For the full end-to-end test, I submitted a new learner answer through the public Track page. The system created Episode `2f17b29a-2d25-4a1b-84aa-a55bcc047d65`, generated the personalised text and audio, and played the personalised audio segment successfully. The Episode page displayed the L3T chapter title, creators, original DOI link, CC BY-SA 3.0 DE licence link, adaptation note, and the three passage labels with their PDF page numbers. This confirms the complete workflow from Studio configuration to a source-attributed personalised Episode. The quality and sentence-level groundedness of the response still require a separate evaluation.

## Current limitations

- Passage extraction is manual; the prototype does not yet read and split a PDF automatically.
- Passage selection is manual; semantic retrieval and embeddings have not yet been added.
- The grounding instruction reduces unsupported claims but does not prove that every generated sentence is supported. A groundedness evaluation is still required.
- The full generated text and audio sequence is not yet stored as an immutable ordered Episode element list.
- Public generation limits and API quotas still need to be implemented before a study with real learners.
