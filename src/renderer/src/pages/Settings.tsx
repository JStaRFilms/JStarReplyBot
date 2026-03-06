import {
    ArrowLeft, Brain, Key, Plus, Settings2,
    Trash2, Users, Zap
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { ContactCategoriesPanel } from '../components/settings/ContactCategoriesPanel'
import { ContactManagementPanel } from '../components/settings/ContactManagementPanel'
import { MoodDetectionPanel } from '../components/settings/MoodDetectionPanel'
import { PersonalAnalyticsPanel } from '../components/settings/PersonalAnalyticsPanel'
import { PersonalNotesPanel } from '../components/settings/PersonalNotesPanel'
import { StyleMemoryPanel } from '../components/settings/StyleMemoryPanel'
import { useAppStore, useSettingsStore } from '../store'
import { FEATURE_DEFAULTS, isFeatureEnabled } from '../../../shared/config/features'
import type { Settings } from '../../../shared/types'

// ─── Tab IDs ────────────────────────────────────────────────────
type TabId = 'general' | 'automation' | 'memory' | 'contacts' | 'system'

const TABS: { id: TabId; label: string; icon: React.ElementType; description: string }[] = [
    { id: 'general', label: 'General', icon: Settings2, description: 'Identity & profile' },
    { id: 'automation', label: 'Automation', icon: Zap, description: 'Reply behavior & rules' },
    { id: 'memory', label: 'Memory', icon: Brain, description: 'Context & learning' },
    { id: 'contacts', label: 'Contacts', icon: Users, description: 'Access & filtering' },
    { id: 'system', label: 'System', icon: Key, description: 'License & developer' },
]

// ─── Main Page ──────────────────────────────────────────────────
export default function SettingsPage() {
    const { setActivePage } = useAppStore()
    const { settings, updateSettings } = useSettingsStore()
    const [activeTab, setActiveTab] = useState<TabId>('general')
    const [licenseKey, setLicenseKey] = useState(settings?.licenseKey || '')
    const [isValidating, setIsValidating] = useState(false)
    const [identity, setIdentity] = useState(settings?.identity || { mode: 'assistant' as const, customInstructions: '' })
    const [contacts, setContacts] = useState<Settings['contacts']>([])
    const [businessProfile, setBusinessProfile] = useState(settings?.businessProfile || {
        name: '',
        industry: '',
        targetAudience: '',
        tone: 'professional' as const,
        description: ''
    })
    const [botName, setBotName] = useState(settings?.botName || 'JStar')
    const [currency, setCurrency] = useState(settings?.currency || '₦')
    const [personalNotes, setPersonalNotes] = useState(settings?.personalNotes || [])
    const [contactCategories, setContactCategories] = useState(settings?.contactCategories || [])
    const [moodDetection, setMoodDetection] = useState(settings?.moodDetection || {
        enabled: true,
        sensitivity: 'medium' as const
    })
    const [personalAnalytics, setPersonalAnalytics] = useState(settings?.personalAnalytics || {
        enabled: true,
        showDailyStats: true,
        showWeeklyStats: true,
        showMonthlyStats: true
    })
    const [whitelist, setWhitelist] = useState<string[]>(settings?.whitelist || [])
    const [blacklist, setBlacklist] = useState<string[]>(settings?.blacklist || [])
    const [saveStatus, setSaveStatus] = useState<'idle' | 'success' | 'error'>('idle')

    const loadContacts = async (): Promise<Settings['contacts']> => {
        const result = await window.electron.ipcRenderer.invoke('contacts:get-all')
        return result.success ? (result.data || []) : []
    }

    useEffect(() => {
        let isMounted = true

        const run = async () => {
            try {
                const nextContacts = await loadContacts()
                if (isMounted) {
                    setContacts(nextContacts)
                }
            } catch (error) {
                console.error('Failed to load contacts:', error)
            }
        }

        void run()

        return () => {
            isMounted = false
        }
    }, [])
    useEffect(() => {
        setWhitelist(settings?.whitelist || [])
    }, [settings?.whitelist])
    useEffect(() => {
        setBlacklist(settings?.blacklist || [])
    }, [settings?.blacklist])

    const handleToggle = async (key: keyof Settings, value: boolean) => {
        if (!settings) return
        updateSettings({ [key]: value })
        await window.electron.saveSettings({ [key]: value })
    }

    const handleConversationMemoryToggle = async (enabled: boolean) => {
        if (!settings) return
        const newSettings = { conversationMemory: { ...settings.conversationMemory, enabled } }
        updateSettings(newSettings)
        await window.electron.saveSettings(newSettings)
    }

    const handleSave = async () => {
        setSaveStatus('idle')
        const newSettings = {
            identity, licenseKey, businessProfile, botName, currency,
            whitelist, blacklist, personalNotes, contactCategories,
            moodDetection, personalAnalytics
        }
        try {
            const res = await window.electron.saveSettings(newSettings)
            if (res.success) {
                updateSettings(newSettings)
                setSaveStatus('success')
                setTimeout(() => setSaveStatus('idle'), 3000)
            } else {
                console.error('Failed to save settings:', res.error)
                setSaveStatus('error')
            }
        } catch (error) {
            console.error('Error saving settings:', error)
            setSaveStatus('error')
        }
    }

    const handleValidateLicense = async () => {
        setIsValidating(true)
        try {
            const res = await window.electron.validateLicense(licenseKey)
            if (res.success && res.data) {
                const settingsRes = await window.electron.getSettings()
                if (settingsRes.success && settingsRes.data) updateSettings(settingsRes.data)
                setSaveStatus('success')
                setTimeout(() => setSaveStatus('idle'), 3000)
            } else {
                alert('Invalid license key')
            }
        } catch (error) {
            console.error('License validation failed:', error)
            alert('Failed to validate license')
        } finally {
            setIsValidating(false)
        }
    }

    if (!settings) return <div>Loading...</div>

    const canSwitchEdition = FEATURE_DEFAULTS[settings.edition || 'personal'].canSwitchEdition || (import.meta as any).env?.DEV
    const memoryEnabled = settings.conversationMemory?.enabled !== false

    return (
        <div className="max-w-6xl mx-auto flex flex-col" style={{ height: 'calc(100vh - 7rem)' }}>
            {/* ─── Header (sticky) ─── */}
            <nav className="flex items-center justify-between pb-4 shrink-0">
                <button
                    onClick={() => setActivePage('home')}
                    className="flex items-center gap-2 text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
                >
                    <ArrowLeft className="w-4 h-4" />
                    <span className="text-sm font-medium">Dashboard</span>
                </button>
                <h1 className="text-lg font-bold text-slate-900 dark:text-white">Settings</h1>
                <div className="w-20" />
            </nav>

            {/* ─── Layout: Sidebar + Content ─── */}
            <div className="flex gap-6 flex-1 min-h-0 overflow-hidden">

                {/* ─── Sidebar (fixed, never scrolls) ─── */}
                <aside className="w-52 shrink-0 space-y-1 overflow-y-auto">
                    {TABS.map(({ id, label, icon: Icon, description }) => (
                        <button
                            key={id}
                            onClick={() => setActiveTab(id)}
                            className={`w-full flex items-start gap-3 px-3.5 py-3 rounded-xl text-left transition-all duration-200 group ${activeTab === id
                                ? 'bg-brand-500/10 dark:bg-brand-500/15 ring-1 ring-brand-500/20'
                                : 'hover:bg-slate-100 dark:hover:bg-white/5'
                                }`}
                        >
                            <Icon className={`w-4 h-4 mt-0.5 shrink-0 transition-colors ${activeTab === id
                                ? 'text-brand-500'
                                : 'text-slate-400 group-hover:text-slate-600 dark:group-hover:text-slate-300'
                                }`} />
                            <div className="min-w-0">
                                <div className={`text-sm font-semibold transition-colors ${activeTab === id
                                    ? 'text-brand-600 dark:text-brand-400'
                                    : 'text-slate-700 dark:text-slate-200'
                                    }`}>
                                    {label}
                                </div>
                                <div className="text-[11px] text-slate-400 dark:text-slate-500 leading-tight mt-0.5">
                                    {description}
                                </div>
                            </div>
                        </button>
                    ))}
                </aside>

                {/* ─── Tab Content ─── */}
                <div className="flex-1 min-w-0 overflow-y-auto pb-24 pr-1">
                    {activeTab === 'general' && (
                        <GeneralTab
                            settings={settings}
                            identity={identity}
                            setIdentity={setIdentity}
                            botName={botName}
                            setBotName={setBotName}
                            currency={currency}
                            setCurrency={setCurrency}
                            businessProfile={businessProfile}
                            setBusinessProfile={setBusinessProfile}
                            canSwitchEdition={canSwitchEdition}
                            updateSettings={updateSettings}
                        />
                    )}
                    {activeTab === 'automation' && (
                        <AutomationTab
                            settings={settings}
                            identity={identity}
                            setIdentity={setIdentity}
                            handleToggle={handleToggle}
                            moodDetection={moodDetection}
                            setMoodDetection={setMoodDetection}
                        />
                    )}
                    {activeTab === 'memory' && (
                        <MemoryTab
                            settings={settings}
                            memoryEnabled={memoryEnabled}
                            handleConversationMemoryToggle={handleConversationMemoryToggle}
                            personalNotes={personalNotes}
                            setPersonalNotes={setPersonalNotes}
                            contactCategories={contactCategories}
                            setContactCategories={setContactCategories}
                            contacts={contacts}
                            personalAnalytics={personalAnalytics}
                            setPersonalAnalytics={setPersonalAnalytics}
                        />
                    )}
                    {activeTab === 'contacts' && (
                        <ContactsTab
                            settings={settings}
                            handleToggle={handleToggle}
                            whitelist={whitelist}
                            setWhitelist={setWhitelist}
                            blacklist={blacklist}
                            setBlacklist={setBlacklist}
                        />
                    )}
                    {activeTab === 'system' && (
                        <SystemTab
                            settings={settings}
                            licenseKey={licenseKey}
                            setLicenseKey={setLicenseKey}
                            isValidating={isValidating}
                            handleValidateLicense={handleValidateLicense}
                        />
                    )}
                </div>
            </div>

            {/* ─── Sticky Save Bar ─── */}
            <div className="fixed bottom-0 left-0 right-0 z-50">
                <div className="max-w-6xl mx-auto px-6 py-4">
                    <div className="flex items-center justify-between glass rounded-2xl px-6 py-3 shadow-xl shadow-black/10 border border-slate-200/60 dark:border-white/10">
                        <div className="flex items-center gap-3">
                            {saveStatus === 'success' && (
                                <span className="text-sm font-medium text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5 animate-fade-in">
                                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                                    </svg>
                                    Saved successfully
                                </span>
                            )}
                            {saveStatus === 'error' && (
                                <span className="text-sm font-medium text-rose-600 dark:text-rose-400 animate-fade-in">
                                    Failed to save — try again
                                </span>
                            )}
                            {saveStatus === 'idle' && (
                                <span className="text-xs text-slate-400">
                                    Changes are saved when you click Save
                                </span>
                            )}
                        </div>
                        <button
                            onClick={handleSave}
                            disabled={saveStatus === 'success'}
                            className={`px-6 py-2.5 rounded-xl text-sm font-bold shadow-lg transition-all active:scale-95 ${saveStatus === 'success'
                                ? 'bg-emerald-500 text-white shadow-emerald-500/20'
                                : 'bg-brand-600 hover:bg-brand-500 text-white shadow-brand-500/20'
                                }`}
                        >
                            {saveStatus === 'success' ? '✓ Saved' : 'Save Changes'}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    )
}


// ═══════════════════════════════════════════════════════════════
// TAB: General
// ═══════════════════════════════════════════════════════════════
function GeneralTab({
    settings, identity, setIdentity, botName, setBotName,
    currency, setCurrency, businessProfile, setBusinessProfile,
    canSwitchEdition, updateSettings
}: {
    settings: Settings
    identity: { mode: 'assistant' | 'me'; customInstructions: string }
    setIdentity: React.Dispatch<React.SetStateAction<typeof identity>>
    botName: string
    setBotName: (v: string) => void
    currency: string
    setCurrency: (v: string) => void
    businessProfile: any
    setBusinessProfile: React.Dispatch<React.SetStateAction<typeof businessProfile>>
    canSwitchEdition: boolean
    updateSettings: (s: Partial<Settings>) => void
}) {
    return (
        <div className="space-y-6">
            <TabHeader
                icon={<Settings2 className="w-5 h-5" />}
                title="General"
                subtitle="How the bot identifies itself and your workspace preferences."
            />

            {/* Edition Switcher */}
            {canSwitchEdition && (
                <Card>
                    <CardRow label="Workspace Edition" hint="Switch between feature sets. Business mode keeps the interface more constrained.">
                        <div className="flex bg-slate-100 dark:bg-stone-950 p-1 rounded-xl border border-slate-200 dark:border-white/5 w-full max-w-xs">
                            {(['personal', 'business', 'dev'] as const).map((edition) => (
                                <button
                                    key={edition}
                                    onClick={async () => {
                                        updateSettings({ edition })
                                        await window.electron.saveSettings({ edition })
                                    }}
                                    className={`flex-1 px-3 py-2 rounded-lg text-xs font-bold transition-all duration-200 uppercase tracking-wider ${settings.edition === edition
                                        ? 'bg-white dark:bg-surface-800 text-brand-600 dark:text-brand-400 shadow-lg ring-1 ring-black/5'
                                        : 'text-slate-400 hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300'
                                        }`}
                                >
                                    {edition}
                                </button>
                            ))}
                        </div>
                    </CardRow>
                </Card>
            )}

            {/* Identity */}
            <Card>
                <CardRow label="Identity Mode" hint="Choose whether replies sound like an assistant or like you.">
                    <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-white/10 dark:bg-black/20 max-w-xs">
                        <button
                            onClick={() => setIdentity(prev => ({ ...prev, mode: 'assistant' }))}
                            className={`rounded-lg px-3 py-2 text-xs font-semibold transition-all ${identity.mode === 'assistant'
                                ? 'bg-white text-brand-600 shadow dark:bg-surface-800 dark:text-brand-400'
                                : 'text-slate-500 hover:text-slate-700 dark:text-slate-400'
                                }`}
                        >
                            Assistant
                        </button>
                        <button
                            onClick={() => setIdentity(prev => ({ ...prev, mode: 'me' }))}
                            className={`rounded-lg px-3 py-2 text-xs font-semibold transition-all ${identity.mode === 'me'
                                ? 'bg-white text-brand-600 shadow dark:bg-surface-800 dark:text-brand-400'
                                : 'text-slate-500 hover:text-slate-700 dark:text-slate-400'
                                }`}
                        >
                            Owner
                        </button>
                    </div>
                </CardRow>
                <div className={`rounded-lg px-3 py-2 text-xs leading-5 ${identity.mode === 'assistant'
                    ? 'bg-blue-50/70 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300'
                    : 'bg-amber-50/70 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300'
                    }`}>
                    {identity.mode === 'assistant'
                        ? `Replies stay in assistant mode and can identify as ${botName} if asked.`
                        : 'Replies mimic your voice directly and lean on your learned style.'}
                </div>
            </Card>

            {/* Profile Fields */}
            <Card>
                <CardRow label="Bot Name" hint="The name the assistant can use when asked who it is.">
                    <input
                        type="text"
                        value={botName}
                        onChange={e => setBotName(e.target.value)}
                        placeholder="JStar"
                        className="settings-input max-w-xs"
                    />
                </CardRow>
                {isFeatureEnabled(settings.edition || 'personal', 'currencySettings') && (
                    <CardRow label="Currency Symbol" hint="Used in product catalog and pricing replies.">
                        <input
                            type="text"
                            value={currency}
                            onChange={e => setCurrency(e.target.value)}
                            placeholder="₦"
                            className="settings-input w-20"
                        />
                    </CardRow>
                )}
            </Card>

            {/* Business Profile */}
            {isFeatureEnabled(settings.edition || 'personal', 'businessProfile') && (
                <Card title="Business Profile" subtitle="These fields help the model make contextual replies.">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <FieldGroup label="Business Name">
                            <input
                                type="text"
                                value={businessProfile.name}
                                onChange={e => setBusinessProfile((prev: typeof businessProfile) => ({ ...prev, name: e.target.value }))}
                                placeholder="JStar Films"
                                className="settings-input"
                            />
                        </FieldGroup>
                        <FieldGroup label="Industry">
                            <input
                                type="text"
                                value={businessProfile.industry}
                                onChange={e => setBusinessProfile((prev: typeof businessProfile) => ({ ...prev, industry: e.target.value }))}
                                placeholder="Photography & Videography"
                                className="settings-input"
                            />
                        </FieldGroup>
                    </div>
                    <FieldGroup label="Target Audience">
                        <input
                            type="text"
                            value={businessProfile.targetAudience}
                            onChange={e => setBusinessProfile((prev: typeof businessProfile) => ({ ...prev, targetAudience: e.target.value }))}
                            placeholder="Couples getting married, Corporate clients..."
                            className="settings-input"
                        />
                    </FieldGroup>
                    <FieldGroup label="Brand Tone">
                        <div className="flex flex-wrap gap-2">
                            {(['professional', 'friendly', 'enthusiastic', 'formal'] as const).map((tone) => (
                                <button
                                    key={tone}
                                    onClick={() => setBusinessProfile((prev: typeof businessProfile) => ({ ...prev, tone }))}
                                    className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize border transition-all ${businessProfile.tone === tone
                                        ? 'bg-brand-500/10 border-brand-500 text-brand-600 dark:text-brand-400'
                                        : 'bg-slate-50 dark:bg-surface-800 border-slate-200 dark:border-white/10 text-slate-500 hover:bg-slate-100 dark:hover:bg-white/5'
                                        }`}
                                >
                                    {tone}
                                </button>
                            ))}
                        </div>
                    </FieldGroup>
                    <FieldGroup label="Business Description">
                        <textarea
                            value={businessProfile.description}
                            onChange={e => setBusinessProfile((prev: typeof businessProfile) => ({ ...prev, description: e.target.value }))}
                            placeholder="We specialize in cinematic wedding films and high-end corporate video production..."
                            className="settings-input h-24 resize-none"
                        />
                    </FieldGroup>
                </Card>
            )}
        </div>
    )
}


// ═══════════════════════════════════════════════════════════════
// TAB: Automation
// ═══════════════════════════════════════════════════════════════
function AutomationTab({
    settings, identity, setIdentity, handleToggle, moodDetection, setMoodDetection
}: {
    settings: Settings
    identity: { mode: 'assistant' | 'me'; customInstructions: string }
    setIdentity: React.Dispatch<React.SetStateAction<typeof identity>>
    handleToggle: (key: keyof Settings, value: boolean) => Promise<void>
    moodDetection: { enabled: boolean; sensitivity: 'low' | 'medium' | 'high' }
    setMoodDetection: React.Dispatch<React.SetStateAction<typeof moodDetection>>
}) {
    return (
        <div className="space-y-6">
            <TabHeader
                icon={<Zap className="w-5 h-5" />}
                title="Automation"
                subtitle="Control how and when the bot sends replies."
            />

            {/* Core Switches */}
            <Card title="Reply Control" subtitle="Core switches that change runtime behavior.">
                <div className="space-y-1">
                    <ToggleRow
                        title="Draft Mode"
                        description="Hold replies as drafts instead of sending automatically."
                        checked={settings.draftMode}
                        onChange={(v) => handleToggle('draftMode', v)}
                    />
                    <ToggleRow
                        title="Safe Mode"
                        description="Add delays and typing indicators so replies feel natural."
                        checked={settings.safeModeEnabled}
                        onChange={(v) => handleToggle('safeModeEnabled', v)}
                    />
                    <ToggleRow
                        title="Reply to Unread Backlog"
                        description="If off, only messages after startup are eligible."
                        checked={settings.replyToUnreadBacklog}
                        onChange={(v) => handleToggle('replyToUnreadBacklog', v)}
                    />
                    <ToggleRow
                        title="Human Handover"
                        description="Pause when the contact explicitly asks for a human."
                        checked={settings.humanHandoverEnabled}
                        onChange={(v) => handleToggle('humanHandoverEnabled', v)}
                    />
                </div>
            </Card>

            {/* Media Capabilities */}
            <Card title="Media Processing" subtitle="What the bot can understand beyond text.">
                <div className="space-y-1">
                    <ToggleRow
                        title="Voice Notes"
                        description="Transcribe incoming voice notes for reasoning."
                        checked={settings.voiceEnabled}
                        onChange={(v) => handleToggle('voiceEnabled', v)}
                    />
                    <ToggleRow
                        title="Vision"
                        description="Analyze incoming images, stickers, and videos."
                        checked={settings.visionEnabled}
                        onChange={(v) => handleToggle('visionEnabled', v)}
                    />
                </div>
            </Card>

            {/* Mood Detection */}
            {isFeatureEnabled(settings.edition || 'personal', 'moodDetection') && (
                <Card title="Mood Detection" subtitle="Influences tone guidance and pause recommendations.">
                    <MoodDetectionPanel
                        moodDetection={moodDetection}
                        onToggleEnabled={(enabled) => setMoodDetection(prev => ({ ...prev, enabled }))}
                        onSetSensitivity={(sensitivity) => setMoodDetection(prev => ({ ...prev, sensitivity }))}
                    />
                </Card>
            )}

            {/* Custom Rules */}
            <Card title="Custom Rules" subtitle={identity.mode === 'me' ? 'Layered over your style profile.' : 'Extra instructions the model follows.'}>
                <textarea
                    value={identity.customInstructions}
                    onChange={(e) => setIdentity(prev => ({ ...prev, customInstructions: e.target.value }))}
                    placeholder={identity.mode === 'assistant'
                        ? 'e.g. Never mention price directly, always ask for a budget first.'
                        : 'e.g. I never use exclamation marks. Keep it dry and brief.'}
                    className="settings-input h-28 resize-none"
                />
            </Card>
        </div>
    )
}


// ═══════════════════════════════════════════════════════════════
// TAB: Memory
// ═══════════════════════════════════════════════════════════════
function MemoryTab({
    settings, memoryEnabled, handleConversationMemoryToggle,
    personalNotes, setPersonalNotes, contactCategories, setContactCategories,
    contacts, personalAnalytics, setPersonalAnalytics
}: {
    settings: Settings
    memoryEnabled: boolean
    handleConversationMemoryToggle: (enabled: boolean) => Promise<void>
    personalNotes: any[]
    setPersonalNotes: React.Dispatch<React.SetStateAction<any[]>>
    contactCategories: any[]
    setContactCategories: React.Dispatch<React.SetStateAction<any[]>>
    contacts: any[]
    personalAnalytics: { enabled: boolean; showDailyStats: boolean; showWeeklyStats: boolean; showMonthlyStats: boolean }
    setPersonalAnalytics: React.Dispatch<React.SetStateAction<typeof personalAnalytics>>
}) {
    return (
        <div className="space-y-6">
            <TabHeader
                icon={<Brain className="w-5 h-5" />}
                title="Memory & Context"
                subtitle="What the bot remembers and the context tools it has access to."
            />

            {/* Conversation Memory */}
            <Card title="Memory Model">
                {FEATURE_DEFAULTS[settings.edition || 'personal'].memory.enabled && (
                    <ToggleRow
                        title="Conversation Memory"
                        description="Store semantic chat history per contact for retrieval during future replies."
                        checked={memoryEnabled}
                        onChange={handleConversationMemoryToggle}
                    />
                )}
                <div className="rounded-lg border border-slate-200 bg-white/70 p-3 text-xs dark:border-white/10 dark:bg-white/[0.03]">
                    <div className="font-medium text-slate-900 dark:text-white">Thread Lifecycle Protection</div>
                    <p className="mt-0.5 text-slate-500 leading-5">
                        Always on. Pause and dead-thread state persist across restarts.
                    </p>
                </div>
            </Card>

            {/* Style Learning */}
            {(FEATURE_DEFAULTS[settings.edition || 'personal'].styleLearning || FEATURE_DEFAULTS[settings.edition || 'personal'].memory.enabled) && (
                <Card title="Style Learning" subtitle="Samples and style rules the model uses to keep your voice consistent.">
                    <StyleMemoryPanel />
                </Card>
            )}

            {/* Personal Notes */}
            {isFeatureEnabled(settings.edition || 'personal', 'personalNotes') && (
                <Card title="Personal Notes" subtitle="Private notes the judge and reply generator can use for context.">
                    <PersonalNotesPanel
                        notes={personalNotes}
                        categories={contactCategories}
                        contacts={contacts}
                        onAddNote={(note) => setPersonalNotes(prev => [...prev, { ...note, id: Date.now().toString() }])}
                        onUpdateNote={(id, updates) => setPersonalNotes(prev =>
                            prev.map(note => note.id === id ? { ...note, ...updates } : note)
                        )}
                        onDeleteNote={(id) => setPersonalNotes(prev => prev.filter(note => note.id !== id))}
                    />
                </Card>
            )}

            {/* Contact Categories */}
            {isFeatureEnabled(settings.edition || 'personal', 'contactCategories') && (
                <Card title="Contact Categories" subtitle="Relationship labels for organizing contacts.">
                    <ContactCategoriesPanel
                        categories={contactCategories}
                        onAddCategory={(category) => setContactCategories(prev => [...prev, { ...category, id: Date.now().toString() }])}
                        onUpdateCategory={(id, updates) => setContactCategories(prev =>
                            prev.map(category => category.id === id ? { ...category, ...updates } : category)
                        )}
                        onDeleteCategory={(id) => setContactCategories(prev => prev.filter(category => category.id !== id))}
                    />
                </Card>
            )}

            {/* Personal Analytics */}
            {isFeatureEnabled(settings.edition || 'personal', 'personalAnalytics') && (
                <Card title="Personal Analytics" subtitle="Visibility controls only. This does not change core reply logic.">
                    <PersonalAnalyticsPanel
                        analytics={personalAnalytics}
                        onToggleEnabled={(enabled) => setPersonalAnalytics(prev => ({ ...prev, enabled }))}
                        onToggleDaily={(show) => setPersonalAnalytics(prev => ({ ...prev, showDailyStats: show }))}
                        onToggleWeekly={(show) => setPersonalAnalytics(prev => ({ ...prev, showWeeklyStats: show }))}
                        onToggleMonthly={(show) => setPersonalAnalytics(prev => ({ ...prev, showMonthlyStats: show }))}
                    />
                </Card>
            )}
        </div>
    )
}


// ═══════════════════════════════════════════════════════════════
// TAB: Contacts
// ═══════════════════════════════════════════════════════════════
function ContactsTab({
    settings, handleToggle, whitelist, setWhitelist, blacklist, setBlacklist
}: {
    settings: Settings
    handleToggle: (key: keyof Settings, value: boolean) => Promise<void>
    whitelist: string[]
    setWhitelist: (items: string[]) => void
    blacklist: string[]
    setBlacklist: (items: string[]) => void
}) {
    return (
        <div className="space-y-6">
            <TabHeader
                icon={<Users className="w-5 h-5" />}
                title="Contacts & Access"
                subtitle="Who the bot answers, and what gets blocked before the model runs."
            />

            {/* Contact Management */}
            {isFeatureEnabled(settings.edition || 'personal', 'contactManagement') && (
                <Card>
                    <ContactManagementPanel />
                </Card>
            )}

            {/* Filtering Toggles */}
            <Card title="Filtering Rules">
                <div className="space-y-1">
                    <ToggleRow
                        title="Ignore Groups"
                        description="Do not reply to group chats automatically."
                        checked={settings.ignoreGroups}
                        onChange={(v) => handleToggle('ignoreGroups', v)}
                    />
                    <ToggleRow
                        title="Ignore Statuses"
                        description="Do not reply to broadcast status updates."
                        checked={settings.ignoreStatuses}
                        onChange={(v) => handleToggle('ignoreStatuses', v)}
                    />
                    <ToggleRow
                        title="Unsaved Contacts Only"
                        description="Restrict automation to new numbers instead of saved contacts."
                        checked={settings.unsavedContactsOnly}
                        onChange={(v) => handleToggle('unsavedContactsOnly', v)}
                    />
                </div>
            </Card>

            {/* Whitelist / Blacklist */}
            <div className="grid gap-6 lg:grid-cols-2">
                <StringListEditor
                    title="Whitelist"
                    description="Always allow these numbers through the filters."
                    items={whitelist}
                    setItems={setWhitelist}
                    placeholder="e.g. 2348012345678"
                    color="emerald"
                />
                <StringListEditor
                    title="Blacklist"
                    description="Hard block these numbers from automation."
                    items={blacklist}
                    setItems={setBlacklist}
                    placeholder="e.g. 2348012345678"
                    color="rose"
                />
            </div>
        </div>
    )
}


// ═══════════════════════════════════════════════════════════════
// TAB: System
// ═══════════════════════════════════════════════════════════════
function SystemTab({
    settings, licenseKey, setLicenseKey, isValidating, handleValidateLicense
}: {
    settings: Settings
    licenseKey: string
    setLicenseKey: (v: string) => void
    isValidating: boolean
    handleValidateLicense: () => Promise<void>
}) {
    return (
        <div className="space-y-6">
            <TabHeader
                icon={<Key className="w-5 h-5" />}
                title="System"
                subtitle="License, developer tools, and dangerous actions."
            />

            {/* License */}
            <Card title="License">
                <CardRow
                    label="License Key"
                    hint={
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase ${settings.licenseStatus === 'active'
                            ? 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20'
                            : 'bg-amber-500/10 text-amber-500 border border-amber-500/20'
                            }`}>
                            {settings.licenseStatus}
                        </span>
                    }
                >
                    <div className="flex gap-2 max-w-md">
                        <input
                            type="password"
                            value={licenseKey}
                            onChange={(e) => setLicenseKey(e.target.value)}
                            placeholder="XXXX-XXXX-XXXX-XXXX"
                            className="settings-input flex-1"
                        />
                        <button
                            onClick={handleValidateLicense}
                            disabled={isValidating}
                            className="px-4 py-2 bg-slate-200 dark:bg-surface-800 text-slate-600 dark:text-slate-300 rounded-lg text-sm font-medium hover:bg-slate-300 dark:hover:bg-white/10 transition-colors disabled:opacity-50 shrink-0"
                        >
                            {isValidating ? 'Verifying...' : 'Verify'}
                        </button>
                    </div>
                </CardRow>
            </Card>

            {/* Developer Zone */}
            <Card
                title="Developer Zone"
                subtitle="Dangerous actions — handle with care."
                variant="danger"
            >
                <div className="flex items-center justify-between">
                    <div>
                        <h4 className="text-sm font-medium text-rose-900 dark:text-rose-200">Reset & Seed Database</h4>
                        <p className="text-xs text-rose-700/70 dark:text-rose-300/70 mt-0.5">
                            Wipes all products and loads sample data.
                        </p>
                    </div>
                    <button
                        onClick={async () => {
                            if (confirm('WARNING: This will delete all your current products and settings. Are you sure?')) {
                                const res = await window.electron.seedDB()
                                if (res.success) {
                                    alert('Database seeded successfully! Please restart the app.')
                                    window.location.reload()
                                } else {
                                    alert('Failed to seed database: ' + res.error)
                                }
                            }
                        }}
                        className="px-4 py-2 bg-rose-500 hover:bg-rose-600 text-white rounded-lg text-sm font-medium transition-colors shadow-lg shadow-rose-500/20 shrink-0"
                    >
                        Seed Data
                    </button>
                </div>
            </Card>
        </div>
    )
}


// ═══════════════════════════════════════════════════════════════
// SHARED COMPONENTS
// ═══════════════════════════════════════════════════════════════

function TabHeader({ icon, title, subtitle }: {
    icon: React.ReactNode
    title: string
    subtitle: string
}) {
    return (
        <div className="flex items-start gap-3 pb-2">
            <div className="mt-0.5 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-brand-500/10 text-brand-500 shrink-0">
                {icon}
            </div>
            <div>
                <h2 className="text-xl font-bold text-slate-900 dark:text-white">{title}</h2>
                <p className="text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>
            </div>
        </div>
    )
}

function Card({
    title, subtitle, children, variant = 'default'
}: {
    title?: string
    subtitle?: string
    children: React.ReactNode
    variant?: 'default' | 'danger'
}) {
    return (
        <div className={`rounded-2xl p-5 space-y-4 ${variant === 'danger'
            ? 'glass border border-rose-500/20 bg-rose-500/5'
            : 'glass'
            }`}>
            {title && (
                <div>
                    <h3 className={`font-semibold ${variant === 'danger'
                        ? 'text-rose-900 dark:text-rose-200'
                        : 'text-slate-900 dark:text-white'
                        }`}>{title}</h3>
                    {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
                </div>
            )}
            {children}
        </div>
    )
}

function CardRow({ label, hint, children }: {
    label: string
    hint?: React.ReactNode
    children: React.ReactNode
}) {
    return (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between py-2">
            <div className="min-w-0">
                <div className="text-sm font-medium text-slate-700 dark:text-slate-200">{label}</div>
                {hint && (
                    typeof hint === 'string'
                        ? <div className="text-xs text-slate-400 mt-0.5">{hint}</div>
                        : <div className="mt-0.5">{hint}</div>
                )}
            </div>
            <div className="shrink-0">{children}</div>
        </div>
    )
}

function FieldGroup({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <div className="space-y-1.5">
            <label className="text-sm font-medium text-slate-700 dark:text-slate-300">{label}</label>
            {children}
        </div>
    )
}

function ToggleRow({
    title, description, checked, onChange
}: {
    title: string
    description: string
    checked: boolean
    onChange: (value: boolean) => void
}) {
    return (
        <div className="flex items-center justify-between gap-4 py-3 border-b border-slate-100 dark:border-white/5 last:border-0">
            <div className="min-w-0">
                <h4 className="text-sm font-medium text-slate-900 dark:text-white">{title}</h4>
                <p className="text-xs text-slate-500 leading-relaxed">{description}</p>
            </div>
            <button
                role="switch"
                aria-checked={checked}
                onClick={() => onChange(!checked)}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 ${checked ? 'bg-brand-500' : 'bg-slate-300 dark:bg-slate-700'
                    }`}
            >
                <span className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out mt-0.5 ${checked ? 'translate-x-[22px]' : 'translate-x-0.5'
                    }`} />
            </button>
        </div>
    )
}

function StringListEditor({
    title, description, items, setItems, placeholder, color = 'brand'
}: {
    title: string
    description: string
    items: string[]
    setItems: (items: string[]) => void
    placeholder: string
    color?: 'brand' | 'emerald' | 'rose'
}) {
    const [newItem, setNewItem] = useState('')

    const handleAdd = () => {
        if (!newItem.trim()) return
        const clean = newItem.trim().replace(/[\s+]/g, '')
        if (items.includes(clean)) { setNewItem(''); return }
        setItems([...items, clean])
        setNewItem('')
    }

    const handleDelete = (item: string) => setItems(items.filter(i => i !== item))

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === 'Enter') { e.preventDefault(); handleAdd() }
    }

    const dotColor = {
        brand: 'bg-brand-500',
        emerald: 'bg-emerald-500',
        rose: 'bg-rose-500'
    }

    return (
        <Card>
            <div className="flex items-center gap-2 mb-1">
                <span className={`w-2 h-2 rounded-full ${dotColor[color]}`} />
                <h3 className="font-semibold text-slate-900 dark:text-white text-sm">{title}</h3>
            </div>
            <p className="text-xs text-slate-500 mb-3">{description}</p>

            <div className="flex gap-2 mb-3">
                <input
                    type="text"
                    value={newItem}
                    onChange={(e) => setNewItem(e.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder={placeholder}
                    className="settings-input flex-1"
                />
                <button
                    onClick={handleAdd}
                    className="p-2 rounded-lg bg-slate-100 dark:bg-surface-800 hover:bg-slate-200 dark:hover:bg-white/10 transition-colors text-slate-500"
                >
                    <Plus className="w-4 h-4" />
                </button>
            </div>

            <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
                {items.length === 0 ? (
                    <div className="text-center py-4 text-xs text-slate-400 italic">
                        No numbers added
                    </div>
                ) : (
                    items.map(item => (
                        <div key={item} className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-50/50 dark:bg-surface-800/50 border border-slate-100 dark:border-white/5">
                            <span className="text-sm font-mono text-slate-600 dark:text-slate-300">{item}</span>
                            <button
                                onClick={() => handleDelete(item)}
                                className="text-slate-400 hover:text-rose-500 transition-colors"
                            >
                                <Trash2 className="w-3.5 h-3.5" />
                            </button>
                        </div>
                    ))
                )}
            </div>
        </Card>
    )
}
