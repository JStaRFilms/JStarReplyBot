import { Client, LocalAuth, Message, Contact } from 'whatsapp-web.js'
import { BrowserWindow } from 'electron'
import { app } from 'electron'
import { join } from 'path'
import * as qrcode from 'qrcode'
import { log } from './logger'
import { getSettings, incrementStats, getDrafts as getDbDrafts, addDraft as addDbDraft, removeDraft as removeDbDraft, updateDraft as updateDbDraft, getMessageContext, saveMessageContext } from './db'
import { generateAIReply } from './ai-engine'
import { analyzeMedia, createMultimodalAttachment, type MultimodalAttachment } from './services/multimodal.service'
import { SmartQueueService } from './services/queue.service'
import { embedMessage, getRecentHistory, recallMemory } from './services/conversation-memory.service'
import { conversationJudgeService } from './services/conversation-judge.service'
import { ownerInterceptService } from './services/owner-intercept.service'
import { styleProfileService } from './services/style-profile.service'
import { threadLifecycleService } from './services/thread-lifecycle.service'
import { ContactManagementService } from './services/contact-management.service'
import { analyticsService } from './services/analytics.service'
import { FEATURE_DEFAULTS } from '../shared/config/features'
import type { ConnectionStatus, DraftMessage, QueueProcessedEvent, Settings } from '../shared/types'
import { IPC_CHANNELS } from '../shared/types'

type ReplyEligibility = {
    shouldReply: boolean
    reason?: string
    surfaceInUi?: boolean
}

type BufferedMessage = Message & {
    _multimodalContext?: string
    _multimodalAttachments?: MultimodalAttachment[]
}

export class WhatsAppClient {
    private client: Client | null = null
    private status: ConnectionStatus = 'disconnected'
    private qrCodeDataUrl: string | null = null
    private isRunning = false
    private startPromise: Promise<void> | null = null
    private stopPromise: Promise<void> | null = null
    private needsClientReset = false
    private connectionProbeId = 0
    private unreadPollTimer: NodeJS.Timeout | null = null
    private connectedAtMs = 0
    private seenMessageIds = new Set<string>()
    private seenMessageOrder: string[] = []
    private queueService: SmartQueueService
    private contactManagementService: ContactManagementService
    private automatedOutgoingGuards = new Map<string, { count: number; expiresAt: number }>()

    constructor() {
        this.contactManagementService = ContactManagementService.getInstance()
        this.queueService = new SmartQueueService((channel, data) => this.broadcastToRenderer(channel, data))
        this.initClient()
    }

    private initClient(): void {
        const userDataPath = app.getPath('userData')
        const authPath = join(userDataPath, '.wwebjs_auth')

        this.client = new Client({
            authStrategy: new LocalAuth({
                dataPath: authPath,
                rmMaxRetries: 10
            }),
            puppeteer: {
                headless: true,
                args: [
                    '--no-sandbox',
                    '--disable-setuid-sandbox',
                    '--disable-dev-shm-usage',
                    '--disable-accelerated-2d-canvas',
                    '--no-first-run',
                    '--disable-gpu'
                ]
            }
        })

        this.setupEventHandlers()
    }

    private setupEventHandlers(): void {
        if (!this.client) return

        this.client.on('qr', async (qr) => {
            log('INFO', 'QR Code received, waiting for scan...')
            this.status = 'qr_ready'
            this.qrCodeDataUrl = await qrcode.toDataURL(qr)
            this.broadcastToRenderer(IPC_CHANNELS.ON_QR, this.qrCodeDataUrl)
        })

        this.client.on('ready', async () => {
            this.connectionProbeId++
            this.markConnected('ready')

            // FIX: Inject polyfill for missing WhatsApp Web internal function (Store.ContactMethods)
            try {
                // @ts-ignore - Accessing internal puppeteer page
                const page = this.client.pupPage
                if (page) {
                    await page.evaluate(() => {
                        // eslint-disable-next-line @typescript-eslint/no-explicit-any
                        const windowAny = window as any
                        if (!windowAny.Store) windowAny.Store = {}
                        if (!windowAny.Store.ContactMethods) windowAny.Store.ContactMethods = {}

                        if (!windowAny.Store.ContactMethods.getIsMyContact) {
                            windowAny.Store.ContactMethods.getIsMyContact = () => false // Safe fallback
                            console.log('[JStar] Injected getIsMyContact polyfill')
                        }
                    })
                    log('INFO', 'Applied contact lookup patch successfully')
                }
            } catch (patchError) {
                log('WARN', `Failed to apply contact lookup patch: ${patchError}`)
            }
        })

        this.client.on('authenticated', () => {
            log('INFO', 'WhatsApp authenticated successfully')
            this.status = 'connecting'
            this.qrCodeDataUrl = null
            this.broadcastToRenderer(IPC_CHANNELS.ON_AUTHENTICATED, true)
            void this.startConnectionProbe()
        })

        this.client.on('auth_failure', (msg) => {
            log('ERROR', `Authentication failed: ${msg}`)
            this.isRunning = false
            this.status = 'disconnected'
            this.needsClientReset = true
            this.connectionProbeId++
        })

        this.client.on('disconnected', (reason) => {
            log('WARN', `WhatsApp disconnected: ${reason}`)
            this.isRunning = false
            this.status = 'disconnected'
            this.qrCodeDataUrl = null
            this.needsClientReset = true
            this.connectionProbeId++
            this.stopUnreadPolling()
            this.broadcastToRenderer(IPC_CHANNELS.ON_DISCONNECTED, reason)
        })

        this.client.on('message', async (msg) => {
            if (!this.isRunning) return
            if (!this.registerSeenMessage(msg.id._serialized)) return
            await this.handleIncomingMessage(msg)
        })

        // message_create fires for ALL messages (incoming AND outgoing)
        // This is where we detect owner messages since 'message' only fires for incoming
        this.client.on('message_create', async (msg) => {
            if (!this.isRunning) return

            // Only process outgoing messages (from owner) here
            if (msg.fromMe) {
                this.registerSeenMessage(msg.id._serialized)
                await this.handleOwnerMessage(msg)
            }
        })

        this.client.on('message_revoke_everyone', async (msg) => {
            if (!this.isRunning) return
            // Remove the revoked message from the queue if it's currently buffered
            if (msg) {
                this.queueService.removeMessage(msg.from, msg.id._serialized)
            }
        })
    }

