import React, { useCallback, useEffect, useState } from 'react'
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
} from 'lucide-react'
import { api, authStorage } from './api.js'
import DashboardView from './components/DashboardView.jsx'
import AssistantView from './components/AssistantView.jsx'
import DsaLearningView from './components/DsaLearningView.jsx'
import PlaygroundView from './components/PlaygroundView.jsx'
import QuizView from './components/QuizView.jsx'
import AnalyticsView from './components/AnalyticsView.jsx'
import InterviewView from './components/InterviewView.jsx'
import RoadmapView from './components/RoadmapView.jsx'
import SnippetsView from './components/SnippetsView.jsx'
import FeedbackModal from './components/FeedbackModal.jsx'
import ProfileMenu from './components/ProfileMenu.jsx'
import AuthModal from './components/AuthModal.jsx'
import ProfileModal from './components/ProfileModal.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import QuickJumpModal from './components/QuickJumpModal.jsx'

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'assistant', label: 'AI Workspace', icon: Sparkles },
  { id: 'dsa', label: 'DSA Learning', icon: BookOpen },
  { id: 'playground', label: 'Playground', icon: TerminalSquare },
  { id: 'quiz', label: 'AI Quiz', icon: HelpCircle },
  { id: 'interview', label: 'Interview Prep', icon: Briefcase },
  { id: 'roadmap', label: 'Roadmap', icon: Map },
  { id: 'snippets', label: 'Saved Snippets', icon: Bookmark },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
]

