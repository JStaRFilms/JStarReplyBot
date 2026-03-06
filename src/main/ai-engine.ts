import { retrieveContext } from './knowledge-base'
import { getSettings, getCatalog } from './db'
import { log } from './logger'
import { generateModelText } from './services/llm-text.service'
import type {
    ConversationJudgeResult,
    GlobalStyle,
    ThreadLifecycleState
} from '../shared/types'

interface AIReplyRequest {
    userMessage: string
    systemPrompt?: string
    history?: { role: 'user' | 'model'; content: string }[]
    multimodalContext?: string
    styleContext?: GlobalStyle
    contactId?: string
    contactName?: string
    judgeResult: ConversationJudgeResult
    threadState: ThreadLifecycleState
    ownerReplyHistory?: string[]
    deliveryMode?: 'auto_reply' | 'draft'
}

interface AIReplyResult {
    text: string
    sentiment: 'low' | 'medium' | 'high'
    productIntent?: string
}

function countWords(text: string): number {
    return text.trim().split(/\s+/).filter(Boolean).length
}

function hasExplicitQuestion(text: string): boolean {
    const trimmed = text.trim().toLowerCase()

    if (!trimmed) {
        return false
    }

    return trimmed.includes('?') || /^(what|why|how|when|where|who|which|did|do|does|can|could|would|will|are|is|am|was|were|should)\b/.test(trimmed)
}

function isTransactionalOrRequest(text: string): boolean {
    const lowerText = text.toLowerCase()

    return /(price|cost|how much|available|stock|order|buy|purchase|send|share|help|need|want|looking for|tell me|explain|where|when|can you|could you|would you|please)/.test(lowerText)
}

function shouldPreferShortAcknowledgement(
    userMessage: string,
    sentiment: 'low' | 'medium' | 'high'
): boolean {
    const lowerText = userMessage.toLowerCase().trim()

    if (!lowerText || sentiment !== 'low' || hasExplicitQuestion(lowerText) || isTransactionalOrRequest(lowerText)) {
        return false
    }

    const wordCount = countWords(lowerText)
    const casualSignals = [
        'lol',
        'loll',
        'lmao',
        'lmfao',
        'haha',
        'hehe',
        'oh',
        'ohh',
        'omg',
        'wow',
        'crazy',
        'wild',
        'damn',
        'bro',
        'bruh',
        'fr',
        'nah',
        'idk',
        "i don't know",
        'saw it online',
        'took it'
    ]

    return wordCount <= 6 || (wordCount <= 14 && casualSignals.some(signal => lowerText.includes(signal)))
}

function isOverreachingForShortAck(reply: string): boolean {
    const trimmed = reply.trim()

    if (!trimmed) {
        return true
    }

    const sentenceCount = trimmed
        .split(/[.!?]+/)
        .map(segment => segment.trim())
        .filter(Boolean).length

    return hasExplicitQuestion(trimmed) || countWords(trimmed) > 8 || sentenceCount > 1
}

async function rewriteAsShortAcknowledgement(
    fullSystemPrompt: string,
    userMessage: string,
    originalReply: string
): Promise<string> {
    const rewriteSystemPrompt = [
        fullSystemPrompt,
        `
SHORT ACKNOWLEDGEMENT REWRITE:
- The incoming message only needs a brief natural reaction.
- Return one short text message the owner could send next.
- Use 2 to 6 words.
- No questions.
- No explanations.
- No advice.
- No new topic.
- No quotation marks.
`
    ].join('\n')

    const rewriteUserPrompt = [
        `Incoming message: ${userMessage}`,
        `Overreaching draft: ${originalReply}`,
        'Rewrite it as a short acknowledgement.'
    ].join('\n')

    const rewritten = (await generateModelText(rewriteSystemPrompt, rewriteUserPrompt)).trim()
    return rewritten || originalReply
}