    /**
     * Handle outgoing messages from the owner.
     * Detects when owner is typing to a customer and pauses bot responses.
     */
    private async handleOwnerMessage(msg: Message): Promise<void> {
        try {
            const chatId = msg.to
            if (this.consumeAutomatedOutgoingGuard(chatId)) {
                log('DEBUG', `[OwnerIntercept] Ignoring automated outgoing message for ${chatId}`)
                return
            }

            const contactId = this.normalizeContactId(chatId)
            const ownerTimestamp = typeof msg.timestamp === 'number' ? msg.timestamp * 1000 : Date.now()

            await threadLifecycleService.recordOwnerOutgoing(contactId, ownerTimestamp)

            const settings = await getSettings()
            const features = FEATURE_DEFAULTS[settings.edition || 'personal']
            if (!features.ownerInterception) return
            if (settings.ownerIntercept?.enabled === false) return

            log('INFO', `[OwnerIntercept] Owner sent message to ${chatId}: "${msg.body.substring(0, 30)}..."`)

            // ========== MULTIMODAL: Analyze owner's media ==========
            let ownerMediaContext: string | undefined
            if (msg.hasMedia) {
                try {
                    const media = await msg.downloadMedia()
                    if (media) {
                        const mime = media.mimetype

                        // Audio Handling (voice note from owner)
                        if (settings.voiceEnabled && (mime.includes('audio') || mime.includes('ogg'))) {
                            log('INFO', '[OwnerIntercept] Owner sent voice note - analyzing...')
                            const analysis = await analyzeMedia('audio', media.data, mime)
                            if (analysis) {
                                ownerMediaContext = `[OWNER VOICE NOTE]: "${analysis}"`
                            }
                        }

                        // Sticker Handling (separate from images - may be animated)
                        if (settings.visionEnabled && msg.type === 'sticker') {
                            log('INFO', '[OwnerIntercept] Owner sent sticker (may be animated) - analyzing...')
                            const analysis = await analyzeMedia('sticker', media.data, mime)
                            if (analysis) {
                                ownerMediaContext = `[OWNER STICKER]: ${analysis}`
                            }
                        }

                        // Image Handling (non-sticker images)
                        if (settings.visionEnabled && msg.type !== 'sticker' && mime.includes('image')) {
                            log('INFO', '[OwnerIntercept] Owner sent image - analyzing...')
                            const analysis = await analyzeMedia('image', media.data, mime)
                            if (analysis) {
                                ownerMediaContext = `[OWNER IMAGE]: ${analysis}`
                            }
                        }

                        // Video Handling
                        if (settings.visionEnabled && mime.includes('video')) {
                            log('INFO', '[OwnerIntercept] Owner sent video - analyzing...')
                            const analysis = await analyzeMedia('video', media.data, mime)
                            if (analysis) {
                                ownerMediaContext = `[OWNER VIDEO]: ${analysis}`
                            }
                        }
                    }
                } catch (mediaError) {
                    log('WARN', `[OwnerIntercept] Failed to analyze owner media: ${mediaError}`)
                }
            }

            // Check if there's a pending queue for this contact
            if (this.queueService.hasPendingBuffer(chatId)) {
                log('INFO', `[OwnerIntercept] Pending queue found - pausing and injecting context`)

                // Notify the intercept service (now with media context)
                ownerInterceptService.onOwnerMessage(chatId, msg, ownerMediaContext)

                // Pause the queue (extend timer to give owner time)
                const pauseMs = settings.ownerIntercept?.pauseDurationMs || 15000
                this.queueService.pauseForOwner(chatId, pauseMs)
            } else {
                // No pending messages, just track owner activity for future context
                ownerInterceptService.onOwnerMessage(chatId, msg, ownerMediaContext)
                log('DEBUG', `[OwnerIntercept] No pending queue - tracking owner activity for context`)
            }
        } catch (error) {
            log('ERROR', `[OwnerIntercept] Error handling owner message: ${error}`)
        }
    }

    private async handleIncomingMessage(msg: Message): Promise<void> {
        try {
            const settings = await getSettings()

            // Owner messages are handled by handleOwnerMessage via message_create event
            // This event (message) only fires for incoming messages, so fromMe should never be true
            // but we keep this check as a safety net
            if (msg.fromMe) return

            // Newsletter messages are never eligible for automation.
            if (msg.from.includes('@newsletter')) return

            // Ignore system messages and non-chat types
            const ignoredTypes = ['e2e_notification', 'call_log', 'protocol', 'gp2', 'notification_template', 'ciphertext', 'revoked']
            if (ignoredTypes.includes(msg.type)) return

            // Sync contact from WhatsApp
            await this.syncContactFromMessage(msg)

            // Detailed contact lookup
            let contact
            try {
                contact = await msg.getContact()
            } catch (e) {
                // Known issue: wa-web.js sometimes fails ContactMethods.getIsMyContact check
                log('WARN', `Contact lookup failed: ${e}`)
            }

            // Improved Name Resolution
            let contactName = 'Unknown'
            let contactNumber = this.normalizeContactId(msg.from)

            if (contact) {
                contactName = contact.name || contact.pushname || contact.number || contactNumber
                contactNumber = contact.number || contactNumber
            } else {
                // FALLBACK: Try to get pushname from raw message data if getContact failed
                // @ts-ignore - _data exists on the message object at runtime
                const rawName = msg._data?.notifyName || msg._data?.pushname
                contactName = rawName || contactNumber
            }

            // Apply filters (Groups, Statuses, Blacklist, Whitelist, Unsaved Only)
            const eligibility = this.evaluateReplyEligibility(msg, settings, contact)
            if (!eligibility.shouldReply) {
                if (eligibility.surfaceInUi) {
                    await this.recordSkippedDecision({
                        chatId: msg.from,
                        contactName,
                        contactNumber,
                        originalMessageId: msg.id._serialized,
                        query: this.describeIncomingQuery(msg),
                        reason: eligibility.reason || 'Message skipped by inbound filter',
                        emitFeedEvent: true
                    })
                }
                return
            }

            // Track analytics for received message
            await analyticsService.trackMessage(
                msg.id._serialized,
                'received',
                contactNumber,
                contactName,
                msg.body
            )

            // MULTIMODAL HANDLING
            let multimodalContext = ''
            const multimodalAttachments: MultimodalAttachment[] = []
            if (msg.hasMedia) {
                try {
                    const media = await msg.downloadMedia()
                    if (media) {
                        const mime = media.mimetype

                        // Audio Handling
                        if (settings.voiceEnabled && (mime.includes('audio') || mime.includes('ogg'))) {
                            log('INFO', 'Queued Voice Note for direct Gemini reply')
                            multimodalAttachments.push(createMultimodalAttachment('audio', media.data, mime))
                            multimodalContext = '[VOICE NOTE ATTACHMENT]'
                        } else if (settings.visionEnabled && msg.type === 'sticker') {
                            log('INFO', 'Queued Sticker for direct Gemini reply')
                            multimodalAttachments.push(createMultimodalAttachment('sticker', media.data, mime))
                            multimodalContext = '[STICKER ATTACHMENT]'
                        } else if (settings.visionEnabled && msg.type !== 'sticker' && mime.includes('image')) {
                            log('INFO', 'Queued Image for direct Gemini reply')
                            multimodalAttachments.push(createMultimodalAttachment('image', media.data, mime))
                            multimodalContext = '[IMAGE ATTACHMENT]'
                        } else if (settings.visionEnabled && mime.includes('video')) {
                            log('INFO', 'Queued Video for direct Gemini reply')
                            multimodalAttachments.push(createMultimodalAttachment('video', media.data, mime))
                            multimodalContext = '[VIDEO ATTACHMENT]'
                        }
                    }
                } catch (mediaError) {
                    log('ERROR', `Failed to download/process media: ${mediaError}`)
                }
            }

            // ENQUEUE: Push to Smart Aggregation Queue
            // using msg.from (phone number) as the unique key
            // We attach the context to the message object (hacky but works for now)
            const bufferedMsg = msg as BufferedMessage
            bufferedMsg._multimodalContext = multimodalContext
            bufferedMsg._multimodalAttachments = multimodalAttachments

            // If this is a NEW queue (not adding to existing), clear any stale owner context
            // This prevents old owner messages from being applied to new customer queries
            if (!this.queueService.hasPendingBuffer(msg.from)) {
                ownerInterceptService.clearChat(msg.from)
                log('DEBUG', `[OwnerIntercept] New conversation - cleared stale owner context for ${msg.from}`)
            }

            this.queueService.enqueue(msg.from, msg, (messages) =>
                this.processAggregatedMessages(messages, settings, contactName)
            )

        } catch (error) {
            log('ERROR', `Error handling message: ${error}`)
        }
    }

