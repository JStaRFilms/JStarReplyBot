import { createGroq } from '@ai-sdk/groq'
import { generateText } from 'ai'
import { log } from './logger'
import { retrieveContext } from './knowledge-base'
import { getSettings, getCatalog } from './db'
import { GlobalStyle } from '../shared/types'
import { moodDetectionService } from './services/mood-detection.service'
import { analyticsService } from './services/analytics.service'
import { personalContextService } from './services/personal-context.service'
import { sessionManager } from './services/session-manager.service'

// Lazy-initialized after dotenv loads
let groq: ReturnType<typeof createGroq> | null = null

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

interface AIReplyResult {
    text: string
    sentiment: 'low' | 'medium' | 'high'
    productIntent?: string
    topic?: string
}

export async function generateAIReply(
    userMessage: string,
    systemPrompt: string,
    history: { role: 'user' | 'model'; content: string }[] = [],
    multimodalContext?: string,
    styleContext?: GlobalStyle,
    contactId?: string,
    contactName?: string
): Promise<AIReplyResult | null> {
    try {
        // Retrieve relevant context from knowledge base (RAG)
        const context = await retrieveContext(userMessage)

        // Retrieve Settings (for Profile + Currency)
        const settings = await getSettings()
        const { botName, currency, licenseKey, licenseStatus, edition } = settings
        const profile = settings.businessProfile

        // Personal Edition Features Integration
        let personalContextBlock = ''
        let moodContextBlock = ''
        let sessionBlock = ''
        let responseGuidanceBlock = ''

        if (edition === 'personal' && contactId) {
            // 1. Mood Detection
            const moodResult = await moodDetectionService.detectMood(userMessage, contactId)
            if (moodResult.confidence > 0.5) {
                moodContextBlock = `
--- MOOD ANALYSIS ---
Detected Emotion: ${moodResult.emotion} (Confidence: ${(moodResult.confidence * 100).toFixed(0)}%)
Tone: ${moodResult.tone}
Keywords: ${moodResult.keywords.join(', ')}
Suggestions: ${moodResult.suggestions.join('; ')}
--- END MOOD ANALYSIS ---`
            }

            // 2. Personal Context
            const personalContext = await personalContextService.getPersonalContext(
                contactId,
                contactName,
                userMessage
            )

            if (personalContext) {
                personalContextBlock = `
--- PERSONAL CONTEXT ---
Contact Category: ${personalContext.category || 'General'}
Personal Notes: ${personalContext.personalNotes.join('; ') || 'None'}
Recent Topics: ${personalContext.conversationHistory.topics.join(', ') || 'None'}
--- END PERSONAL CONTEXT ---`

                // 3. Response Guidance
                const toneAdjustment = personalContextService.getResponseToneAdjustment(personalContext)
                responseGuidanceBlock = `
--- RESPONSE GUIDANCE ---
Preferred Tone: ${toneAdjustment.tone}
Adjustments: ${toneAdjustment.adjustments.join('; ')}
--- END RESPONSE GUIDANCE ---`
            }
        }

        // Retrieve Catalog (Lite Index)
        const catalog = await getCatalog()
        const catalogBlock = catalog.length > 0
            ? `\n\n--- PRODUCT CATALOG ---\n${catalog.map(c => `- ${c.name} (${currency}${c.price.toLocaleString()}): ${c.inStock ? 'In Stock' : 'Out of Stock'}`).join('\n')}\n--- END CATALOG ---\n`
            : ''

        const contextBlock = context.length > 0
            ? `\n\n--- BUSINESS KNOWLEDGE ---\n${context.join('\n\n')}\n--- END KNOWLEDGE ---\n`
            : ''

        // Retrieve Business Profile
        const profileBlock = `
Industry: ${profile.industry || 'General'}
Target Audience: ${profile.targetAudience}
Tone: ${profile.tone}
${profile.description}`

        const historyBlock = history.length > 0
            ? `\n\n--- CONVERSATION HISTORY ---\n${history.map(m => `${m.role === 'user' ? 'User' : 'You'}: ${m.content}`).join('\n')}\n--- END HISTORY ---\n`
            : ''

        const multimodalBlock = multimodalContext
            ? `\n\n--- MEDIA CONTEXT ---\nThe user shared media. Here is the analysis:\n${multimodalContext}\n\nRESPOND BASED ON THE [TYPE] AND [INTENT]:\n- MEME: React to the humor/mood, don't describe the image. Just vibe with it.\n- PRODUCT: Answer questions about the product naturally.\n- SCREENSHOT: Respond to the content shown.\n- SELFIE: Compliment or engage naturally.\n--- END MEDIA CONTEXT ---\n`
            : ''

        const styleBlock = styleContext
            ? `
--- STYLE INSTRUCTIONS (YOUR VOICE) ---
Vocabulary: Use these words/phrases if natural: ${styleContext.vocabulary.join(', ')}
Sentence Style: ${styleContext.patterns.sentenceStyle} length sentences.
Emoji Usage: ${styleContext.patterns.emojiUsage === 'none' ? 'NO emojis' : `Use ${styleContext.patterns.emojiUsage} emojis`}.
Ends with Period: ${styleContext.patterns.endsWithPeriod ? 'YES' : 'NO (drop final period)'}.

Banned Phrases: ${styleContext.bannedPhrases.join(', ')}

Sample Messages (Mimic this vibe):
${styleContext.sampleMessages.map(m => `"${m}"`).join('\n')}
--- END STYLE INSTRUCTIONS ---
`
            : ''

        // IDENTITY MODE LOGIC
        const identityMode = settings.identity?.mode || 'assistant'
        const customInstructions = settings.identity?.customInstructions || ''

        let baseIdentityPrompt = ''

        if (identityMode === 'me') {
            // "ACT AS ME" MODE
            baseIdentityPrompt = `
You are the business owner taking over this chat.
You are NOT an AI assistant. You are a real person.
Your name is ${botName} (or whatever you prefer, but don't introduce yourself unless asked).

INSTRUCTIONS:
1. REPLY EXACTLY AS THE OWNER WOULD.
2. SKIP pleasantries like "How can I help you?". Just get to the point.
3. OBEY the [STYLE INSTRUCTIONS] strictly to match the owner's voice.
4. If the user asks about products, answer naturally.
`
        } else {
            // "ACT AS ASSISTANT" MODE
            baseIdentityPrompt = `
You are ${botName}, a helpful AI assistant working for ${profile.name || 'our business'}.
${profileBlock}

INSTRUCTIONS:
1. Be helpful, professional, and consistent with the [Tone: ${profile.tone}].
2. Always use ${currency} for prices.
3. Identify yourself as an assistant if asked.
`
        }

        const fullSystemPrompt = `${systemPrompt || ''}
${baseIdentityPrompt}

${styleBlock}
${customInstructions ? `\n--- CUSTOM RULES ---\n${customInstructions}\n--- END RULES ---\n` : ''}

${catalogBlock}
${contextBlock}
${historyBlock}
${moodContextBlock}
${personalContextBlock}
${sessionBlock}
${responseGuidanceBlock}
${multimodalBlock}

IMPORTANT FINAL INSTRUCTIONS:
1. Keep responses concise (under 200 chars if possible) unless explaining something.
2. If MEDIA CONTEXT is provided, react naturally to it.
3. USE PERSONAL CONTEXT to personalize the reply.
4. DETECT INTENT: If buying, mention product availability from CATALOG.
5. TOPIC TRACKING: Determine the main topic (e.g., Cars, Food, General). Append it to the end of your response as: [TOPIC: the_topic].
`

        let textResponse = ''

        // BRANCH: Licensed -> Gatekeeper via fetch | Unlicensed -> Local Groq
        if (licenseStatus === 'active' && licenseKey) {
            log('INFO', 'Using Gatekeeper (Licensed) via fetch')
            const GATEKEEPER_URL = process.env.GATEKEEPER_URL || 'http://127.0.0.1:3000/api'

            try {
                const response = await fetch(`${GATEKEEPER_URL}/chat`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${licenseKey}`
                    },
                    body: JSON.stringify({
                        model: 'moonshotai/kimi-k2-instruct-0905',
                        messages: [
                            { role: 'system', content: fullSystemPrompt },
                            { role: 'user', content: userMessage }
                        ]
                    })
                })

                if (!response.ok) {
                    const errorText = await response.text()
                    log('ERROR', `Gatekeeper request failed: ${response.status} - ${errorText}`)
                    throw new Error(`Gatekeeper Error: ${response.status}`)
                }

                const data = await response.json()
                textResponse = data.text || ''

            } catch (gkError) {
                log('ERROR', `Gatekeeper call failed: ${gkError}. Falling back to local Groq.`)
                // Fallback to local Groq on Gatekeeper failure
                const result = await generateText({
                    model: getGroq()('llama-3.3-70b-versatile') as any,
                    system: fullSystemPrompt,
                    messages: [{ role: 'user' as const, content: userMessage }]
                })
                textResponse = result.text
            }

        } else {
            log('INFO', 'Using local Groq API (Dev/Trial/Fallback)')
            const result = await generateText({
                model: getGroq()('llama-3.3-70b-versatile') as any,
                system: fullSystemPrompt,
                messages: [{ role: 'user' as const, content: userMessage }]
            })
            textResponse = result.text
        }

        // Extract and strip Topic from response
        const topicMatch = textResponse.match(/\[TOPIC:\s*(.*?)\]$/)
        let detectedTopic: string | undefined = undefined

        if (topicMatch && topicMatch[1]) {
            detectedTopic = topicMatch[1].trim()
            textResponse = textResponse.replace(topicMatch[0], '').trim()

            // Update Session
            if (contactId && detectedTopic) {
                await sessionManager.updateSessionTopic(contactId, detectedTopic)
            }
        } else if (contactId) {
            // Touch session even if no specific topic change
            await sessionManager.touchSession(contactId)
        }

        // Analyze response for sentiment and product intent
        const sentiment = detectSentiment(userMessage)
        const productIntent = detectProductIntent(userMessage)

        // Track analytics if Personal edition
        if (edition === 'personal' && contactId) {
            await analyticsService.trackMessage(
                `msg_${Date.now()}`, // Generate message ID
                'sent',
                contactId,
                contactName,
                textResponse,
                true, // wasAutoReplied
                textResponse
            )
        }

        log('AI', `Generated reply (sentiment: ${sentiment}, product: ${productIntent || 'none'})`)

        return {
            text: textResponse,
            sentiment,
            productIntent,
            topic: detectedTopic
        }

    } catch (error) {
        log('ERROR', `AI generation failed: ${error}`)
        return null
    }
}

function detectSentiment(text: string): 'low' | 'medium' | 'high' {
    const lowerText = text.toLowerCase()

    const highIndicators = ['urgent', 'angry', 'frustrated', 'terrible', 'worst', 'hate', 'ridiculous', 'unacceptable', 'immediately', '!!!']
    const mediumIndicators = ['disappointed', 'confused', 'waiting', 'problem', 'issue', 'wrong', 'late', 'delayed']

    if (highIndicators.some(indicator => lowerText.includes(indicator))) {
        return 'high'
    }

    if (mediumIndicators.some(indicator => lowerText.includes(indicator))) {
        return 'medium'
    }

    return 'low'
}

function detectProductIntent(text: string): string | undefined {
    // Simple keyword extraction - in production, use NER or AI tool call
    const productPatterns = [
        /(?:about|buy|purchase|order|price of|cost of|interested in)\s+(?:the\s+)?(\w+(?:\s+\w+)?)/i,
        /(?:your|the)\s+(\w+(?:\s+\w+)?)\s+(?:product|service|plan|package)/i
    ]

    for (const pattern of productPatterns) {
        const match = text.match(pattern)
        if (match?.[1]) {
            return match[1].trim()
        }
    }

    return undefined
}

export async function analyzeMessageForLead(
    message: string,
    _reply: string
): Promise<{ isLead: boolean; product?: string }> {
    // FR-013: Product Intent Detection
    // Check if the conversation indicates a potential lead

    const buyingSignals = ['interested', 'buy', 'purchase', 'order', 'how much', 'price', 'cost', 'available', 'stock']
    const lowerMessage = message.toLowerCase()

    const hasSignal = buyingSignals.some(signal => lowerMessage.includes(signal))
    const product = detectProductIntent(message)

    if (hasSignal && product) {
        log('INFO', `Lead detected for product: ${product}`)
        return { isLead: true, product }
    }

    return { isLead: false }
}