function buildStyleBlock(styleContext?: GlobalStyle, judgeResult?: ConversationJudgeResult): string {
    const styleLines: string[] = []

    if (styleContext) {
        styleLines.push(`Vocabulary you may reuse if natural: ${styleContext.vocabulary.join(', ') || 'None'}`)
        styleLines.push(`Sentence style: ${styleContext.patterns.sentenceStyle}`)
        styleLines.push(`Emoji usage: ${styleContext.patterns.emojiUsage}`)
        styleLines.push(`Drop final period: ${styleContext.patterns.endsWithPeriod ? 'no' : 'yes'}`)
        styleLines.push(`Known banned phrases: ${styleContext.bannedPhrases.join(', ') || 'None'}`)

        if (styleContext.sampleMessages.length > 0) {
            styleLines.push('Grounding samples:')
            styleLines.push(...styleContext.sampleMessages.slice(0, 5).map(message => `- ${message}`))
        }
    }

    if (judgeResult) {
        styleLines.push(`Judge-approved cues to mirror: ${judgeResult.styleCuesToMirror.join(', ') || 'None'}`)
        styleLines.push(`Judge-approved cliches to avoid: ${judgeResult.clichesToAvoid.join(', ') || 'None'}`)
    }

    if (styleLines.length === 0) {
        return ''
    }

    return `\n--- STYLE PROFILE ---\n${styleLines.join('\n')}\n--- END STYLE PROFILE ---\n`
}

