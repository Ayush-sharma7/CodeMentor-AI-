import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  LayoutDashboard,
  Sparkles,
  BookOpen,
  TerminalSquare,
  HelpCircle,
  BarChart3,
  Cpu,
  Database,
  ShieldCheck,
  Menu,
  X,
  Sun,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Briefcase,
  Map,
  Bookmark,
  MessageSquarePlus,
  Compass,
  Shield,
  AlertTriangle,
  RotateCcw,
  Activity,
  Settings,
} from 'lucide-react'
import { api, authStorage } from './api.js'
import { clearUserDrafts } from './draftStorage.js'
import {
  isValidDashboardPayload,
  moduleToPath,
  parseModuleFromLocation,
  parseProblemFromLocation,
} from './utils.js'
import DashboardView from './components/DashboardView.jsx'
import FeedbackModal from './components/FeedbackModal.jsx'
import ProfileMenu from './components/ProfileMenu.jsx'
import AuthModal from './components/AuthModal.jsx'
import ProfileModal from './components/ProfileModal.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import QuickJumpModal from './components/QuickJumpModal.jsx'
import OnboardingModal from './components/OnboardingModal.jsx'
import LegalModal from './components/LegalModal.jsx'
import AdminDiagnosticsModal from './components/AdminDiagnosticsModal.jsx'
import { DashboardSkeleton } from './components/Skeleton.jsx'
import { ToastProvider, useToast } from './components/ToastContext.jsx'

const AssistantView = lazy(() => import('./components/AssistantView.jsx'))
const DsaLearningView = lazy(() => import('./components/DsaLearningView.jsx'))
const PlaygroundView = lazy(() => import('./components/PlaygroundView.jsx'))
const QuizView = lazy(() => import('./components/QuizView.jsx'))
const AnalyticsView = lazy(() => import('./components/AnalyticsView.jsx'))
const InterviewView = lazy(() => import('./components/InterviewView.jsx'))
const RoadmapView = lazy(() => import('./components/RoadmapView.jsx'))
const SnippetsView = lazy(() => import('./components/SnippetsView.jsx'))

const NAV_GROUPS = [
  {
    label: 'Overview',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { id: 'analytics', label: 'Analytics', icon: BarChart3 },
    ],
  },
  {
    label: 'Learn',
    items: [
      { id: 'assistant', label: 'AI Workspace', icon: Sparkles },
      { id: 'dsa', label: 'DSA Learning', icon: BookOpen },
      { id: 'roadmap', label: 'Roadmap', icon: Map },
    ],
  },
  {
    label: 'Practice',
    items: [
      { id: 'playground', label: 'Playground', icon: TerminalSquare },
      { id: 'quiz', label: 'AI Quiz', icon: HelpCircle },
      { id: 'interview', label: 'Interview Prep', icon: Briefcase },
    ],
  },
  {
    label: 'My Resources',
    items: [
      { id: 'snippets', label: 'Saved Snippets', icon: Bookmark },
    ],
  },
]

const NAV_ITEMS = NAV_GROUPS.flatMap((g) => g.items)

