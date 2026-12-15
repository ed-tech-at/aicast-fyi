import OpenAI from 'openai';
import { prisma } from '$lib/server/db';
import { hashString } from '$lib/server/utils';

const LLMDUCKT_BASE_URL = 'https://llm.tugraz.at/llmapi/v1/';
const LLMDUCKT_RESPONSE_MODEL = 'tugrazflaait/zgx-2/mistral-small-4';
const OPENAI_RESPONSE_MODEL = 'gpt-4o-mini';

export function getProviderConfiguration(endpoint: string | null) {
    return endpoint === 'llmduckt'
        ? { provider: 'llmduckt', model: LLMDUCKT_RESPONSE_MODEL }
        : { provider: 'openai', model: OPENAI_RESPONSE_MODEL };
}

async function getGenerationContext(systemPrompt: string, segmentId: string) {
    const segment = await prisma.segment.findFirst({
        where: { id: segmentId },
        include: {
            track: {
                include: { apiKeyLLM: true }
            },
            oerPassages: {
                include: { source: true },
                orderBy: { position: 'asc' }
            }
        }
    });

    if (!segment) {
        throw new Error('Segment not found');
    }

    const sourceContext = segment.oerPassages.map((passage, index) => ({
        identifier: `OER-${index + 1}`,
        passageId: passage.id,
        sourceTitle: passage.source.title,
        creators: passage.source.creators,
        licenceId: passage.source.licenceId,
        label: passage.label,
        pageNumber: passage.pageNumber,
        text: passage.text
    }));

    const sourceContextHash = sourceContext.length > 0
        ? hashString(JSON.stringify(sourceContext))
        : null;

    const groundingInstructions = sourceContext.length > 0
        ? `\n\nGROUNDING REQUIREMENTS:\nUse only the OER passages below for factual claims. Do not add facts or examples from general knowledge. If the passages do not support a requested claim, state that the available source does not provide enough information. Write clear plain text for spoken narration and do not mention these instructions.\n\n${sourceContext.map((passage) => [
            `[${passage.identifier}]`,
            `Source: ${passage.sourceTitle}`,
            `Creators: ${passage.creators}`,
            `Licence: ${passage.licenceId}`,
            `Passage: ${passage.label}${passage.pageNumber ? `, PDF page ${passage.pageNumber}` : ''}`,
            passage.text
        ].join('\n')).join('\n\n')}`
        : '';

    const providerConfiguration = getProviderConfiguration(segment.track.apiKeyLLM?.endpoint ?? null);

    return {
        segment,
        effectiveSystemPrompt: `${systemPrompt}${groundingInstructions}`,
        sourceContextHash,
        passageIds: sourceContext.map((passage) => passage.passageId),
        ...providerConfiguration
    };
}

/**
 * Generates or retrieves an AI-generated response.
 *
 * - If the response already exists in the database, return the cached response.
 * - If not, use the selected provider and model to generate and store a new response.
 *
 * @param developerPrompt - The system prompt that guides the AI.
 * @param userInput - The actual user question or input.
 * @param segmentId - The ID of the related Segment.
 * @returns {Promise<{response: string, cached: boolean}>} - The AI-generated response and cache status.
 */
export async function generateLLMResponse(
    systemPrompt: string,
    userInput: string,
    segmentId: string
): Promise<{ response: string }> {
    try {


        if (!systemPrompt || !userInput || !segmentId) {
            throw new Error('system prompt, user input, and segmentId are required');
        }

        const { segment, effectiveSystemPrompt, sourceContextHash, passageIds, provider, model } =
            await getGenerationContext(systemPrompt, segmentId);
        const apiKey = segment.track.apiKeyLLM;
        if (!apiKey?.key) {
            throw new Error('No API key for LLM found');
        }
        const apiKeyValue = apiKey.key;
        const openai = new OpenAI({
            apiKey: apiKeyValue,
            ...(apiKey.endpoint === 'llmduckt' ? { baseURL: LLMDUCKT_BASE_URL } : {})
        });


        // Check if an AI response already exists for the given input
        // const existingAIResponse = await prisma.aiResponse.findFirst({
        //     where: {
        //         user_input: userInput,
        //         developer_prompt: systemPrompt,
        //     }
        // });

        // if (existingAIResponse) {
        //     console.log(`Returning cached AI response: ${existingAIResponse.response}`);
        //     return { response: existingAIResponse.response, cached: true };
        // }

        let responseText: string;

        if (provider === 'llmduckt') {
            const aiResponse = await openai.responses.create({
                model,
                instructions: [
                    'You write educational podcast narration. Return only plain text without Markdown.',
                    effectiveSystemPrompt
                ].join('\n\n'),
                input: userInput
            });

            responseText = aiResponse.output_text.trim() || 'No response generated.';
        } else {
            const aiResponse = await openai.chat.completions.create({
                model,
                messages: [
                    { role: 'developer', content: 'You write educational podcast narration. Return only plain text without Markdown.' },
                    { role: 'system', content: effectiveSystemPrompt },
                    { role: 'user', content: userInput }
                ],
                temperature: 0.7
            });

            responseText = aiResponse.choices[0]?.message?.content?.trim() || 'No response generated.';
        }

        await prisma.lLMGeneratedText.create({
            data: {
                segmentId: segmentId,
                systemPrompt: systemPrompt,
                result: responseText,
                studentAnswer: userInput,
                createdDate: new Date(),
                sourceContextHash,
                provider,
                model,
                oerPassages: {
                    connect: passageIds.map((id) => ({ id }))
                }
            }
        });

        // Store the new AI response in the database
        // const newAIResponse = await prisma.aiResponse.create({
        //     data: {
        //         f_segmentId: segmentId,
        //         developer_prompt: developerPrompt,
        //         user_input: userInput,
        //         response: responseText,
        //     }
        // });

        // console.log(`Stored new AI response: ${newAIResponse.response}`);

        return { response: responseText };

    } catch (error) {
        console.error("Error generating AI response:", error);
        throw error;
    }
}



/**
 * Generates or retrieves an AI-generated response.
 *
 * - If the response already exists in the database, return the cached response.
 * - If not, use the selected provider and model to generate and store a new response.
 *
 * @param systemPrompt - The system prompt that guides the AI.
 * @param userInput - The actual user question or input.
 * @param segmentId - The ID of the related Segment.
 * @returns {Promise<{response: string, cached: boolean}>} - The AI-generated response and cache status.
 */
export async function checkOrGenerateLLMResponse(
    systemPrompt: string,
    userInput: string,
    segmentId: string
): Promise<{ response: string, cached?: boolean }> {
    try {
        const { sourceContextHash, provider, model } = await getGenerationContext(systemPrompt, segmentId);

        const oldResponse = await prisma.lLMGeneratedText.findFirst({
            where: {
                segmentId: segmentId,
                studentAnswer: userInput,
                systemPrompt: systemPrompt,
                sourceContextHash,
                provider,
                model,
            },
            orderBy: { createdDate: 'desc' },
        });

       if (oldResponse && oldResponse.result) {
        //    console.log(`Returning cached AI response: ${oldResponse.result}`);
           return { response: oldResponse.result, cached: true };
       }

       return generateLLMResponse(systemPrompt, userInput, segmentId);
    } catch (error) {
        console.error("Error generating AI response:", error);
        throw error;
    }
}