    /**
     * Sync contact from incoming message
     */
    private async syncContactFromMessage(msg: Message): Promise<void> {
        try {
            let contactName = 'Unknown'
            let contactNumber = this.normalizeContactId(msg.from)
            let isSaved = false

            // Try to get contact details
            let contact
            try {
                contact = await msg.getContact()
            } catch (e) {
                log('WARN', `Contact lookup failed: ${e}`)
            }

            if (contact) {
                contactName = contact.name || contact.pushname || contact.number || contactNumber
                contactNumber = contact.number || contactNumber
                isSaved = contact.isMyContact || false
            } else {
                // FALLBACK: Try to get pushname from raw message data if getContact failed
                // @ts-ignore - _data exists on the message object at runtime
                const rawName = msg._data?.notifyName || msg._data?.pushname
                contactName = rawName || contactNumber
            }

            // Sync contact with contact management system
            await this.contactManagementService.syncContactFromWhatsApp({
                id: msg.from,
                name: contactName,
                number: contactNumber,
                isSaved: isSaved
            })

        } catch (error) {
            log('WARN', `Failed to sync contact from message: ${error}`)
        }
    }

    private async processAggregatedMessages(messages: Message[], settings: Settings, contactName: string): Promise<{ status: 'sent' | 'failed' | 'skipped' | 'drafted'; reply?: string; error?: string }> {
        const features = FEATURE_DEFAULTS[settings.edition || 'personal']
        if (messages.length === 0) return { status: 'skipped' }

        // Use the last message for context (chat ID, timestamp, etc.)
        const lastMsg = messages[messages.length - 1]
        if (!lastMsg) return { status: 'skipped' }
        const contactNumber = this.normalizeContactId(lastMsg.from)

        try {
            let chat
            try {
                chat = await lastMsg.getChat()
            } catch (chatError) {
                log('ERROR', `Failed to get chat context: ${chatError}`)
                return { status: 'failed', error: 'Chat context unavailable' }
            }

            // Combine message bodies with newlines to form a coherent thought
            const combinedQuery = messages
                .map(m => m.body.trim())
                .filter(Boolean)
                .join('\n')
            const effectiveQuery = combinedQuery || '(Media-only message)'

            // Combine multimodal contexts
            const bufferedMessages = messages as BufferedMessage[]
            const combinedMultimodal = bufferedMessages.map(m => m._multimodalContext).filter(Boolean).join('\n\n')
            const combinedAttachments = bufferedMessages.flatMap(m => m._multimodalAttachments || [])
            const hasMultimodalAttachments = combinedAttachments.length > 0
            const judgeInput = combinedMultimodal
                ? (combinedQuery ? `${combinedQuery}\n${combinedMultimodal}` : combinedMultimodal)
                : effectiveQuery
            const batchTimestamp = typeof lastMsg.timestamp === 'number' ? lastMsg.timestamp * 1000 : Date.now()
            const existingThreadState = await threadLifecycleService.getState(contactNumber)

            await threadLifecycleService.recordIncoming(contactNumber, batchTimestamp)

            log('INFO', `[SmartQueue] Processing aggregated query (${messages.length} msgs) from ${contactName}: "${(combinedQuery || combinedMultimodal || effectiveQuery).substring(0, 50)}..."`)

            // ========== CONVERSATION MEMORY: Semantic + Recent Recall ==========
            let history: { role: 'user' | 'model'; content: string }[] = []
            let memoryHints: string[] = []
            const ownerReplyHistory: string[] = []
            try {
                if (features.memory.enabled && settings.conversationMemory?.enabled !== false) {
                    const semanticQuery = combinedQuery || combinedMultimodal || effectiveQuery
                    const [semanticMemories, recentMemoriesRaw] = await Promise.all([
                        recallMemory(contactNumber, semanticQuery, 5),
                        getRecentHistory(contactNumber, 8)
                    ])

                    const recentMemories = recentMemoriesRaw
                        .filter(mem => !(mem.role === 'user' && mem.text === effectiveQuery))
                        .sort((a, b) => a.timestamp - b.timestamp)

                    for (const mem of recentMemories) {
                        const content = mem.mediaContext
                            ? `${mem.text}\n[Media: ${mem.mediaContext}]`
                            : mem.text

                        if (mem.role === 'owner') {
                            ownerReplyHistory.push(content)
                            continue
                        }

                        history.push({
                            role: mem.role === 'assistant' ? 'model' : 'user',
                            content
                        })
                    }

                    const recentMemoryKeys = new Set(
                        recentMemories.map(mem => `${mem.role}:${mem.text}:${mem.mediaContext}`)
                    )

                    memoryHints = semanticMemories
                        .filter(mem => !recentMemoryKeys.has(`${mem.role}:${mem.text}:${mem.mediaContext}`))
                        .sort((a, b) => b.relevance - a.relevance)
                        .slice(0, 4)
                        .map(mem => {
                            const prefix = mem.role === 'assistant'
                                ? 'Earlier owner reply'
                                : mem.role === 'owner'
                                    ? 'Earlier manual owner message'
                                    : 'Earlier contact message'
                            const content = mem.mediaContext
                                ? `${mem.text}\n[Media: ${mem.mediaContext}]`
                                : mem.text
                            return `${prefix}: ${content}`
                        })

                    log('DEBUG', `[Memory] Retrieved ${semanticMemories.length} semantic + ${recentMemories.length} recent memories for ${contactName}`)
                } else {
                    // Fallback: Use legacy fetchMessages approach
                    const fetchedMessages = await chat.fetchMessages({ limit: 30 })
                    const currentBatchIds = new Set(messages.map(m => m.id._serialized))

                    const historyPromises = fetchedMessages
                        .filter(m => !currentBatchIds.has(m.id._serialized))
                        .map(async m => {
                            const context = await getMessageContext(m.id._serialized)
                            const role = m.fromMe ? 'model' : 'user'
                            const content = context ? `${m.body}\n[Context: ${context}]` : m.body
                            const timestamp = typeof m.timestamp === 'number' ? m.timestamp * 1000 : 0
                            return { role, content, timestamp } as { role: 'user' | 'model'; content: string; timestamp: number }
                        })

                    history = (await Promise.all(historyPromises))
                        .sort((a, b) => a.timestamp - b.timestamp)
                        .map(({ role, content }) => ({ role, content }))
                }
            } catch (histError) {
                log('WARN', `Failed to fetch history: ${histError}`)
            }

            const ownerContext = ownerInterceptService.getOwnerContext(contactNumber + '@c.us')
            if (ownerContext && settings.ownerIntercept?.enabled !== false) {
                const ownerFullMessage = ownerContext.ownerMediaContext
                    ? `${ownerContext.ownerMessage}\n${ownerContext.ownerMediaContext}`
                    : ownerContext.ownerMessage
                ownerReplyHistory.unshift(ownerFullMessage)
            }

            if (features.memory.enabled && settings.conversationMemory?.enabled !== false && !hasMultimodalAttachments) {
                try {
                    await embedMessage(contactNumber, 'user', effectiveQuery, combinedMultimodal || undefined)
                } catch (embedError) {
                    log('WARN', `Failed to embed user message: ${embedError}`)
                }
            }


            // ========== STYLE LEARNING: Fetch Context ==========
            // Retrieve global style + per-chat overrides (relationship, specific vocabulary)
            // This is injected into the AI system prompt to mimic the owner
            let styleContext
            if (features.styleLearning) {
                styleContext = await styleProfileService.getStyleForChat(contactNumber) // Use number as ID for now
            }

            const judgeResult = await conversationJudgeService.judge({
                currentIncomingBatch: judgeInput,
                currentIncomingAt: batchTimestamp,
                recentThreadHistory: history,
                ownerReplyHistory,
                rollingState: existingThreadState,
                styleProfile: styleContext,
                settings
            })

            await threadLifecycleService.updateJudgeSnapshot(contactNumber, judgeResult)

            if (ownerContext) {
                ownerInterceptService.clearChat(contactNumber + '@c.us')
            }

            if (judgeResult.sessionState === 'dead') {
                await this.recordSkippedDecision({
                    chatId: chat.id._serialized,
                    contactName,
                    contactNumber,
                    originalMessageId: lastMsg.id._serialized,
                    query: effectiveQuery,
                    reason: judgeResult.handoverReason || 'Dead thread blocked automation',
                    messageCount: messages.length,
                    judgeSummary: threadLifecycleService.formatJudgeSummary(judgeResult),
                    threadStatusAtCreation: existingThreadState.status,
                    isHandover: true,
                    handoverReason: judgeResult.handoverReason
                })
                return { status: 'skipped', error: judgeResult.handoverReason || 'Dead thread blocked automation' }
            }

            if (judgeResult.sessionState === 'paused') {
                await this.recordSkippedDecision({
                    chatId: chat.id._serialized,
                    contactName,
                    contactNumber,
                    originalMessageId: lastMsg.id._serialized,
                    query: effectiveQuery,
                    reason: judgeResult.handoverReason || 'Paused thread blocked automation',
                    messageCount: messages.length,
                    judgeSummary: threadLifecycleService.formatJudgeSummary(judgeResult),
                    threadStatusAtCreation: existingThreadState.status,
                    isHandover: true,
                    handoverReason: judgeResult.handoverReason
                })
                return { status: 'skipped', error: judgeResult.handoverReason || 'Paused thread blocked automation' }
            }

            const shouldPauseThread = judgeResult.shouldPauseThread
            const shouldCreateDraft = judgeResult.shouldCreateDraft || settings.draftMode

            if (!judgeResult.shouldAutoReply && !shouldCreateDraft) {
                await this.recordSkippedDecision({
                    chatId: chat.id._serialized,
                    contactName,
                    contactNumber,
                    originalMessageId: lastMsg.id._serialized,
                    query: effectiveQuery,
                    reason: judgeResult.handoverReason || 'Judge blocked auto-reply',
                    messageCount: messages.length,
                    judgeSummary: threadLifecycleService.formatJudgeSummary(judgeResult),
                    threadStatusAtCreation: existingThreadState.status,
                    isHandover: judgeResult.shouldPauseThread,
                    handoverReason: judgeResult.handoverReason
                })
                return { status: 'skipped', error: judgeResult.handoverReason || 'Judge blocked auto-reply' }
            }

            // Generate AI reply using the COMBINED query
            const reply = await generateAIReply({
                userMessage: combinedQuery,
                systemPrompt: settings.systemPrompt,
                history,
                memoryHints,
                multimodalContext: combinedMultimodal,
                multimodalAttachments: combinedAttachments,
                styleContext,
                contactId: contactNumber,
                contactName,
                judgeResult,
                threadState: existingThreadState,
                ownerReplyHistory,
                deliveryMode: shouldCreateDraft ? 'draft' : 'auto_reply'
            })

            if (!reply) {
                log('WARN', 'No reply generated by AI (Empty response)')
                await this.recordSkippedDecision({
                    chatId: chat.id._serialized,
                    contactName,
                    contactNumber,
                    originalMessageId: lastMsg.id._serialized,
                    query: effectiveQuery,
                    reason: 'Empty AI Response',
                    messageCount: messages.length,
                    judgeSummary: threadLifecycleService.formatJudgeSummary(judgeResult),
                    threadStatusAtCreation: existingThreadState.status
                })
                return { status: 'skipped', error: 'Empty AI Response' }
            }

            const mediaMemoryToPersist = reply.mediaMemory?.trim() || (
                hasMultimodalAttachments
                    ? combinedAttachments.length === 1
                        ? 'person sent a media attachment.'
                        : 'person sent multiple media attachments.'
                    : ''
            )

            if (mediaMemoryToPersist) {
                try {
                    if (features.memory.enabled && settings.conversationMemory?.enabled !== false) {
                        await embedMessage(contactNumber, 'user', effectiveQuery, mediaMemoryToPersist)
                    }

                    await Promise.all(
                        bufferedMessages
                            .filter(message => (message._multimodalAttachments || []).length > 0)
                            .map(message => saveMessageContext(message.id._serialized, mediaMemoryToPersist))
                    )
                } catch (memoryError) {
                    log('WARN', `Failed to persist multimodal memory: ${memoryError}`)
                }
            }

            if (shouldPauseThread) {
                await threadLifecycleService.pauseThread(
                    contactNumber,
                    judgeResult.handoverReason || judgeResult.continuityReason,
                    judgeResult
                )
            }

            if (shouldCreateDraft) {
                const postJudgeState = await threadLifecycleService.getState(contactNumber)
                const draft: DraftMessage = {
                    id: `draft_${Date.now()}`,
                    status: 'draft',
                    chatId: chat.id._serialized,
                    contactName,
                    contactNumber,
                    originalMessageId: lastMsg.id._serialized,
                    query: effectiveQuery,
                    proposedReply: reply.text,
                    sentiment: reply.sentiment,
                    isHandover: shouldPauseThread || false,
                    handoverReason: judgeResult.handoverReason,
                    judgeSummary: threadLifecycleService.formatJudgeSummary(judgeResult),
                    threadStatusAtCreation: postJudgeState.status,
                    createdAt: Date.now()
                }

                try {
                    await addDbDraft(draft)
                    this.broadcastToRenderer(IPC_CHANNELS.ON_NEW_DRAFT, draft)
                    log('INFO', `Draft queued for approval: ${draft.id}`)
                    return { status: 'drafted', reply: reply.text }
                } catch (dbError) {
                    log('ERROR', `Failed to save draft to database: ${dbError}`)
                    return { status: 'failed', error: 'Draft DB Error' }
                }
            }

            // Auto mode: send with safe mode delays
            try {
                const wasSent = await this.sendReplyWithSafeMode(lastMsg, reply.text, settings, 'quote')

                // If send was aborted (owner intercepted), skip embed and broadcast
                if (!wasSent) {
                    await this.recordSkippedDecision({
                        chatId: chat.id._serialized,
                        contactName,
                        contactNumber,
                        originalMessageId: lastMsg.id._serialized,
                        query: effectiveQuery,
                        proposedReply: reply.text,
                        reason: 'Owner intercepted during send',
                        messageCount: messages.length,
                        judgeSummary: threadLifecycleService.formatJudgeSummary(judgeResult),
                        threadStatusAtCreation: existingThreadState.status
                    })
                    return { status: 'skipped', error: 'Owner intercepted during send' }
                }

                // Broadcast activity to renderer
                const now = new Date()
                const timeStr = now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
                this.broadcastToRenderer(IPC_CHANNELS.ON_ACTIVITY, {
                    id: `activity_${Date.now()}`,
                    contact: contactName,
                    time: timeStr,
                    query: effectiveQuery,
                    response: reply.text,
                    timestamp: Date.now()
                })

                // ========== CONVERSATION MEMORY: Embed Bot Reply ==========
                if (features.memory.enabled && settings.conversationMemory?.enabled !== false) {
                    try {
                        await embedMessage(contactNumber, 'assistant', reply.text)
                    } catch (embedError) {
                        log('WARN', `Failed to embed bot reply: ${embedError}`)
                    }
                }

                await threadLifecycleService.recordAutoReply(contactNumber, judgeResult)

                return { status: 'sent', reply: reply.text }

            } catch (sendError) {
                log('ERROR', `Failed to send reply: ${sendError}`)
                return { status: 'failed', error: 'WhatsApp Send Failed' }
            }

        } catch (error) {
            log('ERROR', `Error processing aggregated messages: ${error}`)
            return { status: 'failed', error: String(error) }
        }
    }

