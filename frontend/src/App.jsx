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
} from 'lucide-react'
import { api, authStorage } from './api.js'
import DashboardView from './components/DashboardView.jsx'
import AssistantView from './components/AssistantView.jsx'
import DsaLearningView from './components/DsaLearningView.jsx'
import PlaygroundView from './components/PlaygroundView.jsx'
import QuizView from './components/QuizView.jsx'
import AnalyticsView from './components/AnalyticsView.jsx'
import ProfileMenu from './components/ProfileMenu.jsx'
import AuthModal from './components/AuthModal.jsx'
import ProfileModal from './components/ProfileModal.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'assistant', label: 'AI Assistant', icon: Sparkles },
  { id: 'dsa', label: 'DSA Learning', icon: BookOpen },
  { id: 'playground', label: 'Code Playground', icon: TerminalSquare },
  { id: 'quiz', label: 'AI Quiz', icon: HelpCircle },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
]

export default function App() {
  const [tab, setTab] = useState('dashboard')
  const [health, setHealth] = useState(null)
  const [dashboard, setDashboard] = useState(null)
  const [sidebarOpen, setSidebarOpen] = useState(false)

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
      // ignore network error on signout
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

  const currentNav = NAV_ITEMS.find((n) => n.id === tab)

  return (
    <div className="min-h-screen flex bg-slate-950 text-slate-100">
      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl bg-indigo-500 text-white text-xs font-semibold shadow-xl shadow-indigo-500/30 border border-indigo-400/50">
          {toast}
        </div>
      )}

      {/* Mobile Sidebar Overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/60 z-30 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Left Sidebar */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-40 h-screen w-64 shrink-0 bg-slate-950/95 border-r border-slate-800/80 flex flex-col transition-transform ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="p-5 border-b border-slate-800/80 flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 to-cyan-400 flex items-center justify-center shadow-lg shadow-indigo-500/25">
                <Sparkles className="w-5 h-5 text-white" />
              </div>
              <div>
                <h1 className="text-base font-bold text-white leading-tight">CodeMentor AI</h1>
                <p className="text-[10px] text-slate-400">Personal AI Coding Tutor</p>
              </div>
            </div>
          </div>
          <button
            className="lg:hidden text-slate-400 hover:text-white"
            onClick={() => setSidebarOpen(false)}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1">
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
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition cursor-pointer ${
                  active
                    ? 'bg-indigo-500/15 text-indigo-200 border border-indigo-400/30 shadow-sm'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900 border border-transparent'
                }`}
              >
                <Icon className="w-4 h-4" />
                {item.label}
              </button>
            )
          })}
        </nav>

        <div className="p-4 border-t border-slate-800/80 space-y-2 text-[11px]">
          <p className="text-slate-500 italic">
            "Learn to Code. Understand Logic. Master Problem Solving."
          </p>
          {health && (
            <div className="space-y-1 pt-1 text-slate-400">
              <div className="flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5 text-indigo-400" />
                AI: <span className="text-slate-200 capitalize">{health.ai_provider === 'gemini' ? 'Gemini Live' : 'Smart Demo'}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <Database className="w-3.5 h-3.5 text-cyan-400" />
                DB: <span className="text-slate-200 uppercase">{health.db_provider}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                RAG: <span className="text-slate-200">{health.rag_documents} docs / {health.rag_chunks} chunks</span>
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 h-16 px-4 lg:px-7 border-b border-slate-800/80 bg-slate-950/80 backdrop-blur-md flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              className="lg:hidden p-2 rounded-lg bg-slate-900 border border-slate-800 text-slate-300"
              onClick={() => setSidebarOpen(true)}
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h2 className="text-lg font-bold text-white leading-none truncate">{currentNav?.label}</h2>
              <p className="text-[11px] text-slate-400 mt-0.5 hidden sm:block truncate">
                Learn to Code. Understand Logic. Master Problem Solving.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span
              className={`hidden md:inline-flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-full border ${
                health?.status === 'ok'
                  ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                  : 'bg-rose-500/10 text-rose-300 border-rose-500/30'
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${health?.status === 'ok' ? 'bg-emerald-400' : 'bg-rose-400'}`} />
              {health?.status === 'ok' ? 'API Connected' : 'API Offline'}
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

        <main className="flex-1 p-4 lg:p-7 max-w-[1440px] w-full mx-auto">
          <ErrorBoundary key={tab}>
            {tab === 'dashboard' && (
              <DashboardView
                data={dashboard}
                onNavigate={setTab}
                onOpenProblem={openProblemInDsa}
              />
            )}
            {tab === 'assistant' && (
              <AssistantView
                initialCode={assistantCode}
                initialMode={assistantMode}
                initialError={assistantError}
                onOpenInPlayground={openCodeInPlayground}
                onRefreshDashboard={refreshDashboard}
              />
            )}
            {tab === 'dsa' && (
              <DsaLearningView
                initialProblemId={dsaProblemId}
                onSolveInPlayground={solveInPlayground}
                onAskAI={askAI}
              />
            )}
            {tab === 'playground' && (
              <PlaygroundView
                initialCode={playgroundCode}
                initialProblemId={playgroundProblemId}
                onAskAI={askAI}
                onRefreshDashboard={refreshDashboard}
              />
            )}
            {tab === 'quiz' && (
              <QuizView
                recommendedDifficulty={dashboard?.recommendation?.adaptive_quiz_difficulty}
                quizHistory={dashboard?.quiz_results}
                onRefreshDashboard={refreshDashboard}
              />
            )}
            {tab === 'analytics' && (
              <AnalyticsView
                data={dashboard}
                onOpenProblem={openProblemInDsa}
              />
            )}
          </ErrorBoundary>
        </main>
      </div>

      {/* Modals */}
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
    </div>
  )
}
