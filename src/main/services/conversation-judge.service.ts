import { z } from 'zod'
import { generateModelText } from './llm-text.service'
import { log } from '../logger'
import type {
    ConversationJudgeResult,
    ConversationSessionState,
    GlobalStyle,
    Settings,
    ThreadLifecycleState
} from '../../shared/types'

const FRESH_DAY_GAP_MS = 12 * 60 * 60 * 1000
const OWNER_REPLY_BLOCK_MS = 5 * 60 * 1000

const judgeSchema = z.object({
    primaryMood: z.string(),
    moodConfidence: z.number().min(0).max(1),
    sessionState: z.enum(['fresh_day', 'continuing', 'unresolved']),
    continuityReason: z.string(),
    toneGuidance: z.string(),
    styleCuesToMirror: z.array(z.string()).nullish().transform(value => value ?? []),
    clichesToAvoid: z.array(z.string()).nullish().transform(value => value ?? []),
    shouldAutoReply: z.boolean(),
    shouldCreateDraft: z.boolean(),
    shouldPauseThread: z.boolean(),
    handoverReason: z.string().nullish().transform(value => value ?? undefined)
})

type HistoryItem = {
    role: 'user' | 'model'
    content: string
}

export interface ConversationJudgeInput {
    currentIncomingBatch: string
    currentIncomingAt: number
    recentThreadHistory: HistoryItem[]
    ownerReplyHistory: string[]
    rollingState: ThreadLifecycleState
    styleProfile?: GlobalStyle
    settings: Settings
}

type OwnerReplyWindowState = {
    hasRecentOwnerReply: boolean
    contactRepliedAfterOwner: boolean
    shouldBlockAutoReply: boolean
}

function normalizeTextList(values: string[] | undefined, limit = 6): string[] {
    return Array.from(new Set((values || []).map(value => value.trim()).filter(Boolean))).slice(0, limit)
}

function isDifferentDay(previousTimestamp: number, currentTimestamp: number): boolean {
    const previous = new Date(previousTimestamp)
    const current = new Date(currentTimestamp)

    return previous.getFullYear() !== current.getFullYear()
        || previous.getMonth() !== current.getMonth()
        || previous.getDate() !== current.getDate()
}

function getOwnerReplyWindowState(
    input: ConversationJudgeInput,
    now: number
): OwnerReplyWindowState {
    const lastOwnerOutgoingAt = input.rollingState.lastOwnerOutgoingAt
    const hasRecentOwnerReply = input.ownerReplyHistory.length > 0 && !!lastOwnerOutgoingAt

    if (!hasRecentOwnerReply || !lastOwnerOutgoingAt) {
        return {
            hasRecentOwnerReply: false,
            contactRepliedAfterOwner: false,
            shouldBlockAutoReply: false
        }
    }

    const contactRepliedAfterOwner = input.currentIncomingAt > lastOwnerOutgoingAt
    const withinQuietWindow = (now - lastOwnerOutgoingAt) < OWNER_REPLY_BLOCK_MS

    return {
        hasRecentOwnerReply,
        contactRepliedAfterOwner,
        shouldBlockAutoReply: withinQuietWindow && !contactRepliedAfterOwner
    }
}

function applyOwnerReplyGuard(
    result: ConversationJudgeResult,
    ownerReplyWindow: OwnerReplyWindowState
): ConversationJudgeResult {
    if (result.shouldPauseThread || result.shouldCreateDraft) {
        return result
    }

    if (ownerReplyWindow.shouldBlockAutoReply) {
        return {
            ...result,
            shouldAutoReply: false,
            continuityReason: 'You already answered a moment ago, so automation stayed out of the way.',
            toneGuidance: 'Stay silent unless the contact sends something new after the owner reply.',
            handoverReason: 'You already replied a moment ago, so I stayed quiet.'
        }
    }

    if (ownerReplyWindow.contactRepliedAfterOwner && !result.shouldAutoReply) {
        return {
            ...result,
            shouldAutoReply: true,
            handoverReason: undefined,
            continuityReason: 'The contact replied after your last message, so this should continue naturally.',
            toneGuidance: 'Reply like the thread is already in motion. No reset-style opener.'
        }
    }

    return result
}

function getSensitivityProfile(sensitivity: Settings['moodDetection']['sensitivity']): {
    subtleSignalThreshold: number
    description: string
} {
    switch (sensitivity) {
        case 'low':
            return { subtleSignalThreshold: 3, description: 'Only react to strong unresolved or mood signals.' }
        case 'high':
            return { subtleSignalThreshold: 1, description: 'React to subtle unresolved or mood cues quickly.' }
        default:
            return { subtleSignalThreshold: 2, description: 'Balance caution with continuity.' }
    }
}

