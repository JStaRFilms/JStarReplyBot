import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { createGroq } from '@ai-sdk/groq'
import { generateText, type ModelMessage } from 'ai'
import { z } from 'zod'
import { getSettings } from '../db'
import { log } from '../logger'
import { buildMultimodalUserContent, type MultimodalAttachment } from './multimodal.service'

let groq: ReturnType<typeof createGroq> | null = null
let google: ReturnType<typeof createGoogleGenerativeAI> | null = null

const DEFAULT_TEXT_MODEL = 'moonshotai/kimi-k2-instruct-0905'
const DEFAULT_GROQ_MODEL = 'llama-3.3-70b-versatile'
const DEFAULT_GEMINI_MULTIMODAL_MODEL = 'gemini-2.5-flash-lite'
const multimodalReplySchema = z.object({
    reply: z.string(),
    memoryRecord: z.string().optional().default('')
})

export type MultimodalReplyPackage = z.infer<typeof multimodalReplySchema>

function getGroq() {
    if (!groq) {
        const apiKey = process.env.GROQ_API_KEY || ''
        if (!apiKey) {
            log('WARN', 'No GROQ_API_KEY found in .env.local')
        } else {
            log('INFO', `Groq API key loaded (${apiKey.substring(0, 8)}...)`)
        }
        groq = createGroq({ apiKey })
    }

    return groq
}

function getGoogle() {
    if (!google) {
        const apiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY || process.env.GEMINI_API_KEY || ''
        if (!apiKey) {
            log('WARN', 'No GEMINI_API_KEY found in .env.local')
        } else {
            log('INFO', `Gemini API key loaded (${apiKey.substring(0, 8)}...)`)
        }
        google = createGoogleGenerativeAI({ apiKey })
    }

    return google
}

interface GenerateModelTextOptions {
    multimodalAttachments?: MultimodalAttachment[]
    conversationHistory?: { role: 'user' | 'assistant'; content: string }[]
}

function extractJsonObject(text: string): string | null {
    const start = text.indexOf('{')
    const end = text.lastIndexOf('}')

    if (start === -1 || end === -1 || end <= start) {
        return null
    }

    return text.slice(start, end + 1)
}

