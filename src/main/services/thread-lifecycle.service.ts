import { getThreadState, updateThreadState } from '../db'
import { log } from '../logger'
import type {
    ConversationJudgeResult,
    MoodTrend,
    ThreadLifecycleState
} from '../../shared/types'

const PAUSE_EXPIRY_MS = 10 * 24 * 60 * 60 * 1000

function buildDefaultState(contactId: string): ThreadLifecycleState {
    return {
        contactId,
        status: 'active',
        rollingMoodTrend: 'unknown',
        lastSessionState: 'fresh_day'
    }
}

function summarizeJudge(result: ConversationJudgeResult): string {
    const reasons = [result.continuityReason, result.toneGuidance, result.handoverReason]
        .filter(Boolean)
        .join(' | ')

    return [
        `session=${result.sessionState}`,
        `mood=${result.primaryMood} (${result.moodConfidence.toFixed(2)})`,
        `auto=${result.shouldAutoReply}`,
        `draft=${result.shouldCreateDraft}`,
        `pause=${result.shouldPauseThread}`,
        reasons
    ].filter(Boolean).join('; ')
}

function classifyMoodPolarity(mood?: string): 'positive' | 'negative' | 'neutral' {
    const normalized = (mood || '').toLowerCase()

    if (['angry', 'frustrated', 'sad', 'anxious', 'confused', 'upset', 'hurt'].includes(normalized)) {
        return 'negative'
    }

    if (['happy', 'playful', 'affectionate', 'excited', 'warm', 'curious'].includes(normalized)) {
        return 'positive'
    }

    return 'neutral'
}

function deriveMoodTrend(previousMood?: string, nextMood?: string): MoodTrend {
    const previousPolarity = classifyMoodPolarity(previousMood)
    const nextPolarity = classifyMoodPolarity(nextMood)

    if (previousPolarity === 'neutral' || nextPolarity === 'neutral' || previousPolarity === nextPolarity) {
        return 'steady'
    }

    if (previousPolarity === 'positive' && nextPolarity === 'negative') {
        return 'escalating'
    }

    if (previousPolarity === 'negative' && nextPolarity === 'positive') {
        return 'de_escalating'
    }

    return 'unknown'
}

class ThreadLifecycleService {
    async getState(contactId: string): Promise<ThreadLifecycleState> {
        const state = (await getThreadState(contactId)) || buildDefaultState(contactId)
        return await this.expirePausedStateIfNeeded(state)
    }

    async recordIncoming(contactId: string, timestamp = Date.now()): Promise<ThreadLifecycleState> {
        const state = await this.getState(contactId)
        return await updateThreadState(contactId, {
            ...state,
            lastIncomingAt: timestamp
        })
    }

    async recordOwnerOutgoing(contactId: string, timestamp = Date.now()): Promise<ThreadLifecycleState> {
        const state = await this.getState(contactId)

        const updates: Partial<ThreadLifecycleState> = {
            lastOwnerOutgoingAt: timestamp
        }

        if (state.status === 'paused') {
            updates.status = 'active'
            updates.pausedAt = undefined
            updates.pauseReason = undefined
            updates.lastSessionState = 'continuing'
            log('INFO', `[ThreadLifecycle] Reactivated paused thread for ${contactId} after owner follow-up`)
        }

        return await updateThreadState(contactId, updates)
    }

    async recordAutoReply(
        contactId: string,
        judgeResult: ConversationJudgeResult,
        timestamp = Date.now()
    ): Promise<ThreadLifecycleState> {
        const state = await this.getState(contactId)

        return await updateThreadState(contactId, {
            ...state,
            status: state.status === 'dead' ? 'dead' : 'active',
            lastAutoReplyAt: timestamp,
            lastJudgeSummary: summarizeJudge(judgeResult),
            rollingPrimaryMood: judgeResult.primaryMood,
            rollingMoodConfidence: judgeResult.moodConfidence,
            rollingMoodTrend: deriveMoodTrend(state.rollingPrimaryMood, judgeResult.primaryMood),
            lastSessionState: judgeResult.sessionState === 'unresolved'
                ? 'continuing'
                : judgeResult.sessionState
        })
    }

    async updateJudgeSnapshot(
        contactId: string,
        judgeResult: ConversationJudgeResult
    ): Promise<ThreadLifecycleState> {
        const state = await this.getState(contactId)

        return await updateThreadState(contactId, {
            ...state,
            lastJudgeSummary: summarizeJudge(judgeResult),
            rollingPrimaryMood: judgeResult.primaryMood,
            rollingMoodConfidence: judgeResult.moodConfidence,
            rollingMoodTrend: deriveMoodTrend(state.rollingPrimaryMood, judgeResult.primaryMood),
            lastSessionState: judgeResult.sessionState
        })
    }

    async pauseThread(
        contactId: string,
        reason: string,
        judgeResult: ConversationJudgeResult,
        timestamp = Date.now()
    ): Promise<ThreadLifecycleState> {
        log('INFO', `[ThreadLifecycle] Pausing thread ${contactId}: ${reason}`)

        return await updateThreadState(contactId, {
            contactId,
            status: 'paused',
            pausedAt: timestamp,
            deadAt: undefined,
            pauseReason: reason,
            lastJudgeSummary: summarizeJudge(judgeResult),
            rollingPrimaryMood: judgeResult.primaryMood,
            rollingMoodConfidence: judgeResult.moodConfidence,
            rollingMoodTrend: 'steady',
            lastSessionState: 'paused'
        })
    }

    async markDead(contactId: string, reason: string, timestamp = Date.now()): Promise<ThreadLifecycleState> {
        log('INFO', `[ThreadLifecycle] Marking thread ${contactId} as dead: ${reason}`)

        return await updateThreadState(contactId, {
            contactId,
            status: 'dead',
            deadAt: timestamp,
            pauseReason: reason,
            lastJudgeSummary: reason,
            lastSessionState: 'dead'
        })
    }

    getPauseExpiryMs(): number {
        return PAUSE_EXPIRY_MS
    }

    formatJudgeSummary(result: ConversationJudgeResult): string {
        return summarizeJudge(result)
    }

    private async expirePausedStateIfNeeded(state: ThreadLifecycleState): Promise<ThreadLifecycleState> {
        if (state.status !== 'paused' || !state.pausedAt) {
            return state
        }

        const ownerFollowedUp = !!state.lastOwnerOutgoingAt && state.lastOwnerOutgoingAt > state.pausedAt
        const pauseExpired = (Date.now() - state.pausedAt) >= PAUSE_EXPIRY_MS

        if (!ownerFollowedUp && pauseExpired) {
            return await this.markDead(
                state.contactId,
                state.pauseReason || 'Paused thread expired without owner follow-up'
            )
        }

        return state
    }
}

export const threadLifecycleService = new ThreadLifecycleService()