function buildFallbackResult(
    input: ConversationJudgeInput,
    now: number
): ConversationJudgeResult {
    const state = input.rollingState
    const text = input.currentIncomingBatch.toLowerCase()
    const sensitivity = getSensitivityProfile(input.settings.moodDetection.sensitivity)
    const ownerReplyWindow = getOwnerReplyWindowState(input, now)
    const strongUnresolvedSignals = [
        'still',
        'again',
        'not answered',
        'you missed',
        'confused',
        'what do you mean',
        'i do not get it',
        '???',
        '??'
    ]
    const subtleSignals = [
        'wait',
        'so',
        'then',
        'okay but',
        'why though',
        'hmm',
        'alright but'
    ]
    const strongSignalCount = strongUnresolvedSignals.filter(signal => text.includes(signal)).length
    const subtleSignalCount = subtleSignals.filter(signal => text.includes(signal)).length
    const humanRequested = input.settings.humanHandoverEnabled
        && ['human', 'real person', 'agent', 'support', 'customer service'].some(signal => text.includes(signal))
    let primaryMood = 'neutral'
    let moodConfidence = 0

    if (input.settings.moodDetection.enabled) {
        if (/(angry|annoyed|frustrated|upset|hate|ridiculous|tired)/.test(text)) {
            primaryMood = 'frustrated'
            moodConfidence = 0.72
        } else if (/(sad|hurt|down|cry|miss you)/.test(text)) {
            primaryMood = 'sad'
            moodConfidence = 0.68
        } else if (/(love|haha|lol|lmao|excited|great|amazing)/.test(text)) {
            primaryMood = 'warm'
            moodConfidence = 0.65
        } else if (/\?/.test(text)) {
            primaryMood = 'curious'
            moodConfidence = 0.58
        } else {
            primaryMood = 'neutral'
            moodConfidence = 0.5
        }
    } else {
        primaryMood = 'unknown'
        moodConfidence = 0
    }

    const lastTouch = state.lastOwnerOutgoingAt || state.lastAutoReplyAt || state.lastIncomingAt || 0
    const idleMs = lastTouch ? now - lastTouch : Number.POSITIVE_INFINITY
    const freshDay = !lastTouch || (idleMs >= FRESH_DAY_GAP_MS && isDifferentDay(lastTouch, now))
    const unresolved = humanRequested
        || strongSignalCount > 0
        || subtleSignalCount >= sensitivity.subtleSignalThreshold
        || state.lastSessionState === 'unresolved'

    const sessionState: ConversationSessionState = unresolved
        ? 'unresolved'
        : freshDay
            ? 'fresh_day'
            : 'continuing'

    let continuityReason = freshDay
        ? 'A new day and a long pause make this feel like a fresh session.'
        : 'Recent activity suggests this is the same ongoing thread.'

    if (unresolved) {
        continuityReason = humanRequested
            ? 'The contact explicitly asked for a human handoff.'
            : 'The message reads like an unresolved follow-up that needs owner review.'
    }

    const shouldPauseThread = unresolved
    const shouldCreateDraft = unresolved
    const shouldAutoReply = !unresolved && !ownerReplyWindow.shouldBlockAutoReply

    if (ownerReplyWindow.shouldBlockAutoReply && !unresolved) {
        continuityReason = 'You already answered a moment ago, so automation stayed out of the way.'
    } else if (ownerReplyWindow.contactRepliedAfterOwner && !unresolved) {
        continuityReason = 'The contact replied after your last message, so this should continue naturally.'
    }

    return applyOwnerReplyGuard({
        primaryMood,
        moodConfidence,
        sessionState,
        continuityReason,
        toneGuidance: unresolved
            ? 'Keep the draft grounded, specific, and continuity-aware. Do not use fake empathy.'
            : freshDay
                ? 'Use a light opener, then get to the point quickly.'
                : 'Reply like the thread is already in motion. No reset-style opener.',
        styleCuesToMirror: normalizeTextList([
            input.styleProfile?.patterns.sentenceStyle ? `${input.styleProfile.patterns.sentenceStyle} sentences` : '',
            input.styleProfile?.patterns.emojiUsage && input.styleProfile.patterns.emojiUsage !== 'none'
                ? `${input.styleProfile.patterns.emojiUsage} emoji usage`
                : '',
            ...(input.styleProfile?.vocabulary || []).slice(0, 2)
        ]),
        clichesToAvoid: normalizeTextList([
            'How can I help you?',
            'I understand how you feel',
            'Thanks for reaching out',
            ...(input.styleProfile?.bannedPhrases || [])
        ]),
        shouldAutoReply,
        shouldCreateDraft,
        shouldPauseThread,
        handoverReason: humanRequested ? 'Contact requested a human response' : (unresolved ? 'Judge flagged uncertainty' : undefined)
    }, ownerReplyWindow)
}

function extractJsonObject(text: string): string | null {
    const start = text.indexOf('{')
    const end = text.lastIndexOf('}')

    if (start === -1 || end === -1 || end <= start) {
        return null
    }

    return text.slice(start, end + 1)
}

