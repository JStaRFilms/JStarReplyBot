import { useEffect } from 'react'
import { Home, Link, Brain, Settings, FileText, Sun, Moon, ShoppingBag } from 'lucide-react'
import { useAppStore, useSettingsStore, useStatsStore, useDraftsStore, useLogsStore, useDocumentsStore, useActivityStore, useCatalogStore, type ActivityEntry } from './store'
import type { DraftMessage, LogEntry, Stats } from '../../shared/types'
import { useFeatureGating } from './hooks/useFeatureGating'
import HomePage from './pages/Home'
import ConnectPage from './pages/Connect'
import BrainPage from './pages/Brain'
import SettingsPage from './pages/Settings'
import LogsPage from './pages/Logs'
import CatalogPage from './pages/Catalog'

const navItems = [
    { id: 'home' as const, label: 'Home', icon: Home, feature: 'smartQueue' },
    { id: 'connect' as const, label: 'Connect', icon: Link, feature: 'smartQueue' },
    { id: 'brain' as const, label: 'Brain', icon: Brain, feature: 'memory' },
    { id: 'catalog' as const, label: 'Catalog', icon: ShoppingBag, feature: 'productCatalog' },
    { id: 'settings' as const, label: 'Settings', icon: Settings, feature: 'smartQueue' },
    { id: 'logs' as const, label: 'Logs', icon: FileText, feature: 'debugTools' }
]