async function generateTextOnly(
    systemPrompt: string,
    userPrompt: string,
    conversationHistory?: { role: 'user' | 'assistant'; content: string }[]
): Promise<string> {
    const settings = await getSettings()
    const { licenseKey, licenseStatus } = settings

    // Build messages array: system + history (if available) or just system + user
    const messages: { role: string; content: string }[] = [
        { role: 'system', content: systemPrompt }
    ]

    if (conversationHistory && conversationHistory.length > 0) {
        // Use multi-turn conversation for proper context
        for (const msg of conversationHistory) {
            messages.push({ role: msg.role, content: msg.content })
        }
    } else {
        messages.push({ role: 'user', content: userPrompt })
    }

    if (licenseStatus === 'active' && licenseKey) {
        const gatekeeperUrl = process.env.GATEKEEPER_URL || 'http://127.0.0.1:3000/api'

        try {
            const response = await fetch(`${gatekeeperUrl}/chat`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${licenseKey}`
                },
                body: JSON.stringify({
                    model: DEFAULT_TEXT_MODEL,
                    messages,
                    temperature: 0.75
                })
            })

            if (!response.ok) {
                const errorText = await response.text()
                log('ERROR', `Gatekeeper request failed: ${response.status} - ${errorText}`)
                throw new Error(`Gatekeeper Error: ${response.status}`)
            }

            const data = await response.json()
            return data.text || ''
        } catch (error) {
            log('ERROR', `Gatekeeper call failed: ${error}. Falling back to local Groq.`)
        }
    }

    // Rebuild as AI SDK format for local Groq fallback
    const aiMessages = conversationHistory && conversationHistory.length > 0
        ? conversationHistory.map(m => ({ role: m.role as 'user' | 'assistant', content: m.content }))
        : [{ role: 'user' as const, content: userPrompt }]

    const result = await generateText({
        model: getGroq()(DEFAULT_GROQ_MODEL) as never,
        system: systemPrompt,
        messages: aiMessages,
        temperature: 0.75
    })

    return result.text
}

function buildMultimodalReplyPrompt(userPrompt: string): string {
    return [
        'Return strict JSON only.',
        '{"reply":"string","memoryRecord":"string"}',
        'reply: the exact WhatsApp reply to send next.',
        'memoryRecord: a concise memory for future turns based on the current attachment(s).',
        'Use "person sent ..." phrasing. Never say "customer sent".',
        'Include only durable conversational context that will matter later.',
        'If the attachment has speech, include the important meaning of what the person said.',
        'If the attachment is an image, sticker, or video, describe only the relevant context and intent.',
        'Keep memoryRecord under 35 words when possible.',
        'If there is nothing worth remembering, return an empty string for memoryRecord.',
        userPrompt.trim()
            ? `Current text or caption from the person:\n${userPrompt}`
            : 'There is no text or caption from the person. Base the reply and memory on the attached media.'
    ].join('\n\n')
}

async function generateGeminiMultimodalRaw(
    systemPrompt: string,
    userPrompt: string,
    attachments: MultimodalAttachment[],
    conversationHistory?: { role: 'user' | 'assistant'; content: string }[]
): Promise<string> {
    const settings = await getSettings()
    const { licenseKey, licenseStatus } = settings
    const gatekeeperUrl = process.env.GATEKEEPER_URL || 'http://127.0.0.1:3000/api'
    const promptText = buildMultimodalReplyPrompt(userPrompt)

    const messages: ModelMessage[] = [{ role: 'system', content: systemPrompt }]

    if (conversationHistory && conversationHistory.length > 0) {
        messages.push(
            ...conversationHistory.slice(0, -1).map(message => ({
                role: message.role,
                content: message.content
            }))
        )
    }

    messages.push({
        role: 'user',
        content: buildMultimodalUserContent(promptText, attachments)
    })

    if (licenseStatus === 'active' && licenseKey) {
        try {
            const response = await fetch(`${gatekeeperUrl}/chat`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${licenseKey}`
                },
                body: JSON.stringify({
                    model: DEFAULT_GEMINI_MULTIMODAL_MODEL,
                    messages
                })
            })

            if (!response.ok) {
                const errorText = await response.text()
                log('ERROR', `Gatekeeper multimodal request failed: ${response.status} - ${errorText}`)
                throw new Error(`Gatekeeper Error: ${response.status}`)
            }

            const data = await response.json()
            return data.text || ''
        } catch (error) {
            log('ERROR', `Gatekeeper multimodal call failed: ${error}. Falling back to local Gemini.`)
        }
    }

    const result = await generateText({
        model: getGoogle()(DEFAULT_GEMINI_MULTIMODAL_MODEL),
        messages
    })

    return result.text
}

export async function generateMultimodalReplyPackage(
    systemPrompt: string,
    userPrompt: string,
    attachments: MultimodalAttachment[],
    conversationHistory?: { role: 'user' | 'assistant'; content: string }[]
): Promise<MultimodalReplyPackage> {
    const rawText = await generateGeminiMultimodalRaw(
        systemPrompt,
        userPrompt,
        attachments,
        conversationHistory
    )
    const jsonText = extractJsonObject(rawText)

    if (!jsonText) {
        return {
            reply: rawText.trim(),
            memoryRecord: ''
        }
    }

    try {
        const parsed = multimodalReplySchema.parse(JSON.parse(jsonText))
        return {
            reply: parsed.reply.trim(),
            memoryRecord: parsed.memoryRecord.trim()
        }
    } catch (error) {
        log('WARN', `Failed to parse multimodal reply package JSON: ${error}`)
        return {
            reply: rawText.trim(),
            memoryRecord: ''
        }
    }
}

export async function generateModelText(
    systemPrompt: string,
    userPrompt: string,
    options: GenerateModelTextOptions = {}
): Promise<string> {
    const attachments = options.multimodalAttachments || []

    if (attachments.length > 0) {
        const result = await generateMultimodalReplyPackage(
            systemPrompt,
            userPrompt,
            attachments,
            options.conversationHistory
        )
        return result.reply
    }

    return generateTextOnly(systemPrompt, userPrompt, options.conversationHistory)
}