class ConversationJudgeService {
    async judge(input: ConversationJudgeInput): Promise<ConversationJudgeResult> {
        const state = input.rollingState

        if (state.status === 'dead') {
            return {
                primaryMood: 'blocked',
                moodConfidence: 1,
                sessionState: 'dead',
                continuityReason: 'This thread is permanently excluded from automation.',
                toneGuidance: 'Do not reply.',
                styleCuesToMirror: [],
                clichesToAvoid: [],
                shouldAutoReply: false,
                shouldCreateDraft: false,
                shouldPauseThread: false,
                handoverReason: state.pauseReason || 'Thread is dead'
            }
        }

        if (state.status === 'paused') {
            return {
                primaryMood: state.rollingPrimaryMood || 'paused',
                moodConfidence: state.rollingMoodConfidence || 1,
                sessionState: 'paused',
                continuityReason: 'This thread is paused and can only be reactivated by an owner follow-up.',
                toneGuidance: 'Do not reply.',
                styleCuesToMirror: [],
                clichesToAvoid: [],
                shouldAutoReply: false,
                shouldCreateDraft: false,
                shouldPauseThread: false,
                handoverReason: state.pauseReason || 'Thread is paused'
            }
        }

        const now = Date.now()
        const fallback = buildFallbackResult(input, now)
        const ownerReplyWindow = getOwnerReplyWindowState(input, now)

        if (!input.settings.moodDetection.enabled) {
            return fallback
        }

        const sensitivity = getSensitivityProfile(input.settings.moodDetection.sensitivity)
        const systemPrompt = [
            'You are a conversation judge for a WhatsApp auto-reply bot.',
            'Return exactly one JSON object and nothing else.',
            'The JSON must follow this contract:',
            '{"primaryMood":"string","moodConfidence":0..1,"sessionState":"fresh_day|continuing|unresolved","continuityReason":"string","toneGuidance":"string","styleCuesToMirror":["..."],"clichesToAvoid":["..."],"shouldAutoReply":true|false,"shouldCreateDraft":true|false,"shouldPauseThread":true|false,"handoverReason":"optional string"}',
            'Rules:',
            '- Favor continuity. Only mark fresh_day when it genuinely feels like a new session.',
            '- Use unresolved when uncertainty, emotional risk, or unresolved context makes auto-reply unsafe.',
            '- A recent owner reply only blocks auto-reply during a short quiet window when the current incoming batch predates that owner reply.',
            '- If the contact has sent a new message after the owner reply, treat it as a continuing thread and do not block just because owner history exists.',
            '- No canned assistant phrasing in tone guidance.',
            '- Style cues must be grounded in the provided style profile or message history.',
            '- Avoid cliches and fake empathy.',
            `Sensitivity mode: ${input.settings.moodDetection.sensitivity}. ${sensitivity.description}`
        ].join('\n')

        const userPrompt = [
            `Current incoming batch:\n${input.currentIncomingBatch}`,
            `Current incoming batch timestamp:\n${input.currentIncomingAt}`,
            `Recent thread history:\n${input.recentThreadHistory.map(item => `${item.role}: ${item.content}`).join('\n') || 'None'}`,
            `Owner reply history:\n${input.ownerReplyHistory.join('\n') || 'None'}`,
            `Rolling state:\n${JSON.stringify(input.rollingState, null, 2)}`,
            `Style profile:\n${JSON.stringify({
                vocabulary: input.styleProfile?.vocabulary || [],
                bannedPhrases: input.styleProfile?.bannedPhrases || [],
                patterns: input.styleProfile?.patterns || null,
                sampleMessages: (input.styleProfile?.sampleMessages || []).slice(0, 5)
            }, null, 2)}`
        ].join('\n\n')

        try {
            const responseText = await generateModelText(systemPrompt, userPrompt)
            const jsonText = extractJsonObject(responseText)

            if (!jsonText) {
                throw new Error('Judge response did not contain JSON')
            }

            const parsed = judgeSchema.parse(JSON.parse(jsonText))

            return applyOwnerReplyGuard({
                ...parsed,
                styleCuesToMirror: normalizeTextList(parsed.styleCuesToMirror),
                clichesToAvoid: normalizeTextList(parsed.clichesToAvoid)
            }, ownerReplyWindow)
        } catch (error) {
            const errorMessage = error instanceof Error ? error.message : String(error)
            log('WARN', `[Judge] Falling back to heuristic judge for ${input.rollingState.contactId}: ${errorMessage}`)
            log('DEBUG', `[Judge] Fallback context: ${JSON.stringify({
                currentIncomingAt: input.currentIncomingAt,
                stateStatus: input.rollingState.status,
                recentThreadHistoryCount: input.recentThreadHistory.length,
                ownerReplyHistoryCount: input.ownerReplyHistory.length,
                incomingPreview: input.currentIncomingBatch.slice(0, 120)
            })}`)
            return fallback
        }
    }
}

export const conversationJudgeService = new ConversationJudgeService()