export default function App() {
    const { activePage, setActivePage, isDark, toggleTheme, connectionStatus, setConnectionStatus } = useAppStore()
    const { setSettings } = useSettingsStore()
    const { setStats } = useStatsStore()
    const { addDraft, setDrafts } = useDraftsStore()
    const { addLog, setLogs } = useLogsStore()
    const { setDocuments } = useDocumentsStore()
    const { addActivity } = useActivityStore()
    const { setCatalog } = useCatalogStore()
    const features = useFeatureGating()

    // Initialize data on mount
    useEffect(() => {
        async function init() {
            try {
                // Load settings
                const settingsRes = await window.electron.getSettings()
                if (settingsRes.success && settingsRes.data) {
                    setSettings(settingsRes.data)
                }

                // Load stats
                const statsRes = await window.electron.getStats()
                if (statsRes.success && statsRes.data) {
                    setStats(statsRes.data)
                }

                // Load drafts
                const draftsRes = await window.electron.getDrafts()
                if (draftsRes.success && draftsRes.data) {
                    setDrafts(draftsRes.data)
                }

                // Load logs
                const logsRes = await window.electron.getLogs()
                if (logsRes.success && logsRes.data) {
                    setLogs(logsRes.data)
                }

                // Load documents
                const docsRes = await window.electron.getDocuments()
                if (docsRes.success && docsRes.data) {
                    setDocuments(docsRes.data)
                }

                // Load catalog
                const catalogRes = await window.electron.getCatalog()
                if (catalogRes.success && catalogRes.data) {
                    setCatalog(catalogRes.data)
                }

                // Check connection status
                const statusRes = await window.electron.getStatus()
                if (statusRes.success && statusRes.data) {
                    setConnectionStatus(statusRes.data.status as any)
                }
            } catch (error) {
                console.error('Init error:', error)
            }
        }

        init()

        // Set up event listeners
        const unsubQR = window.electron.onQRCode(() => {
            setConnectionStatus('qr_ready')
        })
        const unsubAuthenticated = window.electron.onAuthenticated(() => {
            setConnectionStatus('connecting')
        })
        const unsubReady = window.electron.onReady(() => {
            setConnectionStatus('connected')
        })
        const unsubDisconnected = window.electron.onDisconnected(() => {
            setConnectionStatus('disconnected')
        })
        const unsubDraft = window.electron.onNewDraft((draft: DraftMessage) => {
            addDraft(draft)
        })
        const unsubLog = window.electron.onLog((entry: LogEntry) => {
            addLog(entry)
        })
        const unsubActivity = window.electron.onActivity((activity: ActivityEntry) => {
            addActivity(activity)
        })
        const unsubStats = window.electron.onStatsUpdate((stats: Stats) => {
            setStats(stats)
        })

        return () => {
            unsubQR()
            unsubAuthenticated()
            unsubReady()
            unsubDisconnected()
            unsubDraft()
            unsubLog()
            unsubActivity()
            unsubStats()
        }
    }, [])

    const renderPage = () => {
        switch (activePage) {
            case 'home': return <HomePage />
            case 'connect': return <ConnectPage />
            case 'brain': return <BrainPage />
            case 'catalog': return <CatalogPage />
            case 'settings': return <SettingsPage />
            case 'logs': return <LogsPage />
            default: {
                // Exhaustive check - TypeScript will error if a case is missing
                const _exhaustiveCheck: never = activePage
                return _exhaustiveCheck
            }
        }
    }

    return (
        <div className="min-h-screen p-6 flex flex-col">
            {/* Top Navigation */}
            <nav className="flex items-center justify-between mb-8">
                <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-brand-500 to-brand-700 flex items-center justify-center font-bold text-white shadow-lg">
                        J
                    </div>
                    <h1 className="font-bold text-xl tracking-tight text-slate-900 dark:text-white">
                        JStarReplyBot
                    </h1>
                </div>

                {/* Center Navigation */}
                <div className="hidden md:flex items-center gap-1 bg-slate-100/50 dark:bg-white/5 p-1 rounded-xl border border-slate-200/50 dark:border-white/5 backdrop-blur-md">
                    {navItems.map(({ id, label, icon: Icon, feature }) => {
                        // Check if feature is available
                        const isAvailable = features[feature as keyof typeof features]

                        if (!isAvailable) return null

                        return (
                            <button
                                key={id}
                                onClick={() => setActivePage(id)}
                                className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium transition-all duration-200 ${activePage === id
                                    ? 'bg-white dark:bg-brand-600 text-brand-600 dark:text-white shadow-sm'
                                    : 'text-slate-500 dark:text-slate-400 hover:bg-white/50 dark:hover:bg-white/5 hover:text-slate-700 dark:hover:text-slate-200'
                                    }`}
                            >
                                <Icon className="w-3.5 h-3.5" />
                                {label}
                            </button>
                        )
                    })}
                </div>

                <div className="flex items-center gap-4">
                    {/* Connection Status */}
                    <div className={`flex items-center gap-2 px-3 py-1.5 glass rounded-full ring-1 ${connectionStatus === 'connected'
                        ? 'ring-emerald-500/20'
                        : connectionStatus === 'qr_ready'
                            ? 'ring-amber-500/20'
                            : 'ring-slate-500/20'
                        }`}>
                        <span className="relative flex h-2.5 w-2.5">
                            {connectionStatus === 'connected' && (
                                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                            )}
                            <span className={`relative inline-flex rounded-full h-2.5 w-2.5 ${connectionStatus === 'connected'
                                ? 'bg-emerald-500'
                                : connectionStatus === 'qr_ready'
                                    ? 'bg-amber-500'
                                    : 'bg-slate-500'
                                }`} />
                        </span>
                        <span className={`text-xs font-semibold ${connectionStatus === 'connected'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : connectionStatus === 'qr_ready'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-slate-600 dark:text-slate-400'
                            }`}>
                            {connectionStatus === 'connected' ? 'WhatsApp Connected'
                                : connectionStatus === 'qr_ready' ? 'Scan QR Code'
                                    : connectionStatus === 'connecting' ? 'Connecting...'
                                        : 'Disconnected'}
                        </span>
                    </div>

                    {/* Theme Toggle */}
                    <button
                        onClick={toggleTheme}
                        className="glass p-2 rounded-full hover:scale-110 transition-transform"
                    >
                        {isDark ? (
                            <Moon className="w-5 h-5 text-slate-300" />
                        ) : (
                            <Sun className="w-5 h-5 text-slate-600" />
                        )}
                    </button>
                </div>
            </nav>



            {/* Page Content */}
            <main className="flex-1">
                {renderPage()}
            </main>
        </div>
    )
}