export async function generateAIReply(request: AIReplyRequest): Promise<AIReplyResult | null> {
    const {
        userMessage,
        systemPrompt = '',
        history = [],
        multimodalContext,
        styleContext,
        judgeResult,
        threadState,
        ownerReplyHistory = [],
        deliveryMode = 'auto_reply'
    } = request

    if (threadState.status === 'paused' || threadState.status === 'dead') {
        return null
    }

    try {
        const [context, settings, catalog] = await Promise.all([
            retrieveContext(userMessage),
            getSettings(),
            getCatalog()
        ])
        const sentiment = detectSentiment(userMessage)
        const prefersShortAck = shouldPreferShortAcknowledgement(userMessage, sentiment)

        const { botName, currency, edition } = settings
        const profile = settings.businessProfile
        const styleBlock = buildStyleBlock(styleContext, judgeResult)

        const catalogBlock = catalog.length > 0
            ? `\n--- PRODUCT CATALOG ---\n${catalog.map(c => `- ${c.name} (${currency}${c.price.toLocaleString()}): ${c.inStock ? 'In Stock' : 'Out of Stock'}`).join('\n')}\n--- END PRODUCT CATALOG ---\n`
            : ''

        const contextBlock = context.length > 0
            ? `\n--- KNOWLEDGE ---\n${context.join('\n\n')}\n--- END KNOWLEDGE ---\n`
            : ''

        const historyBlock = history.length > 0
            ? `\n--- RECENT THREAD HISTORY ---\n${history.map(item => `${item.role === 'user' ? 'Contact' : 'Prior reply'}: ${item.content}`).join('\n')}\n--- END THREAD HISTORY ---\n`
            : ''

        const ownerHistoryBlock = ownerReplyHistory.length > 0
            ? `\n--- OWNER REPLY HISTORY ---\n${ownerReplyHistory.slice(0, 5).map(message => `- ${message}`).join('\n')}\n--- END OWNER REPLY HISTORY ---\n`
            : ''

        const multimodalBlock = multimodalContext
            ? `\n--- MEDIA CONTEXT ---\n${multimodalContext}\n--- END MEDIA CONTEXT ---\n`
            : ''

        const judgeBlock = `
--- JUDGE OUTPUT ---
Primary mood: ${judgeResult.primaryMood}
Mood confidence: ${judgeResult.moodConfidence.toFixed(2)}
Session state: ${judgeResult.sessionState}
Continuity reason: ${judgeResult.continuityReason}
Tone guidance: ${judgeResult.toneGuidance}
Should auto reply: ${judgeResult.shouldAutoReply ? 'yes' : 'no'}
Should create draft: ${judgeResult.shouldCreateDraft ? 'yes' : 'no'}
Should pause thread: ${judgeResult.shouldPauseThread ? 'yes' : 'no'}
Handover reason: ${judgeResult.handoverReason || 'None'}
--- END JUDGE OUTPUT ---
`

        const identityMode = settings.identity?.mode || 'assistant'
        const customInstructions = settings.identity?.customInstructions || ''

        const profileBlock = `
Industry: ${profile.industry || 'General'}
Target Audience: ${profile.targetAudience || 'General'}
Tone: ${profile.tone}
Description: ${profile.description || 'None'}
`

        const baseIdentityPrompt = identityMode === 'me'
            ? `
You are the owner of this WhatsApp account.
Write exactly like the owner would write.
Do not present yourself as an AI.
`
            : `
You are ${botName}, a helpful AI assistant working for ${profile.name || 'the owner'}.
${profileBlock}
Identify yourself as an assistant only if asked.
`

        const deliveryBlock = deliveryMode === 'draft'
            ? `
This output is a DRAFT for the owner to review manually.
Write a reply the owner could plausibly send next.
Do not mention uncertainty, drafting, or internal rules.
`
            : `
This output will be sent automatically if it passes runtime checks.
`

        const situationalGuidanceBlock = prefersShortAck
            ? `
CASUAL REACTION MODE:
- The incoming message is a casual update or reaction, not a request for help.
- Prefer a short acknowledgement over a follow-up question.
- Keep it to 2 to 6 words when possible.
- Do not introduce a new topic.
- Do not interrogate the contact.
- Match the energy lightly and naturally.
Examples:
- Incoming: "I don't know saw it online and I took it"
  Better reply: "ohh loll"
- Incoming: "lmaoo that's crazy"
  Better reply: "nah fr"
`
            : ''

        const fullSystemPrompt = [
            systemPrompt,
            baseIdentityPrompt,
            customInstructions ? `\n--- CUSTOM RULES ---\n${customInstructions}\n--- END CUSTOM RULES ---\n` : '',
            styleBlock,
            catalogBlock,
            contextBlock,
            historyBlock,
            ownerHistoryBlock,
            multimodalBlock,
            judgeBlock,
            deliveryBlock,
            situationalGuidanceBlock,
            `
FINAL RULES:
1. Produce only the reply text.
2. No canned assistant phrases. Avoid "How can I help?", "I understand how you feel", "Thanks for reaching out", and similar boilerplate.
3. No fake empathy padding. Be human, direct, and grounded.
4. Mirror slang, cadence, or emoji only when supported by the style profile, judge cues, or thread history.
5. If session state is continuing or unresolved, write like the thread is already in motion. Do not restart the conversation.
6. If session state is fresh_day, a light opener is allowed, but keep it brief.
7. Stay concise unless the contact clearly needs more detail.
8. Use ${currency} for prices.
9. If the contact did not ask a question or request something, do not force a follow-up question.
10. For short casual messages, prefer a reaction or acknowledgement instead of digging for more.
`
        ].join('\n')

        const textResponse = await generateModelText(fullSystemPrompt, userMessage)
        let cleanedResponse = textResponse.trim()

        if (prefersShortAck && isOverreachingForShortAck(cleanedResponse)) {
            cleanedResponse = await rewriteAsShortAcknowledgement(fullSystemPrompt, userMessage, cleanedResponse)
        }

        cleanedResponse = cleanedResponse.trim()

        if (!cleanedResponse) {
            return null
        }

        const productIntent = detectProductIntent(userMessage)

        if (edition === 'personal' && request.contactId) {
            log('AI', `Generated ${deliveryMode} reply for ${request.contactId} (sentiment: ${sentiment}, product: ${productIntent || 'none'})`)
        } else {
            log('AI', `Generated ${deliveryMode} reply (sentiment: ${sentiment}, product: ${productIntent || 'none'})`)
        }

        return {
            text: cleanedResponse,
            sentiment,
            productIntent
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
