import { threadLifecycleService } from './thread-lifecycle.service'

// Legacy compatibility wrapper around the persisted thread lifecycle state.
export const sessionManager = {
    async getActiveSession(contactId: string) {
        return await threadLifecycleService.getState(contactId)
    },

    async updateSessionTopic(contactId: string, topic: string | undefined): Promise<void> {
        await threadLifecycleService.updateJudgeSnapshot(contactId, {
            primaryMood: 'neutral',
            moodConfidence: 0,
            sessionState: 'continuing',
            continuityReason: topic ? `Legacy topic update: ${topic}` : 'Legacy session touch',
            toneGuidance: 'Legacy session manager compatibility path.',
            styleCuesToMirror: [],
            clichesToAvoid: [],
            shouldAutoReply: true,
            shouldCreateDraft: false,
            shouldPauseThread: false
        })
    },

    async touchSession(contactId: string): Promise<void> {
        await threadLifecycleService.recordIncoming(contactId, Date.now())
    }
}