function AppShell() {
  const toast = useToast()
  const [tab, setTab] = useState(() => {
    if (typeof window === 'undefined') return 'dashboard'
    return parseModuleFromLocation(window.location)
  })
  const [health, setHealth] = useState(null)
  const [healthStatus, setHealthStatus] = useState('loading') // 'loading' | 'ok' | 'degraded' | 'offline'
  const [dashboard, setDashboard] = useState(null)
  const [dashboardLoading, setDashboardLoading] = useState(true)
  const [dashboardError, setDashboardError] = useState('')
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [quickJumpOpen, setQuickJumpOpen] = useState(false)
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  const [legalOpen, setLegalOpen] = useState(false)
  const [onboardingOpen, setOnboardingOpen] = useState(false)
  const [adminDiagOpen, setAdminDiagOpen] = useState(false)
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem('cm_theme') === 'light' ? 'light' : 'dark'
    } catch {
      return 'dark'
    }
  })

  // Auth & Profile state
  const [authUser, setAuthUser] = useState(null)
  const [authModalOpen, setAuthModalOpen] = useState(false)
  const [authModalMode, setAuthModalMode] = useState('signin')
  const [profileModalOpen, setProfileModalOpen] = useState(false)

  // Shared handoff states between tabs
  const [assistantCode, setAssistantCode] = useState('')
  const [assistantMode, setAssistantMode] = useState('debug')
  const [assistantError, setAssistantError] = useState('')
  const [playgroundCode, setPlaygroundCode] = useState('')
  const [playgroundProblemId, setPlaygroundProblemId] = useState(() => {
    if (typeof window === 'undefined') return ''
    return parseModuleFromLocation(window.location) === 'playground'
      ? parseProblemFromLocation(window.location)
      : ''
  })
  const [dsaProblemId, setDsaProblemId] = useState(() => {
    if (typeof window === 'undefined') return ''
    return parseModuleFromLocation(window.location) === 'dsa'
      ? parseProblemFromLocation(window.location)
      : ''
  })
  const [dsaTopic, setDsaTopic] = useState('All')
  const [quizTopic, setQuizTopic] = useState('Mixed')

  const dashboardReqRef = useRef(0)
  const healthReqRef = useRef(0)
  const dashboardRef = useRef(null)
  const menuBtnRef = useRef(null)
  const sidebarCloseBtnRef = useRef(null)

  useEffect(() => {
    dashboardRef.current = dashboard
  }, [dashboard])

  const navigate = useCallback((nextTab, { replace = false, problem = '' } = {}) => {
    const valid = NAV_ITEMS.some((n) => n.id === nextTab) ? nextTab : 'dashboard'
    setTab(valid)
    setSidebarOpen(false)
    if (typeof window !== 'undefined' && window.history) {
      const targetUrl = moduleToPath(valid, problem ? { problem } : {})
      const currentUrl = `${window.location.pathname}${window.location.search}`
      if (currentUrl !== targetUrl || window.location.hash) {
        const fn = replace ? 'replaceState' : 'pushState'
        window.history[fn]({ tab: valid, problem: problem || '' }, '', targetUrl)
      }
    }
  }, [])

  // Sync invalid initial routes cleanly & listen for browser Back/Forward
  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    const initial = parseModuleFromLocation(window.location)
    const initialProblem =
      initial === 'dsa' || initial === 'playground' ? parseProblemFromLocation(window.location) : ''
    const canonicalUrl = moduleToPath(initial, initialProblem ? { problem: initialProblem } : {})
    const currentUrl = `${window.location.pathname}${window.location.search}`
    if (currentUrl !== canonicalUrl || window.location.hash) {
      window.history.replaceState({ tab: initial, problem: initialProblem }, '', canonicalUrl)
    }
    const onPopState = () => {
      const nextTab = parseModuleFromLocation(window.location)
      const nextProblem =
        nextTab === 'dsa' || nextTab === 'playground' ? parseProblemFromLocation(window.location) : ''
      setTab(nextTab)
      if (nextTab === 'dsa') setDsaProblemId(nextProblem)
      if (nextTab === 'playground') setPlaygroundProblemId(nextProblem)
      setSidebarOpen(false)
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  useEffect(() => {
    const html = document.documentElement
    html.classList.remove('dark', 'light')
    html.classList.add(theme)
    try {
      localStorage.setItem('cm_theme', theme)
    } catch {
      // ignore storage errors
    }
  }, [theme])

  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setQuickJumpOpen((v) => !v)
      }
      if (e.key === 'Escape' && sidebarOpen) {
        setSidebarOpen(false)
        menuBtnRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [sidebarOpen])

  useEffect(() => {
    if (sidebarOpen) {
      requestAnimationFrame(() => sidebarCloseBtnRef.current?.focus())
    }
  }, [sidebarOpen])

  const refreshHealth = useCallback(async () => {
    const reqId = ++healthReqRef.current
    try {
      const h = await api.health()
      if (reqId !== healthReqRef.current) return
      setHealth(h)
      if (h?.status === 'ok') setHealthStatus('ok')
      else if (h?.status === 'degraded') setHealthStatus('degraded')
      else setHealthStatus('offline')
    } catch {
      if (reqId !== healthReqRef.current) return
      setHealth({ status: 'offline' })
      setHealthStatus('offline')
    }
  }, [])

  const refreshDashboard = useCallback(
    async ({ silent = false, checkHealth = false } = {}) => {
      const reqId = ++dashboardReqRef.current
      if (!silent || !dashboardRef.current) {
        setDashboardLoading(true)
      }

      // Fire health check independently so it never delays or blocks dashboard rendering
      if (checkHealth) {
        void refreshHealth()
      }

      try {
        const d = await api.dashboard()
        if (reqId !== dashboardReqRef.current) return

        if (isValidDashboardPayload(d)) {
          setDashboard(d)
          setDashboardError('')
          if (!authStorage.getToken()) {
            setAuthUser(null)
          } else if (d.user.id && d.user.id !== 'demo-student' && d.user.id !== 'guest') {
            setAuthUser((prev) => ({ ...(prev || {}), ...d.user }))
          } else if (d.user.id === 'demo-student') {
            setAuthUser((prev) => (prev ? { ...prev, ...d.user } : prev))
          }
        } else {
          const msg = 'Received an unexpected dashboard response from the server.'
          setDashboardError(msg)
          if (dashboardRef.current && silent) toast.warning(msg)
        }
      } catch (err) {
        if (reqId !== dashboardReqRef.current) return
        const msg = err?.message || 'Could not load dashboard data. Please retry.'
        setDashboardError(msg)
        if (dashboardRef.current) {
          toast.warning(`Could not refresh dashboard: ${msg}`)
        }
      } finally {
        if (reqId === dashboardReqRef.current) {
          setDashboardLoading(false)
        }
      }
    },
    [refreshHealth, toast]
  )

  useEffect(() => {
    let active = true
    // Load backend health independently on mount
    void refreshHealth()

    const token = authStorage.getToken()
    if (token) {
      api.auth
        .me()
        .then((res) => {
          if (active) setAuthUser(res.user)
        })
        .catch((err) => {
          if (!active) return
          // Only clear stored token when the server explicitly rejects auth (401/403)
          if (err?.status === 401 || err?.status === 403) {
            authStorage.setToken('')
            setAuthUser(null)
          }
        })
        .finally(() => {
          if (active) void refreshDashboard()
        })
    } else {
      void refreshDashboard()
    }
    return () => {
      active = false
    }
  }, [refreshDashboard, refreshHealth])

  const openAuth = useCallback((mode = 'signin') => {
    setAuthModalMode(mode)
    setAuthModalOpen(true)
  }, [])

  const handleAuthSuccess = useCallback(
    (user) => {
      setAuthUser(user)
      toast.success(`Welcome, ${user.full_name}!`)
      if (user && user.onboarding_completed === false && user.id !== 'demo-student') {
        try {
          const seenKey = `cm_onb_seen_${user.id}`
          if (!localStorage.getItem(seenKey)) {
            localStorage.setItem(seenKey, '1')
            setOnboardingOpen(true)
          }
        } catch {
          // ignore storage errors
        }
      }
      refreshDashboard({ silent: true })
    },
    [refreshDashboard, toast]
  )

  const handleSaveOnboardingPreferences = useCallback(
    async (prefs) => {
      if (!authUser) {
        try {
          localStorage.setItem('cm_guest_prefs', JSON.stringify(prefs))
        } catch {
          // ignore
        }
        return
      }
      if (authUser.id === 'demo-student') return
      try {
        const res = await api.auth.updateProfile(prefs)
        setAuthUser((prev) => ({ ...(prev || {}), ...res.user }))
        toast.success('Learning preferences saved.')
        refreshDashboard({ silent: true })
      } catch (err) {
        toast.error(err?.message || 'Could not save onboarding preferences.')
      }
    },
    [authUser, refreshDashboard, toast]
  )

  const handleProfileUpdated = useCallback(
    (user) => {
      // Preserve role flags (e.g., is_admin) returned by /api/auth/me
      setAuthUser((prev) => ({ ...(prev || {}), ...user }))
      toast.success('Profile updated.')
      refreshDashboard({ silent: true })
    },
    [refreshDashboard, toast]
  )

  const handleSignOut = useCallback(async () => {
    try {
      await api.auth.signout()
    } catch {
      // still clear local session on signout
    }
    authStorage.setToken('')
    setAuthUser(null)
    toast.info('Signed out successfully.')
    refreshDashboard({ silent: true })
  }, [refreshDashboard, toast])

  const handleAccountDeleted = useCallback(() => {
    const deletedId = authUser?.id
    if (deletedId) {
      clearUserDrafts(deletedId)
    }
    authStorage.setToken('')
    setAuthUser(null)
    toast.info('Account and local drafts deleted.')
    refreshDashboard({ silent: true })
  }, [authUser?.id, refreshDashboard, toast])

  const openProblemInDsa = useCallback(
    (problemId) => {
      setDsaProblemId(problemId)
      navigate('dsa', { problem: problemId })
    },
    [navigate]
  )

  const solveInPlayground = useCallback(
    (problemId) => {
      setPlaygroundProblemId(problemId)
      setPlaygroundCode('')
      navigate('playground', { problem: problemId })
    },
    [navigate]
  )

  const openCodeInPlayground = useCallback(
    (code) => {
      setPlaygroundProblemId('')
      setPlaygroundCode(code)
      navigate('playground')
    },
    [navigate]
  )

  const askAI = useCallback(
    (code, mode = 'debug', errorOutput = '') => {
      setAssistantCode(code)
      setAssistantMode(mode)
      setAssistantError(errorOutput)
      navigate('assistant')
    },
    [navigate]
  )

  const toggleTheme = useCallback(() => {
    setTheme((t) => (t === 'dark' ? 'light' : 'dark'))
  }, [])

  const handleOnboardingAction = useCallback(
    (actionKey) => {
      if (actionKey === 'sample-ai') {
        setAssistantCode(
          `def binary_search(nums, target):\n    left, right = 0, len(nums) - 1\n    while left <= right:\n        mid = (left + right) // 2\n        if nums[mid] == target:\n            return mid\n        elif nums[mid] < target:\n            left = mid\n        else:\n            right = mid\n    return -1\n`
        )
        setAssistantMode('debug')
        setAssistantError('')
        navigate('assistant')
      } else if (actionKey === 'playground') {
        navigate('playground')
      } else if (actionKey === 'sample-dsa') {
        openProblemInDsa('two-sum')
      } else {
        navigate('dashboard')
      }
    },
    [navigate, openProblemInDsa]
  )

  const aiProviderLabel =
    healthStatus === 'offline'
      ? 'AI Unavailable'
      : health?.ai_status === 'gemini' || health?.ai_provider === 'gemini'
      ? 'Gemini AI'
      : 'Demo Mode'

  const quickJumpItems = useMemo(
    () => [
      ...NAV_ITEMS.map((n) => ({
        id: n.id,
        label: n.label,
        icon: n.icon,
        hint: 'View',
        action: () => navigate(n.id),
      })),
      {
        id: 'quick-tour',
        label: 'Quick Onboarding Tour',
        icon: Compass,
        hint: 'Guide',
        action: () => setOnboardingOpen(true),
      },
      ...(authUser?.is_admin
        ? [
            {
              id: 'admin-diagnostics',
              label: 'System Diagnostics (Admin)',
              icon: Activity,
              hint: 'Admin',
              action: () => setAdminDiagOpen(true),
            },
          ]
        : []),
      {
        id: 'privacy-terms',
        label: 'Privacy & Terms',
        icon: Shield,
        hint: 'Info',
        action: () => setLegalOpen(true),
      },
      {
        id: 'feedback',
        label: 'Send Feedback',
        icon: MessageSquarePlus,
        hint: 'Action',
        action: () => setFeedbackOpen(true),
      },
      {
        id: 'toggle-theme',
        label: theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode',
        icon: theme === 'dark' ? Sun : Moon,
        hint: 'Theme',
        action: toggleTheme,
      },
    ],
    [authUser?.is_admin, navigate, theme, toggleTheme]
  )

  const currentNav = NAV_ITEMS.find((n) => n.id === tab) || NAV_ITEMS[0]
  const currentGroupLabel = NAV_GROUPS.find((g) => g.items.some((i) => i.id === tab))?.label || 'Overview'

  const statusMeta =
    healthStatus === 'ok'
      ? {
          label: 'API Online',
          badge: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30',
          dot: 'bg-emerald-400',
        }
      : healthStatus === 'degraded'
      ? {
          label: 'API Degraded',
          badge: 'bg-amber-500/10 text-amber-300 border-amber-500/30',
          dot: 'bg-amber-400',
        }
      : healthStatus === 'loading'
      ? {
          label: 'Checking API',
          badge: 'bg-slate-800/70 text-slate-300 border-slate-700',
          dot: 'bg-slate-400 animate-pulse',
        }
      : {
          label: 'API Offline',
          badge: 'bg-rose-500/10 text-rose-300 border-rose-500/30',
          dot: 'bg-rose-400',
        }

  return (
    <div className="min-h-screen flex cm-shell overflow-x-hidden">
      <a href="#main-content" className="cm-skip-link">
        Skip to main content
      </a>

      {sidebarOpen && (
        <div
          aria-hidden="true"
          className="fixed inset-0 bg-black/60 z-30 lg:hidden"
          onClick={() => {
            setSidebarOpen(false)
            menuBtnRef.current?.focus()
          }}
        />
      )}

      {/* Left Sidebar (Desktop collapsible + Mobile drawer) */}
      <aside
        id="app-sidebar"
        aria-label="Sidebar navigation"
        className={`fixed lg:sticky top-0 left-0 z-40 h-screen shrink-0 cm-sidebar border-r flex flex-col transition-all duration-200 ${
          sidebarCollapsed ? 'lg:w-[74px]' : 'lg:w-60'
        } w-64 max-w-[82vw] ${sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}
      >
        <div className="p-4 border-b border-slate-800/80 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 to-cyan-400 flex items-center justify-center shrink-0">
              <Sparkles className="w-4.5 h-4.5 text-white" aria-hidden="true" />
            </div>
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <h1 className="text-sm font-bold text-white leading-tight truncate">CodeMentor AI</h1>
                <p className="text-[10px] text-slate-400 truncate">Python Coding Tutor</p>
              </div>
            )}
          </div>
          <button
            ref={sidebarCloseBtnRef}
            type="button"
            aria-label="Close navigation menu"
            className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
            onClick={() => {
              setSidebarOpen(false)
              menuBtnRef.current?.focus()
            }}
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <nav aria-label="Main modules" className="flex-1 p-2.5 space-y-3 overflow-y-auto">
          {NAV_GROUPS.map((group) => (
            <div key={group.label} className="space-y-1">
              {!sidebarCollapsed && (
                <p className="px-3 pt-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  {group.label}
                </p>
              )}
              {group.items.map((item) => {
                const Icon = item.icon
                const active = tab === item.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    aria-label={sidebarCollapsed ? item.label : undefined}
                    onClick={() => navigate(item.id)}
                    title={sidebarCollapsed ? item.label : undefined}
                    className={`w-full flex items-center ${sidebarCollapsed ? 'lg:justify-center' : ''} gap-3 px-3 py-2 rounded-xl text-sm font-medium transition cursor-pointer ${
                      active
                        ? 'bg-indigo-500/15 text-indigo-200 border border-indigo-400/30'
                        : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900 border border-transparent'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                  </button>
                )
              })}
              {group.label === 'My Resources' && authUser && (
                <button
                  type="button"
                  aria-label={sidebarCollapsed ? 'Profile & Settings' : undefined}
                  onClick={() => setProfileModalOpen(true)}
                  title={sidebarCollapsed ? 'Profile & Settings' : undefined}
                  className={`w-full flex items-center ${sidebarCollapsed ? 'lg:justify-center' : ''} gap-3 px-3 py-2 rounded-xl text-sm font-medium text-slate-400 hover:text-slate-100 hover:bg-slate-900 border border-transparent transition cursor-pointer`}
                >
                  <Settings className="w-4 h-4 shrink-0" aria-hidden="true" />
                  {!sidebarCollapsed && <span className="truncate">Profile &amp; Settings</span>}
                </button>
              )}
            </div>
          ))}
        </nav>

        <div className="p-3 border-t border-slate-800/80 space-y-2 text-[11px] shrink-0">
          <div className="flex lg:hidden flex-col gap-1 pb-2 border-b border-slate-800/80">
            <button
              type="button"
              onClick={() => {
                setSidebarOpen(false)
                setQuickJumpOpen(true)
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs text-slate-300 hover:bg-slate-900 cursor-pointer"
            >
              <Search className="w-3.5 h-3.5" aria-hidden="true" /> Quick Jump
            </button>
            <button
              type="button"
              onClick={() => {
                setSidebarOpen(false)
                setFeedbackOpen(true)
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs text-slate-300 hover:bg-slate-900 cursor-pointer"
            >
              <MessageSquarePlus className="w-3.5 h-3.5" aria-hidden="true" /> Send Feedback
            </button>
          </div>
          <button
            type="button"
            onClick={() => setSidebarCollapsed((v) => !v)}
            className="hidden lg:flex w-full items-center justify-center gap-2 py-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-900 transition cursor-pointer"
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="w-4 h-4" aria-hidden="true" />
            ) : (
              <PanelLeftClose className="w-4 h-4" aria-hidden="true" />
            )}
            {!sidebarCollapsed && <span>Collapse</span>}
          </button>
          {!sidebarCollapsed && (health?.status === 'ok' || health?.status === 'degraded' || healthStatus === 'offline') && (
            <div className="space-y-1 pt-1 px-1 text-slate-400">
              <div className="flex items-center gap-1.5" title="AI provider status">
                <Cpu className="w-3.5 h-3.5 text-indigo-400 shrink-0" aria-hidden="true" />
                <span className="truncate">{aiProviderLabel}</span>
              </div>
              {healthStatus !== 'offline' && (
                <>
                  <div className="flex items-center gap-1.5">
                    <Database className="w-3.5 h-3.5 text-cyan-400 shrink-0" aria-hidden="true" />
                    <span className="uppercase truncate">{health?.db_provider || 'db'}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                    <span className="truncate">
                      {health?.rag_documents ?? 0} docs / {health?.rag_chunks ?? 0}c
                    </span>
                  </div>
                </>
              )}
              <div className="flex items-center gap-3 pt-1.5 text-[10px]">
                <button
                  type="button"
                  onClick={() => setOnboardingOpen(true)}
                  className="text-slate-400 hover:text-white cursor-pointer"
                >
                  Tour
                </button>
                <button
                  type="button"
                  onClick={() => setLegalOpen(true)}
                  className="text-slate-400 hover:text-white cursor-pointer"
                >
                  Privacy &amp; Terms
                </button>
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 h-14 px-3 sm:px-4 lg:px-6 border-b cm-header backdrop-blur-md flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              ref={menuBtnRef}
              type="button"
              aria-label="Open navigation menu"
              aria-expanded={sidebarOpen}
              aria-controls="app-sidebar"
              className="lg:hidden p-2 rounded-lg bg-slate-900 border border-slate-800 text-slate-300 shrink-0 cursor-pointer"
              onClick={() => setSidebarOpen(true)}
            >
              <Menu className="w-5 h-5" aria-hidden="true" />
            </button>
            <nav aria-label="Breadcrumb" className="min-w-0 flex items-center gap-1.5">
              <span className="hidden sm:inline text-xs text-slate-400">{currentGroupLabel}</span>
              <span className="hidden sm:inline text-xs text-slate-600" aria-hidden="true">/</span>
              <h2 className="text-sm sm:text-base font-bold text-white leading-none truncate">{currentNav.label}</h2>
            </nav>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setQuickJumpOpen(true)}
              className="hidden sm:inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-[11px] text-slate-400 hover:text-slate-100 cursor-pointer"
              aria-label="Open quick jump command palette"
              title="Quick jump (Ctrl+K)"
            >
              <Search className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Jump</span>
              <kbd className="text-[10px] px-1 rounded bg-slate-800 border border-slate-700">Ctrl+K</kbd>
            </button>

            <button
              type="button"
              onClick={() => setFeedbackOpen(true)}
              className="hidden sm:inline-flex p-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700/80 text-slate-300 cursor-pointer"
              title="Send feedback"
              aria-label="Send feedback"
            >
              <MessageSquarePlus className="w-4 h-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              className="p-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700/80 text-slate-300 cursor-pointer"
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Moon className="w-4 h-4" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={refreshHealth}
              title="Click to re-check backend status"
              aria-label={`Backend status: ${statusMeta.label}. Click to re-check.`}
              className={`hidden md:inline-flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-full border cursor-pointer ${statusMeta.badge}`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dot}`} aria-hidden="true" />
              {statusMeta.label}
            </button>

            <ProfileMenu
              user={authUser || dashboard?.user}
              isAuthenticated={!!authUser}
              onNavigate={navigate}
              onOpenAuth={openAuth}
              onOpenProfile={() => setProfileModalOpen(true)}
              onOpenAdminDiagnostics={() => setAdminDiagOpen(true)}
              onSignOut={handleSignOut}
            />
          </div>
        </header>

        <main id="main-content" className="flex-1 p-3 sm:p-4 lg:p-6 max-w-[1440px] w-full mx-auto min-w-0">
          {healthStatus === 'offline' && (tab !== 'dashboard' || !!dashboard) && (
            <div
              role="alert"
              className="mb-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-200"
            >
              <span className="inline-flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-rose-300" aria-hidden="true" />
                <span>Backend API is currently unreachable or failed to start. Check connection or retry.</span>
              </span>
              <button
                type="button"
                onClick={() => refreshDashboard({ checkHealth: true })}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-100 font-medium cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                Retry
              </button>
            </div>
          )}
          <ErrorBoundary key={tab}>
            <Suspense fallback={<DashboardSkeleton />}>
            {tab === 'dashboard' && (
              <DashboardView
                data={dashboard}
                loading={dashboardLoading}
                error={dashboardError}
                theme={theme}
                onRetry={() => refreshDashboard({ checkHealth: true })}
                onRefreshSilent={() => refreshDashboard({ silent: true })}
                onNavigate={navigate}
                onOpenProblem={openProblemInDsa}
                onOpenAuth={openAuth}
              />
            )}
            {tab === 'assistant' && (
              <AssistantView
                userId={authUser?.id || null}
                initialCode={assistantCode}
                initialMode={assistantMode}
                initialError={assistantError}
                theme={theme}
                health={health}
                isAdmin={!!authUser?.is_admin}
                onOpenInPlayground={openCodeInPlayground}
                onRefreshDashboard={() => refreshDashboard({ silent: true })}
              />
            )}
            {tab === 'dsa' && (
              <DsaLearningView
                initialProblemId={dsaProblemId}
                initialTopic={dsaTopic}
                onSolveInPlayground={solveInPlayground}
                onAskAI={askAI}
              />
            )}
            {tab === 'playground' && (
              <PlaygroundView
                userId={authUser?.id || null}
                initialCode={playgroundCode}
                initialProblemId={playgroundProblemId}
                theme={theme}
                health={health}
                onAskAI={askAI}
                onRefreshDashboard={() => refreshDashboard({ silent: true })}
                onProblemChange={(pid) => {
                  setPlaygroundProblemId(pid)
                  navigate('playground', { replace: true, problem: pid })
                }}
              />
            )}
            {tab === 'quiz' && (
              <QuizView
                recommendedDifficulty={dashboard?.recommendation?.adaptive_quiz_difficulty}
                initialTopic={quizTopic}
                quizHistory={dashboard?.quiz_results}
                onRefreshDashboard={() => refreshDashboard({ silent: true })}
              />
            )}
            {tab === 'interview' && (
              <InterviewView onRefreshDashboard={() => refreshDashboard({ silent: true })} />
            )}
            {tab === 'roadmap' && (
              <RoadmapView
                userSkillLevel={authUser?.skill_level || dashboard?.user?.skill_level}
                onPracticeTopic={(t) => {
                  setDsaTopic(t || 'All')
                  setDsaProblemId('')
                  navigate('dsa')
                }}
                onQuizTopic={(t) => {
                  setQuizTopic(t)
                  navigate('quiz')
                }}
              />
            )}
            {tab === 'snippets' && (
              <SnippetsView
                onOpenInPlayground={openCodeInPlayground}
                onAskAI={askAI}
                onRefreshDashboard={() => refreshDashboard({ silent: true })}
              />
            )}
            {tab === 'analytics' && (
              <AnalyticsView
                data={dashboard}
                loading={dashboardLoading}
                error={dashboardError}
                theme={theme}
                onRetry={() => refreshDashboard({ checkHealth: true })}
                onOpenProblem={openProblemInDsa}
              />
            )}
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>

      <AuthModal
        open={authModalOpen}
        initialMode={authModalMode}
        demoLoginEnabled={health?.demo_login_enabled === true}
        onOpenLegal={() => setLegalOpen(true)}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={handleAuthSuccess}
      />
      <ProfileModal
        open={profileModalOpen}
        user={authUser}
        onClose={() => setProfileModalOpen(false)}
        onUpdated={handleProfileUpdated}
        onSignOut={handleSignOut}
        onAccountDeleted={handleAccountDeleted}
      />
      <FeedbackModal open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
      <OnboardingModal
        open={onboardingOpen}
        user={authUser}
        onClose={() => setOnboardingOpen(false)}
        onSavePreferences={handleSaveOnboardingPreferences}
        onQuickAction={handleOnboardingAction}
      />
      <LegalModal open={legalOpen} onClose={() => setLegalOpen(false)} />
      {authUser?.is_admin && (
        <AdminDiagnosticsModal open={adminDiagOpen} onClose={() => setAdminDiagOpen(false)} />
      )}
      <QuickJumpModal
        open={quickJumpOpen}
        items={quickJumpItems}
        onClose={() => setQuickJumpOpen(false)}
        onSelect={(item) => item.action()}
      />
    </div>
  )
}

export default function App() {
  return (
    <ToastProvider>
      <AppShell />
    </ToastProvider>
  )
}