export default function App() {
  const [tab, setTab] = useState('dashboard')
  const [health, setHealth] = useState(null)
  const [dashboard, setDashboard] = useState(null)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [quickJumpOpen, setQuickJumpOpen] = useState(false)
  const [feedbackOpen, setFeedbackOpen] = useState(false)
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
  const [toast, setToast] = useState('')

  // Shared handoff states between tabs
  const [assistantCode, setAssistantCode] = useState('')
  const [assistantMode, setAssistantMode] = useState('debug')
  const [assistantError, setAssistantError] = useState('')
  const [playgroundCode, setPlaygroundCode] = useState('')
  const [playgroundProblemId, setPlaygroundProblemId] = useState('')
  const [dsaProblemId, setDsaProblemId] = useState('')
  const [dsaTopic, setDsaTopic] = useState('All')
  const [quizTopic, setQuizTopic] = useState('Mixed')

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
      if (e.key === 'Escape') {
        setQuickJumpOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const showToast = (msg) => {
    setToast(msg)
    setTimeout(() => setToast(''), 3000)
  }

  const refreshDashboard = useCallback(async () => {
    try {
      const [h, d] = await Promise.all([api.health(), api.dashboard()])
      setHealth(h)
      setDashboard(d)
      if (authStorage.getToken() && d?.user?.id && d.user.id !== 'demo-student') {
        setAuthUser(d.user)
      } else if (authStorage.getToken() && d?.user?.id === 'demo-student') {
        setAuthUser((prev) => (prev ? d.user : prev))
      }
    } catch {
      setHealth({ status: 'error' })
    }
  }, [])

  useEffect(() => {
    const token = authStorage.getToken()
    if (token) {
      api.auth
        .me()
        .then((res) => setAuthUser(res.user))
        .catch(() => {
          authStorage.setToken('')
          setAuthUser(null)
        })
        .finally(() => refreshDashboard())
    } else {
      refreshDashboard()
    }
  }, [refreshDashboard])

  const openAuth = (mode = 'signin') => {
    setAuthModalMode(mode)
    setAuthModalOpen(true)
  }

  const handleAuthSuccess = (user) => {
    setAuthUser(user)
    showToast(`Welcome, ${user.full_name}!`)
    refreshDashboard()
  }

  const handleProfileUpdated = (user) => {
    setAuthUser(user)
    refreshDashboard()
  }

  const handleSignOut = async () => {
    try {
      await api.auth.signout()
    } catch {
      // ignore
    }
    authStorage.setToken('')
    setAuthUser(null)
    showToast('Signed out successfully.')
    refreshDashboard()
  }

  const handleAccountDeleted = () => {
    authStorage.setToken('')
    setAuthUser(null)
    showToast('Account deleted.')
    refreshDashboard()
  }

  const openProblemInDsa = (problemId) => {
    setDsaProblemId(problemId)
    setTab('dsa')
  }

  const solveInPlayground = (problemId) => {
    setPlaygroundProblemId(problemId)
    setPlaygroundCode('')
    setTab('playground')
  }

  const openCodeInPlayground = (code) => {
    setPlaygroundProblemId('')
    setPlaygroundCode(code)
    setTab('playground')
  }

  const askAI = (code, mode = 'debug', errorOutput = '') => {
    setAssistantCode(code)
    setAssistantMode(mode)
    setAssistantError(errorOutput)
    setTab('assistant')
  }

  const quickJumpItems = [
    ...NAV_ITEMS.map((n) => ({ id: n.id, label: n.label, icon: n.icon, hint: 'View', action: () => setTab(n.id) })),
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
      action: () => setTheme((t) => (t === 'dark' ? 'light' : 'dark')),
    },
  ]

  const currentNav = NAV_ITEMS.find((n) => n.id === tab)

  return (
    <div className="min-h-screen flex bg-slate-950 text-slate-100">
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl bg-indigo-500 text-white text-xs font-semibold shadow-xl border border-indigo-400/50">
          {toast}
        </div>
      )}

      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/60 z-30 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Left Sidebar (Desktop collapsible + Mobile drawer) */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-40 h-screen shrink-0 bg-slate-950/95 border-r border-slate-800/80 flex flex-col transition-all duration-200 ${
          sidebarCollapsed ? 'lg:w-[74px]' : 'lg:w-60'
        } w-60 ${sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}
      >
        <div className="p-4 border-b border-slate-800/80 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 to-cyan-400 flex items-center justify-center shrink-0">
              <Sparkles className="w-4.5 h-4.5 text-white" />
            </div>
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <h1 className="text-sm font-bold text-white leading-tight truncate">CodeMentor AI</h1>
                <p className="text-[10px] text-slate-400 truncate">Python Coding Tutor</p>
              </div>
            )}
          </div>
          <button
            className="lg:hidden text-slate-400 hover:text-white"
            onClick={() => setSidebarOpen(false)}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 p-2.5 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon
            const active = tab === item.id
            return (
              <button
                key={item.id}
                onClick={() => {
                  setTab(item.id)
                  setSidebarOpen(false)
                }}
                title={sidebarCollapsed ? item.label : undefined}
                className={`w-full flex items-center ${sidebarCollapsed ? 'lg:justify-center' : ''} gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition cursor-pointer ${
                  active
                    ? 'bg-indigo-500/15 text-indigo-200 border border-indigo-400/30'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900 border border-transparent'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
              </button>
            )
          })}
        </nav>

        <div className="p-3 border-t border-slate-800/80 space-y-2 text-[11px]">
          <button
            onClick={() => setSidebarCollapsed((v) => !v)}
            className="hidden lg:flex w-full items-center justify-center gap-2 py-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-900 transition cursor-pointer"
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {sidebarCollapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
            {!sidebarCollapsed && <span>Collapse</span>}
          </button>
          {!sidebarCollapsed && health?.status === 'ok' && (
            <div className="space-y-1 pt-1 px-1 text-slate-400">
              <div className="flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5 text-indigo-400" />
                <span>{health.ai_provider === 'gemini' ? 'Gemini Live' : 'Smart AIML'}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <Database className="w-3.5 h-3.5 text-cyan-400" />
                <span className="uppercase">{health.db_provider}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                <span>{health.rag_documents} docs / {health.rag_chunks}c</span>
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 h-15 px-4 lg:px-6 border-b border-slate-800/80 bg-slate-950/80 backdrop-blur-md flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              className="lg:hidden p-2 rounded-lg bg-slate-900 border border-slate-800 text-slate-300"
              onClick={() => setSidebarOpen(true)}
            >
              <Menu className="w-5 h-5" />
            </button>
            <h2 className="text-base font-bold text-white leading-none truncate">{currentNav?.label}</h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setQuickJumpOpen(true)}
              className="hidden sm:inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-[11px] text-slate-400 hover:text-slate-100 cursor-pointer"
              title="Quick jump (Ctrl+K)"
            >
              <Search className="w-3.5 h-3.5" />
              <span>Jump</span>
              <kbd className="text-[10px] px-1 rounded bg-slate-800 border border-slate-700">Ctrl+K</kbd>
            </button>

            <button
              onClick={() => setFeedbackOpen(true)}
              className="hidden sm:inline-flex p-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700/80 text-slate-300 cursor-pointer"
              title="Send feedback"
              aria-label="Send feedback"
            >
              <MessageSquarePlus className="w-4 h-4" />
            </button>

            <button
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              className="p-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700/80 text-slate-300 cursor-pointer"
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-label="Toggle color theme"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <span
              className={`hidden md:inline-flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-full border ${
                health?.status === 'ok'
                  ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                  : 'bg-rose-500/10 text-rose-300 border-rose-500/30'
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${health?.status === 'ok' ? 'bg-emerald-400' : 'bg-rose-400'}`} />
              {health?.status === 'ok' ? 'API Online' : 'API Offline'}
            </span>

            <ProfileMenu
              user={authUser || dashboard?.user}
              isAuthenticated={!!authUser}
              onNavigate={setTab}
              onOpenAuth={openAuth}
              onOpenProfile={() => setProfileModalOpen(true)}
              onSignOut={handleSignOut}
            />
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 max-w-[1440px] w-full mx-auto">
          <ErrorBoundary key={tab}>
            {tab === 'dashboard' && (
              <DashboardView data={dashboard} onNavigate={setTab} onOpenProblem={openProblemInDsa} onOpenAuth={openAuth} />
            )}
            {tab === 'assistant' && (
              <AssistantView
                initialCode={assistantCode}
                initialMode={assistantMode}
                initialError={assistantError}
                theme={theme}
                isAdmin={!!authUser?.is_admin}
                onOpenInPlayground={openCodeInPlayground}
                onRefreshDashboard={refreshDashboard}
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
                initialCode={playgroundCode}
                initialProblemId={playgroundProblemId}
                theme={theme}
                health={health}
                onAskAI={askAI}
                onRefreshDashboard={refreshDashboard}
              />
            )}
            {tab === 'quiz' && (
              <QuizView
                recommendedDifficulty={dashboard?.recommendation?.adaptive_quiz_difficulty}
                initialTopic={quizTopic}
                quizHistory={dashboard?.quiz_results}
                onRefreshDashboard={refreshDashboard}
              />
            )}
            {tab === 'interview' && (
              <InterviewView onRefreshDashboard={refreshDashboard} />
            )}
            {tab === 'roadmap' && (
              <RoadmapView
                userSkillLevel={authUser?.skill_level || dashboard?.user?.skill_level}
                onPracticeTopic={(t) => {
                  setDsaTopic(t || 'All')
                  setDsaProblemId('')
                  setTab('dsa')
                }}
                onQuizTopic={(t) => {
                  setQuizTopic(t)
                  setTab('quiz')
                }}
              />
            )}
            {tab === 'snippets' && (
              <SnippetsView
                onOpenInPlayground={openCodeInPlayground}
                onAskAI={askAI}
                onRefreshDashboard={refreshDashboard}
              />
            )}
            {tab === 'analytics' && (
              <AnalyticsView data={dashboard} onOpenProblem={openProblemInDsa} />
            )}
          </ErrorBoundary>
        </main>
      </div>

      <AuthModal
        open={authModalOpen}
        initialMode={authModalMode}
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
      <QuickJumpModal
        open={quickJumpOpen}
        items={quickJumpItems}
        onClose={() => setQuickJumpOpen(false)}
        onSelect={(item) => item.action()}
      />
    </div>
  )
}
