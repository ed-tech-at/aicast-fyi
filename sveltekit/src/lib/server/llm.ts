import OpenAI from 'openai';
import { prisma } from '$lib/server/db';
import { hashString } from '$lib/server/utils';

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

    return {
        segment,
        effectiveSystemPrompt: `${systemPrompt}${groundingInstructions}`,
        sourceContextHash,
        passageIds: sourceContext.map((passage) => passage.passageId)
    };
}

/**
 * Generates or retrieves an AI-generated response.
 *
 * - If the response already exists in the database, return the cached response.
 * - If not, use OpenAI's GPT-4o-mini to generate a new response, store it, and return it.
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

        const { segment, effectiveSystemPrompt, sourceContextHash, passageIds } =
            await getGenerationContext(systemPrompt, segmentId);
        if (!segment.track.apiKeyLLM || !segment.track.apiKeyLLM.key) {
            throw new Error('No API key for LLM found');
        }
        

        const openai = new OpenAI({
            apiKey: segment.track.apiKeyLLM.key,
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

        // Generate AI response using OpenAI's GPT-4o-mini
        // console.log(`Generating AI response for input: "${userInput}"`);
        const aiResponse = await openai.chat.completions.create({
            model: "gpt-4o-mini", // Use GPT-4o-mini or a different OpenAI model if preferred
            messages: [
                { role: "developer", content: "You write educational podcast narration. Return only plain text without Markdown." },
                { role: "system", content: effectiveSystemPrompt },
                { role: "user", content: userInput }
            ],
            temperature: 0.7, // Adjust for creativity (0.0 = more predictable, 1.0 = highly creative)
        });

        const responseText = aiResponse.choices[0]?.message?.content?.trim() || "No response generated.";

        await prisma.lLMGeneratedText.create({
            data: {
                segmentId: segmentId,
                systemPrompt: systemPrompt,
                result: responseText,
                studentAnswer: userInput,
                createdDate: new Date(),
                sourceContextHash,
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
 * - If not, use OpenAI's GPT-4o-mini to generate a new response, store it, and return it.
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
        const { sourceContextHash } = await getGenerationContext(systemPrompt, segmentId);

        const oldResponse = await prisma.lLMGeneratedText.findFirst({
            where: {
                segmentId: segmentId,
                studentAnswer: userInput,
                systemPrompt: systemPrompt,
                sourceContextHash,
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