    private describeIncomingQuery(msg: Message): string {
        const text = msg.body?.trim()
        if (text) return text
        return `[${msg.type}]`
    }

    private async enqueueApprovalItem(item: DraftMessage): Promise<void> {
        await addDbDraft(item)
        this.broadcastToRenderer(IPC_CHANNELS.ON_NEW_DRAFT, item)
    }

    private async recordSkippedDecision({
        chatId,
        contactName,
        contactNumber,
        originalMessageId,
        query,
        reason,
        messageCount = 1,
        proposedReply = '',
        judgeSummary,
        threadStatusAtCreation,
        isHandover,
        handoverReason,
        emitFeedEvent = false
    }: {
        chatId: string
        contactName: string
        contactNumber: string
        originalMessageId: string
        query: string
        reason: string
        messageCount?: number
        proposedReply?: string
        judgeSummary?: string
        threadStatusAtCreation?: DraftMessage['threadStatusAtCreation']
        isHandover?: boolean
        handoverReason?: string
        emitFeedEvent?: boolean
    }): Promise<void> {
        const timestamp = Date.now()
        const approvalItem: DraftMessage = {
            id: `skipped_${originalMessageId}_${timestamp}`,
            status: 'skipped',
            chatId,
            contactName,
            contactNumber,
            originalMessageId,
            query,
            proposedReply,
            sentiment: 'medium',
            skipReason: reason,
            isHandover,
            handoverReason,
            judgeSummary,
            threadStatusAtCreation,
            createdAt: timestamp
        }

        try {
            await this.enqueueApprovalItem(approvalItem)
        } catch (dbError) {
            log('ERROR', `Failed to persist skipped approval item: ${dbError}`)
        }

        if (emitFeedEvent) {
            const event: QueueProcessedEvent = {
                contactId: chatId,
                contactName,
                messageCount,
                aggregatedPrompt: query,
                costSaved: 0,
                timestamp,
                status: 'skipped',
                error: reason
            }
            this.broadcastToRenderer(IPC_CHANNELS.ON_QUEUE_PROCESSED, event)
        }
    }

