import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { createGroq } from '@ai-sdk/groq'
import { generateText, type ModelMessage } from 'ai'
import { getSettings } from '../db'
import { log } from '../logger'
import { buildMultimodalUserContent, type MultimodalAttachment } from './multimodal.service'

let groq: ReturnType<typeof createGroq> | null = null
let google: ReturnType<typeof createGoogleGenerativeAI> | null = null

const DEFAULT_TEXT_MODEL = 'moonshotai/kimi-k2-instruct-0905'
const DEFAULT_GROQ_MODEL = 'llama-3.3-70b-versatile'
const DEFAULT_GEMINI_MULTIMODAL_MODEL = 'gemini-2.5-flash-lite'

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

async function generateGeminiMultimodalText(
    systemPrompt: string,
    userPrompt: string,
    attachments: MultimodalAttachment[],
    conversationHistory?: { role: 'user' | 'assistant'; content: string }[]
): Promise<string> {
    const settings = await getSettings()
    const { licenseKey, licenseStatus } = settings
    const gatekeeperUrl = process.env.GATEKEEPER_URL || 'http://127.0.0.1:3000/api'

    const promptText = [
        'Draft the next WhatsApp reply to the contact.',
        userPrompt.trim()
            ? `Contact text or caption:\n${userPrompt}`
            : 'The contact did not include any text or caption. Base the reply on the attached media.',
        'Use the attached media directly. Do not ask another model to interpret it.'
    ].join('\n\n')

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

export async function generateModelText(
    systemPrompt: string,
    userPrompt: string,
    options: GenerateModelTextOptions = {}
): Promise<string> {
    const attachments = options.multimodalAttachments || []

    if (attachments.length > 0) {
        return generateGeminiMultimodalText(
            systemPrompt,
            userPrompt,
            attachments,
            options.conversationHistory
        )
    }

    return generateTextOnly(systemPrompt, userPrompt, options.conversationHistory)
}
