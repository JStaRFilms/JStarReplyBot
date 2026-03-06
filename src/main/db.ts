import { app } from 'electron'
import { join } from 'path'
import { Low } from 'lowdb'
import { JSONFile } from 'lowdb/node'
import type {
    Settings,
    Stats,
    KnowledgeDocument,
    DraftMessage,
    CatalogItem,
    StyleProfile,
    GlobalStyle,
    PerChatStyle,
    ThreadLifecycleState
} from '../shared/types'
import { SettingsSchema } from '../shared/types'
import { generateSeedData } from './seed-data'

interface DatabaseSchema {
    settings: Settings
    stats: Stats
    documents: KnowledgeDocument[]
    catalog: CatalogItem[]
    drafts: DraftMessage[]
    messageContexts: Record<string, string> // messageId -> description
    threadStates: Record<string, ThreadLifecycleState> // contactId -> ThreadLifecycleState
    styleProfile: StyleProfile
}

type LegacySessionRecord = {
    contactId?: string
    lastInteractionTime?: number
    currentTopic?: string
}

type LegacyDatabaseSchema = Partial<DatabaseSchema> & {
    sessions?: Record<string, LegacySessionRecord>
    stats?: Partial<Stats>
    threadStates?: Record<string, Partial<ThreadLifecycleState>>
    styleProfile?: Partial<StyleProfile> & {
        global?: Partial<GlobalStyle>
        perChat?: Record<string, Partial<PerChatStyle>>
    }
}

function normalizeApprovalItem(draft: DraftMessage): DraftMessage {
    return {
        ...draft,
        status: draft.status || 'draft',
        proposedReply: draft.proposedReply || '',
        sentiment: draft.sentiment || 'medium'
    }
}

function createDefaultThreadState(contactId: string): ThreadLifecycleState {
    return {
        contactId,
        status: 'active',
        rollingMoodTrend: 'unknown',
        lastSessionState: 'continuing'
    }
}

function normalizeThreadState(
    contactId: string,
    state?: Partial<ThreadLifecycleState>
): ThreadLifecycleState {
    const base = createDefaultThreadState(contactId)
    const status = state?.status || base.status

    return {
        ...base,
        ...state,
        contactId,
        status,
        rollingMoodTrend: state?.rollingMoodTrend || base.rollingMoodTrend,
        lastSessionState: state?.lastSessionState
            || (status === 'paused'
                ? 'paused'
                : status === 'dead'
                    ? 'dead'
                    : base.lastSessionState)
    }
}

function migrateThreadStates(rawData: LegacyDatabaseSchema): Record<string, ThreadLifecycleState> {
    const migratedSessions = Object.fromEntries(
        Object.entries(rawData.sessions || {}).map(([contactId, session]) => ([
            contactId,
            normalizeThreadState(contactId, {
                status: 'active',
                lastIncomingAt: session.lastInteractionTime,
                lastJudgeSummary: session.currentTopic
                    ? `Migrated legacy topic: ${session.currentTopic}`
                    : 'Migrated from legacy session state'
            })
        ]))
    )

    const normalizedThreadStates = Object.fromEntries(
        Object.entries(rawData.threadStates || {}).map(([contactId, threadState]) => ([
            contactId,
            normalizeThreadState(contactId, threadState)
        ]))
    )

    return {
        ...migratedSessions,
        ...normalizedThreadStates
    }
}

function normalizeStats(stats?: Partial<Stats>): Stats {
    const uniqueContactIds = Array.from(new Set(stats?.uniqueContactIds || []))
    const dailyUniqueContactIds = Array.from(new Set(stats?.dailyUniqueContactIds || []))

    return {
        ...defaultData.stats,
        ...stats,
        uniqueContactIds,
        dailyUniqueContactIds,
        customersHelped: Math.max(stats?.customersHelped || 0, uniqueContactIds.length),
        lastResetDate: stats?.lastResetDate || defaultData.stats.lastResetDate
    }
}

function normalizeStyleOverrides(styleOverrides?: Partial<GlobalStyle>): Partial<GlobalStyle> {
    if (!styleOverrides) {
        return {}
    }

    return {
        ...styleOverrides,
        vocabulary: styleOverrides.vocabulary || [],
        bannedPhrases: styleOverrides.bannedPhrases || [],
        sampleMessages: styleOverrides.sampleMessages || [],
        patterns: styleOverrides.patterns
            ? {
                ...defaultData.styleProfile.global.patterns,
                ...styleOverrides.patterns
            }
            : undefined
    }
}