    private evaluateReplyEligibility(msg: Message, settings: Settings, contact?: Contact): ReplyEligibility {
        if (msg.fromMe) return { shouldReply: false, reason: 'Outgoing message ignored', surfaceInUi: false }

        if (settings.ignoreGroups && msg.from.includes('@g.us')) {
            return { shouldReply: false, reason: 'Group message skipped by settings', surfaceInUi: false }
        }

        if (settings.ignoreStatuses && msg.from.includes('@broadcast')) {
            return { shouldReply: false, reason: 'Broadcast/status message skipped by settings', surfaceInUi: false }
        }

        if (this.isContactInList(settings.blacklist, msg, contact)) {
            log('DEBUG', `Blocked by blacklist: ${msg.from}`)
            return { shouldReply: false, reason: 'Blocked by blacklist', surfaceInUi: true }
        }

        const whitelistEnabled = settings.whitelist.length > 0
        const isWhitelisted = this.isContactInList(settings.whitelist, msg, contact)

        if (whitelistEnabled) {
            if (!isWhitelisted) {
                log('DEBUG', `Blocked by whitelist-only mode: ${msg.from}`)
                return { shouldReply: false, reason: 'Blocked by whitelist-only mode', surfaceInUi: true }
            }

            log('DEBUG', `Allowed by whitelist: ${msg.from}`)
            return { shouldReply: true }
        }

        if (settings.unsavedContactsOnly) {
            const isSaved = contact?.isMyContact || (contact?.name && contact?.name !== contact?.number)
            if (isSaved) {
                log('DEBUG', `Skipping message from saved contact: ${contact?.name || msg.from}`)
                return { shouldReply: false, reason: 'Saved contact skipped by unsaved-only mode', surfaceInUi: true }
            }
        }

        return { shouldReply: true }
    }

