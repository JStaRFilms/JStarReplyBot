import { getSession, updateSession } from '../db'
import { SessionState } from '../../shared/types'
import { log } from '../logger'

// 30 minutes session timeout
const SESSION_TIMEOUT_MS = 30 * 60 * 1000

export const sessionManager = {
    async getActiveSession(contactId: string): Promise<SessionState | null> {
        const session = await getSession(contactId)
        if (!session) return null

        // Check timeout
        const now = Date.now()
        if (now - session.lastInteractionTime > SESSION_TIMEOUT_MS) {
            log('INFO', `Session timed out for ${contactId}`)
            // We don't delete it, but we might want to clear the 'currentTopic' 
            // Return it anyway, but consumer should check if it's "fresh" enough for strict context
            // Strategy: Clear topic on timeout
            await updateSession(contactId, {
                currentTopic: undefined,
                lastInteractionTime: now
            })
            return { ...session, currentTopic: undefined, lastInteractionTime: now }
        }

        return session
    },

    async updateSessionTopic(contactId: string, topic: string | undefined): Promise<void> {
        await updateSession(contactId, {
            currentTopic: topic,
            lastInteractionTime: Date.now()
        })
    },

    async touchSession(contactId: string): Promise<void> {
        await updateSession(contactId, {
            lastInteractionTime: Date.now()
        })
    }
}