function normalizeStyleProfile(styleProfile?: LegacyDatabaseSchema['styleProfile']): StyleProfile {
    const perChat = Object.fromEntries(
        Object.entries(styleProfile?.perChat || {}).map(([contactId, profile]) => ([
            contactId,
            {
                relationship: profile.relationship,
                styleOverrides: normalizeStyleOverrides(profile.styleOverrides),
                sampleMessages: profile.sampleMessages || []
            }
        ]))
    )

    return {
        global: {
            ...defaultData.styleProfile.global,
            ...(styleProfile?.global || {}),
            vocabulary: styleProfile?.global?.vocabulary || [],
            bannedPhrases: styleProfile?.global?.bannedPhrases || [],
            sampleMessages: styleProfile?.global?.sampleMessages || [],
            patterns: {
                ...defaultData.styleProfile.global.patterns,
                ...(styleProfile?.global?.patterns || {})
            }
        },
        perChat
    }
}

const defaultData: DatabaseSchema = {
    settings: SettingsSchema.parse({}),
    stats: {
        messagesSent: 0,
        timeSavedMinutes: 0,
        leadsCaptured: 0,
        customersHelped: 0,
        uniqueContactIds: [],
        lastResetDate: new Date().toISOString().split('T')[0] ?? '',
        dailyUniqueContactIds: []
    },
    documents: [],
    catalog: [],
    drafts: [],
    messageContexts: {},
    threadStates: {},
    styleProfile: {
        global: {
            vocabulary: [],
            bannedPhrases: [],
            patterns: {
                emojiUsage: 'moderate',
                sentenceStyle: 'medium',
                endsWithPeriod: false
            },
            sampleMessages: []
        },
        perChat: {}
    }
}

let db: Low<DatabaseSchema> | null = null

export async function initDatabase(): Promise<void> {
    const userDataPath = app.getPath('userData')
    const dbPath = join(userDataPath, 'db.json')

    const adapter = new JSONFile<DatabaseSchema>(dbPath)
    db = new Low(adapter, defaultData)

    await db.read()

    const rawData = (db.data || defaultData) as LegacyDatabaseSchema

    db.data = {
        settings: SettingsSchema.parse(rawData.settings || {}),
        stats: normalizeStats(rawData.stats),
        documents: rawData.documents || [],
        catalog: rawData.catalog || [],
        drafts: (rawData.drafts || []).map(normalizeApprovalItem),
        messageContexts: rawData.messageContexts || {},
        threadStates: migrateThreadStates(rawData),
        styleProfile: normalizeStyleProfile(rawData.styleProfile)
    }
    await db.write()
}

export function getDb(): Low<DatabaseSchema> {
    if (!db) throw new Error('Database not initialized')
    return db
}

// ============ Settings ============
export async function getSettings(): Promise<Settings> {
    const db = getDb()
    await db.read()
    return db.data.settings
}

export async function saveSettings(settings: Partial<Settings>): Promise<Settings> {
    const db = getDb()
    await db.read()

    // Validate partial settings before merging
    const merged = { ...db.data.settings, ...settings }
    const validated = SettingsSchema.parse(merged)

    db.data.settings = validated
    await db.write()
    return db.data.settings
}

// ============ Stats ============
export async function getStats(): Promise<Stats> {
    const db = getDb()
    await db.read()
    return db.data.stats
}

export async function incrementStats(updates: Partial<Stats>): Promise<Stats> {
    const db = getDb()
    await db.read()

    if (updates.messagesSent) {
        db.data.stats.messagesSent += updates.messagesSent
    }
    if (updates.timeSavedMinutes) {
        db.data.stats.timeSavedMinutes += updates.timeSavedMinutes
    }
    if (updates.leadsCaptured) {
        db.data.stats.leadsCaptured += updates.leadsCaptured
    }

    await db.write()
    return db.data.stats
}

export async function trackInteraction(contactId: string): Promise<{ isNew: boolean, isNewToday: boolean }> {
    const db = getDb()
    await db.read()

    const today = new Date().toISOString().split('T')[0] ?? ''
    let isNew = false
    let isNewToday = false

    // Check Total Unique
    if (!db.data.stats.uniqueContactIds.includes(contactId)) {
        db.data.stats.uniqueContactIds.push(contactId)
        db.data.stats.customersHelped += 1
        isNew = true
    }

    // Check Daily Unique
    if (db.data.stats.lastResetDate !== today) {
        // Reset for new day
        db.data.stats.lastResetDate = today
        db.data.stats.dailyUniqueContactIds = [contactId]
        isNewToday = true
    } else if (!db.data.stats.dailyUniqueContactIds.includes(contactId)) {
        db.data.stats.dailyUniqueContactIds.push(contactId)
        isNewToday = true
    }

    await db.write()
    return { isNew, isNewToday }
}

export async function saveStats(updates: Partial<Stats>): Promise<Stats> {
    const db = getDb()
    await db.read()
    db.data.stats = { ...db.data.stats, ...updates }
    await db.write()
    return db.data.stats
}

// ============ Documents ============
export async function getDocuments(): Promise<KnowledgeDocument[]> {
    const db = getDb()
    await db.read()
    return db.data.documents
}

export async function addDocument(doc: KnowledgeDocument): Promise<void> {
    const db = getDb()
    await db.read()
    db.data.documents.push(doc)
    await db.write()
}