    private isContactInList(list: string[], msg: Message, contact?: Contact): boolean {
        if (list.length === 0) return false

        const comparableIds = this.getComparableContactIds(msg, contact)

        return list.some(entry => comparableIds.has(this.normalizeContactToken(entry)))
    }

    private getComparableContactIds(msg: Message, contact?: Contact): Set<string> {
        const comparableIds = new Set<string>()
        comparableIds.add(this.normalizeContactToken(msg.from))
        comparableIds.add(this.normalizeContactToken(this.normalizeContactId(msg.from)))

        if (contact?.number) {
            comparableIds.add(this.normalizeContactToken(contact.number))
        }

        return comparableIds
    }

    private normalizeContactToken(value: string): string {
        const trimmed = value.trim().replace(/[\s+]/g, '').toLowerCase()
        const atIndex = trimmed.indexOf('@')

        if (atIndex === -1) {
            return trimmed
        }

        return trimmed.slice(0, atIndex)
    }

    private normalizeContactId(chatId: string): string {
        return this.normalizeContactToken(chatId)
    }

    private markAutomatedOutgoing(chatId: string): void {
        const existing = this.automatedOutgoingGuards.get(chatId)
        this.automatedOutgoingGuards.set(chatId, {
            count: (existing?.count || 0) + 1,
            expiresAt: Date.now() + 5000
        })
    }

    private consumeAutomatedOutgoingGuard(chatId: string): boolean {
        const existing = this.automatedOutgoingGuards.get(chatId)
        if (!existing) return false

        if (existing.expiresAt < Date.now()) {
            this.automatedOutgoingGuards.delete(chatId)
            return false
        }

        if (existing.count <= 1) {
            this.automatedOutgoingGuards.delete(chatId)
        } else {
            this.automatedOutgoingGuards.set(chatId, {
                count: existing.count - 1,
                expiresAt: existing.expiresAt
            })
        }

        return true
    }

    private async sendReplyWithSafeMode(msg: Message, text: string, settings: Settings, replyMode: 'quote' | 'plain' = 'quote'): Promise<boolean> {
        const chat = await msg.getChat()
        const chatId = msg.from // The customer's chat ID

        // Split message if needed (FR-017)
        const messages = this.splitMessage(text)

        for (let i = 0; i < messages.length; i++) {
            const messageText = messages[i]
            if (!messageText) continue

            // Safe mode delay (FR-006)
            if (settings.safeModeEnabled) {
                const delay = this.randomDelay(settings.minDelay, settings.maxDelay)
                log('DEBUG', `Safe mode: waiting ${delay}ms before reply ${i + 1}/${messages.length}`)
                await this.sleep(delay)

                // ========== LAST-SECOND OWNER CHECK ==========
                // After the delay, check if owner has jumped in during this time
                if (settings.ownerIntercept?.enabled !== false && ownerInterceptService.hasOwnerActivity(chatId)) {
                    log('INFO', `[OwnerIntercept] Owner messaged during safe mode delay - aborting send`)
                    return false // Aborted - owner is handling it
                }

                // Show typing indicator
                await chat.sendStateTyping()
                await this.sleep(Math.min(messageText.length * 30, 3000)) // Simulate typing

                // ========== SECOND OWNER CHECK (after typing simulation) ==========
                if (settings.ownerIntercept?.enabled !== false && ownerInterceptService.hasOwnerActivity(chatId)) {
                    log('INFO', `[OwnerIntercept] Owner messaged during typing simulation - aborting send`)
                    return false // Aborted - owner is handling it
                }
            }

            let sentMsg: Message;
            // Send with quote (FR-016) - only quote if replyMode is 'quote' AND it's the first message
            if (i === 0 && replyMode === 'quote') {
                this.markAutomatedOutgoing(chatId)
                sentMsg = await msg.reply(messageText)
            } else {
                this.markAutomatedOutgoing(chatId)
                sentMsg = await chat.sendMessage(messageText)
            }

            log('INFO', `Sent reply ${i + 1}/${messages.length}`)

            // Track analytics for sent message
            try {
                await analyticsService.trackMessage(
                    sentMsg.id._serialized,
                    'sent',
                    this.normalizeContactId(chatId),
                    undefined,
                    messageText,
                    true,
                    messageText
                )
            } catch (statsError) {
                log('ERROR', `Failed to update stats: ${statsError}`)
            }
        }

        return true // Successfully sent
    }

