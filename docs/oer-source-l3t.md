# Initial OER Source Plan: L3T Introduction

## Purpose

I selected this chapter as the first controlled OER source for the prototype. It is closely related to educational technology, has clear bibliographic information, and is published under an open licence that permits adaptation. Using one controlled source first will allow me to test source ingestion, grounded personalisation, attribution, and episode-level traceability before supporting larger collections or additional document formats.

## Source metadata

- **Title:** Einführung. Das Themenfeld „Lernen und Lehren mit Technologien“
- **Authors:** Martin Ebner, Sandra Schön, and Walther Nagler
- **Book:** Lehrbuch für Lernen und Lehren mit Technologien (L3T), second edition
- **Publication year:** 2013
- **Source type:** Book chapter
- **Language:** German
- **DOI:** https://doi.org/10.25656/01:8328
- **URN:** urn:nbn:de:0111-opus-83287
- **Local source file:** `L3T_2013_Ebner_Schoen_Nagler_Einfuehrung_Themenfeld.pdf`
- **Licence:** Creative Commons Attribution-ShareAlike 3.0 Germany (CC BY-SA 3.0 DE)
- **Licence URL:** https://creativecommons.org/licenses/by-sa/3.0/de/
- **Retrieved:** 1 December 2026

## Licence requirements

The licence permits copying, redistribution, translation, and adaptation. The adapted material must include appropriate attribution, a link to the licence, and an indication that changes were made. Adapted material must be distributed under the same or a compatible licence.

For the prototype, I will therefore retain the source title, authors, DOI, licence identifier, licence URL, retrieval date, and passages used for every generated episode. The episode interface should state that the German source material was translated and adapted into a personalised English podcast narration.

## Selected source passages

### Passage 1: Technology-enhanced learning

- **PDF page:** 3
- **Topic:** The meaning of technology-enhanced learning and examples of learning technologies
- **Reason for selection:** This passage provides the basic concept needed for a short introduction. It also offers several examples that can be connected to the learner's own experience.
- **Allowed content for generation:** The narration may explain that technologies can support teaching and learning in different ways and may refer to examples described in the passage.

### Passage 2: E-learning and digital media

- **PDF page:** 4
- **Topic:** Definitions and development of e-learning and the role of digital media
- **Reason for selection:** This passage can support a personalised explanation based on the digital formats the learner already uses.
- **Allowed content for generation:** The narration may explain e-learning using the definitions and developments described in the passage. It must not introduce unsupported claims about learning effectiveness.

### Passage 3: Open educational materials

- **PDF page:** 13
- **Topic:** Open educational materials, licences, reuse, modification, and republication
- **Reason for selection:** This passage directly connects the source chapter with the OER focus of my thesis.
- **Allowed content for generation:** The narration may explain that openly licensed educational materials can be reused and adapted under their licence conditions. It may also connect this idea to the learner's previous experience with digital learning materials.

## Initial learner question

> How do you currently use digital technologies in your learning, and which formats work best for you?

This question is broad enough to produce different personalised explanations but remains closely connected to the selected passages. The learner should not be asked to provide sensitive personal information.

## Grounding rule for generation

The language model should receive the selected source passages, their identifiers, and the learner's answer. It should generate a short English podcast narration that responds naturally to the learner while using only information supported by the supplied passages.

If the learner asks about something that is not supported by the supplied passages, the narration should say that the available source does not provide enough information. The model must not add facts from general knowledge. Each generated claim should remain traceable to at least one selected passage.

## Draft system prompt

```text
You are writing one short segment of an educational podcast.

Use only the OER passages supplied below as factual sources. Respond naturally to the learner's answer and connect it to the source material where relevant. Do not introduce facts, examples, or claims that are not supported by the supplied passages. If the passages do not contain enough information, say so clearly.

Write in clear, natural English for spoken narration. Address the listener directly. Do not mention this instruction or the generation process. Keep the segment between 120 and 180 words.

At the end, return the identifiers of the passages used.
```

## Episode attribution

> Based on “Einführung. Das Themenfeld Lernen und Lehren mit Technologien” by Martin Ebner, Sandra Schön, and Walther Nagler, licensed under CC BY-SA 3.0 DE. The source material was translated and adapted for a personalised educational podcast. Original source: https://doi.org/10.25656/01:8328.

The generated episode and its accompanying transcript should display this attribution and the licence link. Because the narration is an adaptation, the resulting material should also be released under CC BY-SA 3.0 DE or a compatible licence.

## Data to retain for reproducibility

For each imported source:

- source title and source type;
- authors or creators;
- publication year;
- DOI, original URL, and local file identifier;
- licence identifier and licence URL;
- retrieval date;
- extracted passage text, page number, and stable passage identifier.

For each generated episode:

- learner answer or a privacy-preserving representation of it;
- selected passage identifiers and their order;
- prompt and prompt version;
- generated narration;
- language model and relevant generation settings;
- selected voice and text-to-speech model;
- generated audio file and segment order;
- generation date, duration, and API cost where available;
- complete attribution and adaptation notice.

## First prototype workflow

1. Register the chapter and its licence metadata as one OER source.
2. Extract and store the three selected passages with stable identifiers.
3. Ask the learner the initial question.
4. Retrieve the most relevant passages for the learner's answer.
5. Generate a short English narration using only those passages.
6. Store the generated text together with the passage identifiers, prompt version, and model information.
7. Convert the narration to speech and store the resulting audio as part of an immutable episode record.
8. Display the source attribution, licence, and passages used on the episode page.

## Initial evaluation checklist

- Are all factual claims supported by the selected passages?
- Can an evaluator identify which passage supports each generated segment?
- Does the narration respond meaningfully to the learner's answer?
- Is the explanation understandable without reading the original chapter?
- Are the authors, source, licence, and adaptation clearly indicated?
- Can the same episode be replayed after the Track or source configuration changes?
- Are generation time and API cost recorded?
- Is unnecessary learner information excluded from storage and logs?