export async function removeDocument(id: string): Promise<void> {
    const db = getDb()
    await db.read()
    db.data.documents = db.data.documents.filter(d => d.id !== id)
    await db.write()
}

export async function updateDocument(id: string, updates: Partial<KnowledgeDocument>): Promise<void> {
    const db = getDb()
    await db.read()
    const idx = db.data.documents.findIndex(d => d.id === id)
    if (idx !== -1) {
        db.data.documents[idx] = { ...db.data.documents[idx], ...updates } as KnowledgeDocument
        await db.write()
    }
}

// ============ Drafts ============
export async function getDrafts(): Promise<DraftMessage[]> {
    const db = getDb()
    await db.read()
    return (db.data.drafts || []).map(normalizeApprovalItem)
}

export async function addDraft(draft: DraftMessage): Promise<void> {
    const db = getDb()
    await db.read()
    db.data.drafts.push(normalizeApprovalItem(draft))
    await db.write()
}

export async function removeDraft(id: string): Promise<void> {
    const db = getDb()
    await db.read()
    db.data.drafts = db.data.drafts.filter(d => d.id !== id)
    await db.write()
}

export async function updateDraft(id: string, updates: Partial<DraftMessage>): Promise<void> {
    const db = getDb()
    await db.read()
    const idx = db.data.drafts.findIndex(d => d.id === id)
    if (idx !== -1) {
        db.data.drafts[idx] = normalizeApprovalItem({ ...db.data.drafts[idx], ...updates } as DraftMessage)
        await db.write()
    }
}



// ============ Catalog ============
export async function getCatalog(): Promise<CatalogItem[]> {
    const db = getDb()
    await db.read()
    return db.data.catalog || []
}

export async function addCatalogItem(item: CatalogItem): Promise<void> {
    const db = getDb()
    await db.read()
    if (!db.data.catalog) db.data.catalog = []
    db.data.catalog.push(item)
    await db.write()
}

export async function updateCatalogItem(id: string, updates: Partial<CatalogItem>): Promise<void> {
    const db = getDb()
    await db.read()
    if (!db.data.catalog) return
    const idx = db.data.catalog.findIndex(i => i.id === id)
    if (idx !== -1) {
        db.data.catalog[idx] = { ...db.data.catalog[idx], ...updates } as CatalogItem
        await db.write()
    }
}

export async function deleteCatalogItem(id: string): Promise<void> {
    const db = getDb()
    await db.read()
    if (!db.data.catalog) return
    db.data.catalog = db.data.catalog.filter(i => i.id !== id)
    await db.write()
}


export async function seedDatabase(): Promise<void> {
    const db = getDb()
    await db.read()

    // Generate data
    const { catalog, profile, settings } = generateSeedData()

    // 1. Clear & Reset Catalog
    db.data.catalog = catalog

    // 2. Update Settings (Profile + Identity)
    db.data.settings = {
        ...db.data.settings,
        ...settings, // Apply botName and currency
        businessProfile: {
            ...db.data.settings.businessProfile,
            ...profile
        }
    }

    // 3. Reset stats (optional, but good for "fresh start" feel)
    // db.data.stats = { ...defaultData.stats }

    await db.write()
}

// ============ Message Context Memory ============
export async function saveMessageContext(messageId: string, description: string): Promise<void> {
    const db = getDb()
    await db.read()
    if (!db.data.messageContexts) db.data.messageContexts = {}
    db.data.messageContexts[messageId] = description
    await db.write()
}

export async function getMessageContext(messageId: string): Promise<string | undefined> {
    const db = getDb()
    await db.read()
    return db.data.messageContexts?.[messageId]
}

// ============ Style Profile ============
export async function getStyleProfile(): Promise<StyleProfile> {
    const db = getDb()
    await db.read()
    return db.data.styleProfile
}

export async function saveStyleProfile(profile: Partial<StyleProfile>): Promise<StyleProfile> {
    const db = getDb()
    await db.read()
    db.data.styleProfile = { ...db.data.styleProfile, ...profile }
    await db.write()
    return db.data.styleProfile
}


// ============ Thread Lifecycle ============
export async function getThreadState(contactId: string): Promise<ThreadLifecycleState | null> {
    const db = getDb()
    await db.read()
    return db.data.threadStates?.[contactId] || null
}

export async function updateThreadState(
    contactId: string,
    updates: Partial<ThreadLifecycleState>
): Promise<ThreadLifecycleState> {
    const db = getDb()
    await db.read()

    if (!db.data.threadStates) db.data.threadStates = {}

    const existing = db.data.threadStates[contactId] || {
        contactId,
        status: 'active',
        rollingMoodTrend: 'unknown',
        lastSessionState: 'fresh_day'
    }

    const updated = { ...existing, ...updates, contactId }
    db.data.threadStates[contactId] = updated

    await db.write()
    return updated
}