    private splitMessage(text: string): string[] {
        // FR-017: Split long messages into 1-3 bubbles
        // Increased limit to 500 chars to avoid aggressive splitting
        const MAX_BUBBLE_LENGTH = 500

        if (text.length <= MAX_BUBBLE_LENGTH) return [text]

        // Split by sentence terminators followed by whitespace to avoid splitting decimals (e.g. 4.5M)
        const sentences = text.split(/(?<=[.!?])\s+/)
        const messages: string[] = []
        let current = ''

        for (const sentence of sentences) {
            // Add space if appending (reconstructing the split space)
            const nextChunk = current ? `${current} ${sentence}` : sentence

            if (nextChunk.length > MAX_BUBBLE_LENGTH && messages.length < 2) {
                if (current) messages.push(current.trim())
                current = sentence
            } else {
                current = nextChunk
            }
        }

        if (current) messages.push(current.trim())

        return messages.slice(0, 3) // Max 3 bubbles
    }

    private randomDelay(minSec: number, maxSec: number): number {
        return (Math.random() * (maxSec - minSec) + minSec) * 1000
    }

    private sleep(ms: number): Promise<void> {
        return new Promise(resolve => setTimeout(resolve, ms))
    }

    private broadcastToRenderer(channel: string, data: unknown): void {
        const windows = BrowserWindow.getAllWindows()
        windows.forEach(win => {
            win.webContents.send(channel, data)
        })
    }

    // ============ Public API ============

    async start(): Promise<void> {
        if (this.startPromise) {
            return this.startPromise
        }

        if (this.status !== 'disconnected' && this.status !== 'error') {
            log('DEBUG', `Start requested while WhatsApp client is already ${this.status}`)
            return
        }

        this.startPromise = this.doStart()

        try {
            await this.startPromise
        } finally {
            this.startPromise = null
        }
    }

    async stop(): Promise<void> {
        if (this.stopPromise) {
            return this.stopPromise
        }

        this.stopPromise = this.doStop()

        try {
            await this.stopPromise
        } finally {
            this.stopPromise = null
        }
    }

    getStatus(): ConnectionStatus {
        return this.status
    }

    getQRCode(): string | null {
        return this.qrCodeDataUrl
    }

    async getContacts(): Promise<Contact[]> {
        if (!this.client || this.status !== 'connected') return []
        return await this.client.getContacts()
    }

    async getDrafts(): Promise<DraftMessage[]> {
        return await getDbDrafts()
    }

    async sendDraft(draftId: string, editedText?: string): Promise<boolean> {
        // Fetch draft and verify it exists (prevent race condition)
        const drafts = await getDbDrafts()
        const draft = drafts.find(d => d.id === draftId)
        if (!draft || !this.client) return false
        if (draft.status !== 'draft') {
            log('WARN', `Approval item ${draftId} is skipped and cannot be sent`)
            return false
        }

        try {
            const threadState = await threadLifecycleService.getState(draft.contactNumber)
            if (threadState.status === 'dead') {
                log('WARN', `Draft ${draftId} belongs to dead thread ${draft.contactNumber}; blocking send`)
                return false
            }

            const text = editedText || draft.proposedReply

            // Note: whatsapp-web.js doesn't provide a reliable way to verify if original message
            // still exists. getChatById can fail if chat was deleted.
            let chat
            try {
                chat = await this.client.getChatById(draft.chatId)
            } catch (chatError) {
                log('WARN', `Chat ${draft.chatId} no longer exists or is inaccessible: ${chatError}`)
                // Remove stale draft since chat is gone
                await removeDbDraft(draftId)
                return false
            }

            await chat.sendMessage(text)
            await threadLifecycleService.recordOwnerOutgoing(draft.contactNumber, Date.now())

            // ========== CONVERSATION MEMORY: Embed Draft Reply ==========
            try {
                const settings = await getSettings()
                if (settings.conversationMemory?.enabled !== false) {
                    await embedMessage(draft.contactNumber, 'owner', text)
                }
            } catch (embedError) {
                log('WARN', `Failed to embed draft reply: ${embedError}`)
            }

            // Re-verify draft still exists before deletion (atomic check)
            const currentDrafts = await getDbDrafts()
            if (!currentDrafts.find(d => d.id === draftId)) {
                log('WARN', `Draft ${draftId} was already removed by another process`)
            } else {
                await removeDbDraft(draftId)
            }

            try {
                await incrementStats({ messagesSent: 1, timeSavedMinutes: 1 })
            } catch (statsError) {
                log('ERROR', `Failed to update stats: ${statsError}`)
            }

            // Broadcast to Live Feed (as if it was a queue event)
            const event: any = { // using 'any' to avoid circular dep or full type import if not easy
                contactId: draft.contactNumber + '@c.us',
                contactName: draft.contactName,
                messageCount: 1, // approximate
                aggregatedPrompt: draft.query,
                reply: text, // The reply that was sent
                costSaved: 0,
                timestamp: Date.now(),
                status: 'sent',
                error: undefined
            }
            this.broadcastToRenderer(IPC_CHANNELS.ON_QUEUE_PROCESSED, event)

            log('INFO', `Draft ${draftId} sent successfully`)
            return true
        } catch (error) {
            log('ERROR', `Failed to send draft: ${error}`)
            return false
        }
    }

    async discardDraft(draftId: string): Promise<boolean> {
        try {
            // Verify draft exists before removal
            const drafts = await getDbDrafts()
            if (!drafts.find(d => d.id === draftId)) {
                log('WARN', `Draft ${draftId} not found, may have been already removed`)
                return false
            }
            await removeDbDraft(draftId)
            log('INFO', `Draft ${draftId} discarded`)
            return true
        } catch (error) {
            log('ERROR', `Failed to discard draft: ${error}`)
            return false
        }
    }

