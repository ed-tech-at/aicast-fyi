import OpenAI from 'openai';

import * as env from '$app/env/private'; // Ensure you have the correct path to your environment variables

import { prisma } from '#lib/server/db.ts';

export const SEGMENT_MODEL = env.OPENAI_MODEL || 'gpt-5-mini';
export const AGENT_MODEL = env.OPENAI_AGENT_MODEL || 'gpt-5-mini';

const isReasoningModel = (model: string) => /^(gpt-5|o\d)/.test(model);

/** Reasoning models (gpt-5*, o*) only accept the default temperature. */
export function temperatureFor(model: string, temperature: number): { temperature?: number } {
    return isReasoningModel(model) ? {} : { temperature };
}

// const openai = new OpenAI({
//     apiKey: env.OPENAI_API_KEY, // Ensure your API key is stored in .env
// });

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


        console.log('systemPrompt', systemPrompt);
        // console.log('userInput', userInput);
        // console.log('segmentId', segmentId);
        if (!systemPrompt || !userInput || !segmentId) {
            throw new Error('system prompt, user input, and segmentId are required');
        }


        const segment = await prisma.segment.findFirst({
            where: { id: segmentId },
            include: {
                track: {  
                    include: {
                        apiKeyLLM: true,
                    }
                }
            }
        });
        if (!segment) {
            throw new Error('Segment not found');
        }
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
            model: SEGMENT_MODEL,
            messages: [
                { role: "developer", content: "You are a helpful educational podcast texter. Only respond planetext, no markdown, based on the teacher system prompt and student user input." },
                { role: "system", content: systemPrompt },
                { role: "user", content: userInput }
            ],
            ...temperatureFor(SEGMENT_MODEL, 0.7), // Adjust for creativity (0.0 = more predictable, 1.0 = highly creative)
            // short spoken texts do not need long reasoning; keeps episode creation fast
            ...(isReasoningModel(SEGMENT_MODEL) ? { reasoning_effort: 'low' as const } : {}),
        });

        const responseText = aiResponse.choices[0]?.message?.content?.trim() || "No response generated.";

        await prisma.lLMGeneratedText.create({
            data: {
                segmentId: segmentId,
                systemPrompt: systemPrompt,
                result: responseText,
                studentAnswer: userInput,
                createdDate: new Date()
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
        const segment = await prisma.segment.findFirst({
            where: { id: segmentId },
            include: {
                track: {
                    include: {
                        apiKeyLLM: true,
                    }
                }
            }
        });

        if (!segment) {
            throw new Error('Segment not found');
        }

        const oldResponse = await prisma.lLMGeneratedText.findFirst({
            where: {
                segmentId: segmentId,
                studentAnswer: userInput,
                systemPrompt: systemPrompt,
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


type ChatClient = Pick<OpenAI, 'chat'>;

/**
 * Calls the LLM with a JSON schema (structured output) and returns the parsed object.
 */
export async function callStructured<T>(
    client: ChatClient,
    opts: { system: string; user: string; schemaName: string; schema: Record<string, unknown>; model?: string; temperature?: number }
): Promise<T> {
    const model = opts.model ?? AGENT_MODEL;
    const res = await client.chat.completions.create({
        model,
        ...temperatureFor(model, opts.temperature ?? 0.3),
        messages: [
            { role: 'system', content: opts.system },
            { role: 'user', content: opts.user }
        ],
        response_format: {
            type: 'json_schema',
            json_schema: { name: opts.schemaName, strict: true, schema: opts.schema }
        }
    });
    const content = res.choices[0]?.message?.content;
    if (!content) {
        throw new Error('Empty structured LLM response');
    }
    return JSON.parse(content) as T;
}
