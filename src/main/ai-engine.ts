import { retrieveContext } from './knowledge-base'
import { getSettings, getCatalog } from './db'
import { log } from './logger'
import { generateModelText, generateMultimodalReplyPackage } from './services/llm-text.service'
import type { MultimodalAttachment } from './services/multimodal.service'
import type {
    ConversationJudgeResult,
    GlobalStyle,
    ThreadLifecycleState
} from '../shared/types'

interface AIReplyRequest {
    userMessage: string
    systemPrompt?: string
    history?: { role: 'user' | 'model'; content: string }[]
    memoryHints?: string[]
    multimodalContext?: string
    multimodalAttachments?: MultimodalAttachment[]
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
    mediaMemory?: string
}

type NormalizedAIReplyRequest = Omit<
    AIReplyRequest,
    'systemPrompt' | 'history' | 'memoryHints' | 'multimodalContext' | 'multimodalAttachments' | 'ownerReplyHistory' | 'deliveryMode'
> & {
    systemPrompt: string
    history: { role: 'user' | 'model'; content: string }[]
    memoryHints: string[]
    multimodalContext: string
    multimodalAttachments: MultimodalAttachment[]
    ownerReplyHistory: string[]
    deliveryMode: 'auto_reply' | 'draft'
}

function normalizeAIReplyRequest(request: AIReplyRequest): NormalizedAIReplyRequest {
    return {
        systemPrompt: '',
        history: [],
        memoryHints: [],
        multimodalContext: '',
        multimodalAttachments: [],
        ownerReplyHistory: [],
        deliveryMode: 'auto_reply',
        ...request
    }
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

/**
 * Detects if the message contains an opinion, stance, or emotional take.
 * These should NEVER be short-ack'd — they deserve real engagement.
 */
function hasOpinionOrStance(text: string): boolean {
    const opinionWords = [
        'mad', 'crazy', 'wild', 'sad', 'bad', 'good', 'love', 'hate',
        'true', 'false', 'real', 'fake', 'unrealistic', 'terrible',
        'amazing', 'beautiful', 'ugly', 'wrong', 'right', 'stupid',
        'smart', 'funny', 'scary', 'annoying', 'ridiculous', 'disgusting',
        'people', 'always', 'never', 'everyone', 'nobody', 'think',
        'agree', 'disagree', 'wish', 'hope', 'feel', 'believe'
    ]

    return opinionWords.some(word => {
        const regex = new RegExp(`\\b${word}\\b`, 'i')
        return regex.test(text)
    })
}

/**
 * Detects "conversational mode" — mid-conversation casual banter that
 * isn't a standalone reaction but also doesn't need a full essay response.
 * Returns 'short_ack' | 'conversational' | 'full'
 */
function getReplyMode(
    userMessage: string,
    sentiment: 'low' | 'medium' | 'high',
    ownerReplyHistory: string[]
): 'short_ack' | 'conversational' | 'full' {
    const lowerText = userMessage.toLowerCase().trim()

    if (!lowerText || sentiment !== 'low') {
        return 'full'
    }

    if (hasExplicitQuestion(lowerText) || isTransactionalOrRequest(lowerText)) {
        return 'full'
    }

    // If the message contains an opinion or stance, never short-ack it
    if (hasOpinionOrStance(lowerText)) {
        // If owner has been chatting, match their energy (conversational)
        return ownerReplyHistory.length > 0 ? 'conversational' : 'full'
    }

    const wordCount = countWords(lowerText)

    // Only truly standalone reactions get short-ack'd
    // These are messages with NO substance — just pure reaction
    const pureReactions = [
        'lol', 'loll', 'lmao', 'lmfao', 'haha', 'hehe', 'hihi',
        'ok', 'okay', 'k', 'kk', 'alright', 'aight',
        'oh', 'ohh', 'ohhh', 'hmm', 'hmmm', 'ah', 'ahh',
        'nice', 'cool', 'bet', 'wow', 'omg', 'damn', 'sheesh',
        'fr', 'ikr', 'smh', 'nah'
    ]

    // Pure standalone reaction: 1-2 words, ALL words are reaction words or emoji
    if (wordCount <= 2) {
        const words = lowerText.replace(/[^\w\s]/g, '').split(/\s+/).filter(Boolean)
        const allReactions = words.every(w => pureReactions.includes(w))
        if (allReactions) return 'short_ack'
    }

    // If it's short (3-6 words) and casual but owner has been active,
    // use conversational mode — match energy, don't parrot
    if (wordCount <= 6 && ownerReplyHistory.length > 0) {
        return 'conversational'
    }

    // Short messages without opinion that aren't pure reactions
    if (wordCount <= 3) {
        return 'short_ack'
    }

    return 'full'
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

function normalizeForReuseCheck(text: string): string {
    return text
        .toLowerCase()
        .replace(/\[[^\]]+\]/g, ' ')
        .replace(/[^\w\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
}

function isTooSimilarToPriorReply(reply: string, priorReplies: string[]): boolean {
    if (countWords(reply) < 3) {
        return false
    }

    const normalizedReply = normalizeForReuseCheck(reply)
    if (!normalizedReply) {
        return false
    }

    return priorReplies.some(priorReply => {
        const normalizedPrior = normalizeForReuseCheck(priorReply)

        if (!normalizedPrior || normalizedPrior.length < 8) {
            return false
        }

        return normalizedReply === normalizedPrior
            || normalizedReply.includes(normalizedPrior)
            || normalizedPrior.includes(normalizedReply)
    })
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
- Examples:
  - Incoming: "lol fr" -> Reply: "fr 😂"
  - Incoming: "that's wild" -> Reply: "no cap"
  - Incoming: "haha okay" -> Reply: "bet 😂"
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

async function rewriteAsFreshReply(
    fullSystemPrompt: string,
    userMessage: string,
    originalReply: string,
    priorReplies: string[]
): Promise<string> {
    const rewriteSystemPrompt = [
        fullSystemPrompt,
        `
FRESH REPLY REWRITE:
- The draft below repeats or continues one of the owner's earlier replies too closely.
- Write a fresh reply to the latest incoming message.
- Match tone and brevity, but not wording.
- Do not repeat, quote, or lightly paraphrase any prior owner reply.
- Respond to the latest incoming message first.
`
    ].join('\n')

    const rewriteUserPrompt = [
        `Latest incoming message: ${userMessage}`,
        `Draft that is too similar to an earlier reply: ${originalReply}`,
        `Prior owner replies to avoid reusing:\n${priorReplies.slice(0, 6).map(reply => `- ${reply}`).join('\n')}`,
        'Rewrite the draft so it feels natural and new.'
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
    const normalizedRequest = normalizeAIReplyRequest(request)
    const {
        userMessage,
        systemPrompt,
        history,
        memoryHints,
        multimodalContext,
        multimodalAttachments,
        styleContext,
        judgeResult,
        threadState,
        ownerReplyHistory,
        deliveryMode
    } = normalizedRequest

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
        const replyMode = getReplyMode(userMessage, sentiment, ownerReplyHistory)

        const { botName, currency, edition } = settings
        const profile = settings.businessProfile
        const styleBlock = buildStyleBlock(styleContext, judgeResult)

        const catalogBlock = catalog.length > 0
            ? `\n--- PRODUCT CATALOG ---\n${catalog.map(c => `- ${c.name} (${currency}${c.price.toLocaleString()}): ${c.inStock ? 'In Stock' : 'Out of Stock'}`).join('\n')}\n--- END PRODUCT CATALOG ---\n`
            : ''

        const contextBlock = context.length > 0
            ? `\n--- KNOWLEDGE ---\n${context.join('\n\n')}\n--- END KNOWLEDGE ---\n`
            : ''

        const memoryHintsBlock = memoryHints.length > 0
            ? `\n--- RELEVANT EARLIER CONTEXT ---\n${memoryHints.map(hint => `- ${hint}`).join('\n')}\nUse this only as background context when helpful. Do not quote it or continue it as if it were the latest turn.\n--- END RELEVANT EARLIER CONTEXT ---\n`
            : ''

        const ownerHistoryBlock = ownerReplyHistory.length > 0
            ? `\n--- RECENT OWNER STYLE REFERENCES ---\n${ownerReplyHistory.slice(0, 5).map(message => `- ${message}`).join('\n')}\nUse these only to calibrate tone, brevity, and vocabulary. Do not repeat them verbatim, continue an old thought, or reuse the same line.\n--- END RECENT OWNER STYLE REFERENCES ---\n`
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
Write like the owner would naturally text in this chat.
Do not present yourself as an AI.
Respond to the latest incoming message first.
Use past owner messages only as style reference, never as lines to repeat.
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

        // ========== SITUATIONAL GUIDANCE ==========
        // Three modes instead of two:
        let situationalGuidanceBlock = ''

        if (replyMode === 'short_ack') {
            situationalGuidanceBlock = `
MINIMAL REACTION MODE:
- This is a standalone reaction with no real content to engage with.
- Reply with 1-4 words maximum. A reaction, not a conversation.
- No questions. No new topics. No advice.
- Examples: "lol", "fr", "😂", "bet"
`
        } else if (replyMode === 'conversational') {
            situationalGuidanceBlock = `
CONVERSATIONAL MODE:
- This is casual mid-conversation banter.
- Reply naturally like a friend would - 1 to 2 sentences max.
- Match the owner's tone and brevity, not the exact wording of any earlier reply.
- Add a fresh reaction or take. Do not just agree, echo, or continue an unfinished earlier line.
- Focus on the latest incoming message, then keep the thread moving naturally.
- Do not end with a question unless the contact asked a question or explicitly requested help.
- No assistant-speak. No motivational quotes. No over-explaining.
`
        } else {
            situationalGuidanceBlock = `
FULL REPLY MODE:
- This message needs a substantive reply.
- Answer the contact's topic directly and clearly.
- Match the contact's message length proportionally.
- Use 1 to 3 sentences unless the topic genuinely requires more.
- If product catalog or knowledge context matches, use it. Otherwise rely on conversation context.
- Do not end with a question unless the contact asked a question or explicitly requested help.
`
        }

        const fullSystemPrompt = [
            baseIdentityPrompt,
            customInstructions ? `\n--- CUSTOM RULES ---\n${customInstructions}\n--- END CUSTOM RULES ---\n` : '',
            systemPrompt,
            styleBlock,
            judgeBlock,
            deliveryBlock,
            catalogBlock,
            contextBlock,
            memoryHintsBlock,
            ownerHistoryBlock,
            multimodalBlock,
            situationalGuidanceBlock,
            `
FINAL RULES:
1. Produce only the reply text. Nothing else.
2. No canned assistant phrases. Avoid "How can I help?", "I understand how you feel", "Thanks for reaching out", and similar boilerplate.
3. No fake empathy. No motivational padding. Be human, direct, and grounded.
4. Follow the latest incoming message first. Earlier replies are context, not templates.
5. Match tone and brevity from prior owner replies, but never reuse a whole line or lightly paraphrase one.
6. If session state is fresh_day, a light opener is allowed, but keep it brief.
7. Match the LENGTH of the contact's message. Short message → short reply. Long message → proportionate reply.
8. Use ${currency} for prices.
9. Do NOT parrot or echo the contact's exact words back to them. Say something original that adds to the conversation.
10. Do NOT end with a question unless the contact asked a question or explicitly requested help.
11. Never continue an older owner message as if it were the next line in the thread.
`
        ].join('\n')

        const conversationMessages = buildConversationMessages(history, userMessage)
        let mediaMemory = ''
        let cleanedResponse = ''

        if (multimodalAttachments.length > 0) {
            const multimodalResult = await generateMultimodalReplyPackage(
                fullSystemPrompt,
                userMessage,
                multimodalAttachments,
                conversationMessages
            )
            cleanedResponse = multimodalResult.reply.trim()
            mediaMemory = multimodalResult.memoryRecord.trim()
        } else {
            const textResponse = await generateModelText(fullSystemPrompt, userMessage, {
                conversationHistory: conversationMessages
            })
            cleanedResponse = textResponse.trim()
        }

        // Only rewrite for short-ack mode, and only for truly standalone reactions
        if (replyMode === 'short_ack' && isOverreachingForShortAck(cleanedResponse)) {
            cleanedResponse = await rewriteAsShortAcknowledgement(fullSystemPrompt, userMessage, cleanedResponse)
        }

        const priorReplyCandidates = [
            ...history.filter(item => item.role === 'model').map(item => item.content),
            ...ownerReplyHistory
        ]

        if (isTooSimilarToPriorReply(cleanedResponse, priorReplyCandidates)) {
            cleanedResponse = await rewriteAsFreshReply(
                fullSystemPrompt,
                userMessage,
                cleanedResponse,
                priorReplyCandidates
            )
        }

        cleanedResponse = cleanedResponse.trim()

        if (!cleanedResponse) {
            return null
        }

        const productIntent = detectProductIntent(userMessage)

        if (edition === 'personal' && normalizedRequest.contactId) {
            log('AI', `Generated ${deliveryMode} reply (mode: ${replyMode}) for ${normalizedRequest.contactId} (sentiment: ${sentiment}, product: ${productIntent || 'none'})`)
        } else {
            log('AI', `Generated ${deliveryMode} reply (mode: ${replyMode}) (sentiment: ${sentiment}, product: ${productIntent || 'none'})`)
        }

        return {
            text: cleanedResponse,
            sentiment,
            productIntent,
            mediaMemory
        }
    } catch (error) {
        log('ERROR', `AI generation failed: ${error}`)
        return null
    }
}

/**
 * Build conversation messages array for multi-turn API calls.
 * This gives the model proper conversational context instead of
 * flat text in the system prompt.
 */
function buildConversationMessages(
    history: { role: 'user' | 'model'; content: string }[],
    currentMessage: string
): { role: 'user' | 'assistant'; content: string }[] {
    const messages: { role: 'user' | 'assistant'; content: string }[] = []

    for (const item of history.slice(-10)) {
        messages.push({
            role: item.role === 'user' ? 'user' : 'assistant',
            content: item.content
        })
    }

    messages.push({ role: 'user', content: currentMessage })
    return messages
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