    async editDraft(draftId: string, newText: string): Promise<boolean> {
        try {
            // Verify draft exists
            const drafts = await getDbDrafts()
            const draft = drafts.find(d => d.id === draftId)
            if (!draft) {
                log('WARN', `Draft ${draftId} not found for editing`)
                return false
            }
            if (draft.status !== 'draft') {
                log('WARN', `Approval item ${draftId} is skipped and cannot be edited`)
                return false
            }
            await updateDbDraft(draftId, { proposedReply: newText })
            return true
        } catch (error) {
            log('ERROR', `Failed to edit draft: ${error}`)
            return false
        }
    }

    private async doStart(): Promise<void> {
        if (this.stopPromise) {
            await this.stopPromise
        }

        if (!this.client || this.needsClientReset) {
            await this.recreateClient()
        }

        log('INFO', 'Starting WhatsApp client...')
        log('INFO', 'Launching Chromium browser (this may take 30-60 seconds on first run)...')
        this.status = 'connecting'
        this.qrCodeDataUrl = null
        this.connectionProbeId++

        try {
            await this.client?.initialize()
            this.isRunning = true
            this.needsClientReset = false
            log('INFO', 'WhatsApp client initialized successfully')
        } catch (error) {
            this.isRunning = false
            this.status = 'disconnected'
            this.needsClientReset = true
            log('ERROR', `Failed to initialize WhatsApp client: ${error}`)
            throw error
        }
    }

    private async doStop(): Promise<void> {
        log('INFO', 'Stopping WhatsApp client...')
        this.isRunning = false
        this.status = 'disconnected'
        this.qrCodeDataUrl = null
        this.needsClientReset = false
        this.connectionProbeId++
        this.stopUnreadPolling()

        if (!this.client) {
            return
        }

        this.client.removeAllListeners()

        try {
            await this.client.destroy()
        } catch (error) {
            log('WARN', `Failed to destroy WhatsApp client cleanly: ${error}`)
        } finally {
            this.client = null
        }
    }

    private async recreateClient(): Promise<void> {
        if (this.client) {
            this.client.removeAllListeners()

            try {
                await this.client.destroy()
            } catch (error) {
                log('WARN', `Failed to reset previous WhatsApp client cleanly: ${error}`)
            }
        }

        this.client = null
        this.needsClientReset = false
        this.initClient()
    }

    private async startConnectionProbe(): Promise<void> {
        const probeId = ++this.connectionProbeId

        for (let attempt = 1; attempt <= 12; attempt++) {
            if (probeId !== this.connectionProbeId || !this.client || this.status === 'disconnected') {
                return
            }

            try {
                const state = await this.client.getState().catch(() => null)

                if (state === 'CONNECTED') {
                    log('INFO', `WhatsApp connection probe succeeded via state=${state}`)
                    this.markConnected('probe')
                    return
                }

                if (state) {
                    log('DEBUG', `WhatsApp connection probe attempt ${attempt}: state=${state}`)
                }

                if (attempt >= 3) {
                    const contacts = await this.client.getContacts().catch(() => null)
                    if (contacts) {
                        log('INFO', `WhatsApp connection probe succeeded via contacts (${contacts.length})`)
                        this.markConnected('probe')
                        return
                    }
                }
            } catch (error) {
                log('DEBUG', `WhatsApp connection probe attempt ${attempt} failed: ${error}`)
            }

            await this.sleep(2000)
        }

        if (probeId === this.connectionProbeId && this.status === 'connecting') {
            log('WARN', 'WhatsApp authenticated but readiness probe did not complete; keeping UI in connecting state')
        }
    }

    private markConnected(source: 'ready' | 'probe'): void {
        if (this.status === 'connected') {
            return
        }

        log('INFO', source === 'ready'
            ? 'WhatsApp client is ready!'
            : 'WhatsApp client marked connected via fallback probe')

        this.status = 'connected'
        this.connectedAtMs = Date.now()
        this.qrCodeDataUrl = null
        this.startUnreadPolling()
        this.broadcastToRenderer(IPC_CHANNELS.ON_READY, true)
    }

    private startUnreadPolling(): void {
        if (this.unreadPollTimer) {
            return
        }

        this.unreadPollTimer = setInterval(() => {
            void this.pollUnreadMessages()
        }, 4000)
    }

    private stopUnreadPolling(): void {
        if (this.unreadPollTimer) {
            clearInterval(this.unreadPollTimer)
            this.unreadPollTimer = null
        }
    }

    private async pollUnreadMessages(): Promise<void> {
        if (!this.client || !this.isRunning || this.status !== 'connected') {
            return
        }

        try {
            const settings = await getSettings()
            const shouldReplyToUnreadBacklog = settings.replyToUnreadBacklog === true
            const chats = await this.client.getChats()
            const unreadChats = chats.filter(chat => {
                if (!chat || !chat.id?._serialized) return false
                if (chat.id._serialized.includes('@g.us')) return false
                return (chat.unreadCount || 0) > 0
            })

            for (const chat of unreadChats) {
                const unreadCount = Math.max(1, Math.min(chat.unreadCount || 1, 10))
                const messages = await chat.fetchMessages({ limit: unreadCount + 5 })
                const unreadMessages = messages
                    .filter(msg => !msg.fromMe)
                    .slice(-unreadCount)
                const eligibleMessages = unreadMessages.filter(msg =>
                    shouldReplyToUnreadBacklog || this.isUnreadFallbackMessageEligible(msg)
                )

                for (const msg of eligibleMessages) {
                    if (!this.registerSeenMessage(msg.id._serialized)) {
                        continue
                    }

                    log('DEBUG', `Fallback unread poll captured message ${msg.id._serialized}`)
                    await this.handleIncomingMessage(msg)
                }
            }
        } catch (error) {
            log('DEBUG', `Unread polling failed: ${error}`)
        }
    }

    private isUnreadFallbackMessageEligible(msg: Message): boolean {
        const messageTimestampMs = typeof msg.timestamp === 'number' ? msg.timestamp * 1000 : 0

        if (!messageTimestampMs || !this.connectedAtMs) {
            return false
        }

        return messageTimestampMs >= this.connectedAtMs
    }

    private registerSeenMessage(messageId: string): boolean {
        if (!messageId) {
            return false
        }

        if (this.seenMessageIds.has(messageId)) {
            return false
        }

        this.seenMessageIds.add(messageId)
        this.seenMessageOrder.push(messageId)

        if (this.seenMessageOrder.length > 2000) {
            const oldest = this.seenMessageOrder.shift()
            if (oldest) {
                this.seenMessageIds.delete(oldest)
            }
        }

        return true
    }
}
