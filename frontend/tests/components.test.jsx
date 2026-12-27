import React from 'react'
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@monaco-editor/react', () => ({
  default: ({ value, onChange, theme }) => (
    <textarea
      data-testid="monaco-editor"
      data-theme={theme || 'vs-dark'}
      value={value}
      onChange={(e) => onChange?.(e.target.value)}
    />
  ),
}))

import App from '../src/App.jsx'
import AuthModal from '../src/components/AuthModal.jsx'
import DashboardView from '../src/components/DashboardView.jsx'
import AssistantView from '../src/components/AssistantView.jsx'
import DsaLearningView from '../src/components/DsaLearningView.jsx'
import InterviewView from '../src/components/InterviewView.jsx'
import PlaygroundView from '../src/components/PlaygroundView.jsx'
import QuizView from '../src/components/QuizView.jsx'
import OnboardingModal from '../src/components/OnboardingModal.jsx'
import LegalModal from '../src/components/LegalModal.jsx'
import CodeTracerPanel from '../src/components/CodeTracerPanel.jsx'
import CodeDiffPanel from '../src/components/CodeDiffPanel.jsx'
import { ToastProvider, useToast } from '../src/components/ToastContext.jsx'
import { api, consumeSSEStream, extractSSEEvents, formatHttpErrorMessage } from '../src/api.js'
import {
  clearUserDrafts,
  loadDraft,
  resetDraftMigrationForTests,
  saveDraft,
} from '../src/draftStorage.js'
import {
  formatErrorDetail,
  formatTimer,
  getChartTheme,
  getInitials,
  isValidDashboardPayload,
  parseModuleFromLocation,
  parseProblemFromLocation,
  validatePasswordClient,
} from '../src/utils.js'

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
  resetDraftMigrationForTests()
  window.history.replaceState({}, '', '/')
})

describe('Frontend utilities', () => {
  it('formats API error details cleanly', () => {
    expect(formatErrorDetail({ detail: 'Rate limit exceeded' })).toBe('Rate limit exceeded')
    expect(formatErrorDetail(null, 'Fallback')).toBe('Fallback')
  })

  it('computes initials and formatted timers', () => {
    expect(getInitials('Newbie Coder:)')).toBe('NC')
    expect(getInitials('')).toBe('CM')
    expect(formatTimer(75)).toBe('01:15')
  })

  it('validates strong passwords matching backend policy', () => {
    expect(validatePasswordClient('short')).toBeTruthy()
    expect(validatePasswordClient('alllowercase1')).toBeTruthy()
    expect(validatePasswordClient('NoDigitsOrSymbols')).toBeTruthy()
    expect(validatePasswordClient('StrongPass123!')).toBe('')
  })

  it('parses module routes, problem params, and falls back to dashboard for invalid paths', () => {
    expect(parseModuleFromLocation({ pathname: '/playground', hash: '' })).toBe('playground')
    expect(parseModuleFromLocation({ pathname: '/', hash: '#/quiz' })).toBe('quiz')
    expect(parseModuleFromLocation({ pathname: '/nonexistent-route', hash: '' })).toBe('dashboard')
    expect(parseModuleFromLocation({ pathname: '/', hash: '' })).toBe('dashboard')
    expect(parseProblemFromLocation({ pathname: '/playground', search: '?problem=two-sum', hash: '' })).toBe('two-sum')
    expect(parseProblemFromLocation({ pathname: '/', search: '', hash: '#/dsa?problem=valid-parens' })).toBe('valid-parens')
    expect(isValidDashboardPayload({ user: {}, stats: {} })).toBe(true)
    expect(isValidDashboardPayload({ foo: 'bar' })).toBe(false)
    expect(isValidDashboardPayload([])).toBe(false)
    expect(isValidDashboardPayload(null)).toBe(false)
  })

  it('returns distinct theme-aware chart palettes for dark and light modes', () => {
    const dark = getChartTheme('dark')
    const light = getChartTheme('light')
    expect(dark.tooltipBg).not.toBe(light.tooltipBg)
    expect(dark.axis).not.toBe(light.axis)
  })
})

describe('Toast notifications', () => {
  function DemoTrigger() {
    const toast = useToast()
    return (
      <button type="button" onClick={() => toast.error('Something failed')}>
        Trigger Error Toast
      </button>
    )
  }

  it('displays alert toast and supports dismissal', () => {
    render(
      <ToastProvider>
        <DemoTrigger />
      </ToastProvider>
    )
    fireEvent.click(screen.getByRole('button', { name: /Trigger Error Toast/i }))
    expect(screen.getByRole('alert')).toHaveTextContent('Something failed')
    fireEvent.click(screen.getByRole('button', { name: /Dismiss notification/i }))
    expect(screen.queryByText('Something failed')).not.toBeInTheDocument()
  })
})

describe('DashboardView', () => {
  it('renders Guest Preview Mode banner and fires auth CTA', () => {
    const onOpenAuth = vi.fn()
    const guestData = {
      is_authenticated: false,
      user: { id: 'guest', full_name: 'Guest Learner', goal: 'Sign in to save progress' },
      stats: {
        total_problems_solved: 0,
        total_problems_attempted: 0,
        coding_accuracy: 0,
        quizzes_completed: 0,
        quiz_accuracy: 0,
        overall_progress: 0,
        current_streak: 0,
        best_streak: 0,
        ai_sessions: 0,
        snippets_count: 0,
      },
      progress: [],
      recently_studied_topics: [],
      activity_chart: [],
      recent_submissions: [],
      recommendation: { recommended_topic: 'Arrays', recommended_reason: 'Start here', adaptive_quiz_difficulty: 'Beginner' },
      ai_history: [],
    }
    render(
      <ToastProvider>
        <DashboardView data={guestData} onNavigate={vi.fn()} onOpenProblem={vi.fn()} onOpenAuth={onOpenAuth} />
      </ToastProvider>
    )
    expect(screen.getByText(/Guest Preview Mode/i)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Create Account/i }))
    expect(onOpenAuth).toHaveBeenCalledWith('signup')
  })

  it('shows error screen with Retry button when dashboard fails to load', () => {
    const onRetry = vi.fn()
    render(
      <ToastProvider>
        <DashboardView data={null} loading={false} error="Backend unreachable" onRetry={onRetry} onNavigate={vi.fn()} />
      </ToastProvider>
    )
    expect(screen.getByRole('alert')).toHaveTextContent('Backend unreachable')
    fireEvent.click(screen.getByRole('button', { name: /^Retry$/i }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })
})

describe('App routing, independent dashboard/health loading, and theme switching', () => {
  const sampleDashboard = {
    is_authenticated: false,
    user: { id: 'guest', full_name: 'Guest Learner', goal: 'Learn Python' },
    stats: {
      total_problems_solved: 0,
      total_problems_attempted: 0,
      coding_accuracy: 0,
      quizzes_completed: 0,
      quiz_accuracy: 0,
      overall_progress: 0,
      current_streak: 0,
      best_streak: 0,
      ai_sessions: 0,
      snippets_count: 0,
    },
    progress: [],
    recently_studied_topics: [],
    activity_chart: [],
    recent_submissions: [],
    recommendation: { recommended_topic: 'Arrays', recommended_reason: 'Start here', adaptive_quiz_difficulty: 'Beginner' },
    ai_history: [],
  }

  it('keeps dashboard data visible even when health endpoint fails', async () => {
    vi.spyOn(api, 'health').mockRejectedValue(new Error('Health down'))
    vi.spyOn(api, 'dashboard').mockResolvedValue(sampleDashboard)
    render(<App />)
    await waitFor(() => expect(screen.getByText(/Welcome back, Guest Learner/i)).toBeInTheDocument())
    expect(screen.getByText('API Offline')).toBeInTheDocument()
  })

  it('shows retry error screen on initial dashboard failure and recovers on retry', async () => {
    vi.spyOn(api, 'health').mockResolvedValue({ status: 'ok', ai_provider: 'demo', db_provider: 'sqlite', rag_documents: 1, rag_chunks: 1 })
    const dashSpy = vi
      .spyOn(api, 'dashboard')
      .mockRejectedValueOnce(new Error('Database timeout'))
      .mockResolvedValueOnce(sampleDashboard)
    render(<App />)
    await waitFor(() => expect(screen.getByText(/Unable to load dashboard/i)).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: /^Retry$/i }))
    await waitFor(() => expect(screen.getByText(/Welcome back, Guest Learner/i)).toBeInTheDocument())
    expect(dashSpy).toHaveBeenCalledTimes(2)
  })

  it('updates URL on navigation, handles invalid routes, browser history, Quick Jump, and theme toggle', async () => {
    window.history.replaceState({}, '', '/bad-unknown-route')
    vi.spyOn(api, 'health').mockResolvedValue({ status: 'ok', ai_provider: 'demo', db_provider: 'sqlite', rag_documents: 1, rag_chunks: 1 })
    vi.spyOn(api, 'dashboard').mockResolvedValue(sampleDashboard)
    vi.spyOn(api, 'presets').mockResolvedValue({ presets: [] })
    vi.spyOn(api, 'knowledge').mockResolvedValue({ documents: [] })
    vi.spyOn(api, 'problems').mockResolvedValue({ problems: [] })

    render(<App />)
    await waitFor(() => expect(window.location.pathname).toBe('/'))
    await waitFor(() => expect(screen.getByText(/Welcome back, Guest Learner/i)).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: 'AI Workspace' }))
    await waitFor(() => expect(window.location.pathname).toBe('/assistant'))
    await waitFor(() => expect(screen.getByTestId('monaco-editor')).toHaveAttribute('data-theme', 'vs-dark'))

    // Theme toggle switches html class and Monaco theme
    fireEvent.click(screen.getByRole('button', { name: /Switch to light mode/i }))
    expect(document.documentElement.classList.contains('light')).toBe(true)
    expect(screen.getByTestId('monaco-editor')).toHaveAttribute('data-theme', 'light')

    // Quick Jump updates URL
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    await waitFor(() => expect(screen.getByRole('dialog', { name: /Quick jump/i })).toBeInTheDocument())
    fireEvent.click(screen.getByRole('option', { name: /Playground/i }))
    await waitFor(() => expect(window.location.pathname).toBe('/playground'))

    // Browser Back returns to Dashboard
    await act(async () => {
      window.history.pushState({}, '', '/')
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    await waitFor(() => expect(screen.getByText(/Welcome back, Guest Learner/i)).toBeInTheDocument())
  })

  it('handles both endpoints failing and malformed dashboard payloads cleanly', async () => {
    vi.spyOn(api, 'health').mockRejectedValue(new Error('Health offline'))
    const dashSpy = vi
      .spyOn(api, 'dashboard')
      .mockResolvedValueOnce({ unexpected: true })
      .mockResolvedValueOnce(sampleDashboard)

    render(<App />)
    await waitFor(() => expect(screen.getByText(/Unable to load dashboard/i)).toBeInTheDocument())
    expect(screen.getByText('API Offline')).toBeInTheDocument()
    expect(screen.getByText(/unexpected dashboard response/i)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /^Retry$/i }))
    await waitFor(() => expect(screen.getByText(/Welcome back, Guest Learner/i)).toBeInTheDocument())
    expect(dashSpy).toHaveBeenCalledTimes(2)
  })

  it('keeps API Online status accurate when dashboard fails but health succeeds', async () => {
    vi.spyOn(api, 'health').mockResolvedValue({ status: 'ok', ai_provider: 'demo', db_provider: 'sqlite', rag_documents: 1, rag_chunks: 1 })
    vi.spyOn(api, 'dashboard').mockRejectedValue(new Error('Dashboard query error'))
    render(<App />)
    await waitFor(() => expect(screen.getByText(/Dashboard query error/i)).toBeInTheDocument())
    expect(screen.getByText('API Online')).toBeInTheDocument()
  })

  it('preserves existing dashboard data when a subsequent silent refresh fails', async () => {
    vi.spyOn(api, 'health').mockResolvedValue({ status: 'ok', ai_provider: 'demo', db_provider: 'sqlite', rag_documents: 1, rag_chunks: 1 })
    vi.spyOn(api, 'dashboard')
      .mockResolvedValueOnce(sampleDashboard)
      .mockRejectedValueOnce(new Error('Temporary refresh failure'))
    vi.spyOn(api, 'snippets', 'get').mockReturnValue({
      list: vi.fn().mockResolvedValue({ snippets: [] }),
      create: vi.fn().mockResolvedValue({ snippet: { id: 's1' } }),
      toggleFavorite: vi.fn(),
      remove: vi.fn(),
    })
    vi.spyOn(api, 'problems').mockResolvedValue({ problems: [] })

    render(<App />)
    await waitFor(() => expect(screen.getByText(/Welcome back, Guest Learner/i)).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: 'Playground' }))
    await waitFor(() => expect(screen.getByRole('button', { name: /Save code to snippets/i })).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: /Save code to snippets/i }))
    await waitFor(() => expect(screen.getByText(/Temporary refresh failure/i)).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: 'Dashboard' }))
    await waitFor(() => expect(screen.getByText(/Welcome back, Guest Learner/i)).toBeInTheDocument())
    expect(screen.getByText(/Showing last loaded dashboard data/i)).toBeInTheDocument()
  })
})

describe('AuthModal accessibility', () => {
  it('exposes dialog semantics, validates weak passwords, and closes on Escape', () => {
    const onClose = vi.fn()
    render(
      <ToastProvider>
        <AuthModal open={true} initialMode="signin" onClose={onClose} onSuccess={vi.fn()} />
      </ToastProvider>
    )
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(screen.getByText(/Sign in to CodeMentor AI/i)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: 'Create Account' }))
    expect(screen.getByText(/Create your account/i)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Full Name'), { target: { value: 'Ada Lovelace' } })
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'ada@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'weakpassword' } })
    fireEvent.submit(screen.getByLabelText('Email').closest('form'))
    expect(screen.getByRole('alert')).toHaveTextContent(/uppercase letter/i)

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('hides demo login when backend disables it and shows it only when backend enables it', () => {
    const { rerender } = render(
      <ToastProvider>
        <AuthModal open={true} initialMode="signin" demoLoginEnabled={false} onClose={vi.fn()} onSuccess={vi.fn()} />
      </ToastProvider>
    )
    expect(screen.queryByRole('button', { name: /Continue as Demo Student/i })).not.toBeInTheDocument()

    rerender(
      <ToastProvider>
        <AuthModal open={true} initialMode="signin" demoLoginEnabled={true} onClose={vi.fn()} onSuccess={vi.fn()} />
      </ToastProvider>
    )
    expect(screen.getByRole('button', { name: /Continue as Demo Student/i })).toBeInTheDocument()
  })
})

describe('Account-scoped draft storage', () => {
  it('isolates drafts across two accounts, migrates legacy keys to anon only, and deletes only target user', () => {
    localStorage.setItem('cm_assistant_draft', 'print("legacy anon")')
    resetDraftMigrationForTests()

    expect(loadDraft(null, 'assistant')).toBe('print("legacy anon")')
    expect(localStorage.getItem('cm_assistant_draft')).toBeNull()
    expect(loadDraft('user-a', 'assistant')).toBeNull()

    saveDraft('user-a', 'assistant', 'print("alice")')
    saveDraft('user-b', 'assistant', 'print("bob")')
    saveDraft('user-a', 'playground', 'def solve(): return 1', 'two-sum')
    saveDraft('user-b', 'playground', 'def solve(): return 2', 'two-sum')

    expect(loadDraft('user-a', 'assistant')).toBe('print("alice")')
    expect(loadDraft('user-b', 'assistant')).toBe('print("bob")')
    expect(loadDraft('user-a', 'playground', 'two-sum')).toBe('def solve(): return 1')
    expect(loadDraft('user-b', 'playground', 'two-sum')).toBe('def solve(): return 2')

    // Deleting user-a clears ONLY user-a drafts
    clearUserDrafts('user-a')
    expect(loadDraft('user-a', 'assistant')).toBeNull()
    expect(loadDraft('user-a', 'playground', 'two-sum')).toBeNull()
    expect(loadDraft('user-b', 'assistant')).toBe('print("bob")')
    expect(loadDraft(null, 'assistant')).toBe('print("legacy anon")')
  })
})

describe('SSE parser and HTTP error normalization', () => {
  it('parses partial chunks, CRLF, multiline data, comments, malformed JSON, and trailing buffer', async () => {
    const encoder = new TextEncoder()
    const chunks = [
      ': keep-alive\r\n\r\ndata: {"type":"status","step":"Init',
      'ial"}\r\n\r\ndata: not-json\r\n\r\ndata: {"type":"delta",\ndata: "text":"hi"}\n\n',
      'data: {"type":"done","result":{"ok":true}}',
    ]
    let idx = 0
    const fakeReader = {
      read: async () => {
        if (idx >= chunks.length) return { value: undefined, done: true }
        return { value: encoder.encode(chunks[idx++]), done: false }
      },
      releaseLock: vi.fn(),
    }
    const received = []
    const finalRes = await consumeSSEStream(fakeReader, (e) => received.push(e))
    expect(received.map((e) => e.type)).toEqual(['status', 'delta', 'done'])
    expect(received[0].step).toBe('Initial')
    expect(received[1].text).toBe('hi')
    expect(finalRes).toEqual({ ok: true })
    expect(fakeReader.releaseLock).toHaveBeenCalledTimes(1)
    expect(extractSSEEvents('\r\n\r\n', true).events).toEqual([])
  })

  it('formats standard HTTP status errors and Retry-After cleanly', () => {
    expect(formatHttpErrorMessage(401, '')).toMatch(/session expired/i)
    expect(formatHttpErrorMessage(403, '')).toMatch(/permission/i)
    expect(formatHttpErrorMessage(404, '')).toMatch(/not found/i)
    expect(formatHttpErrorMessage(429, 'Slow down', '15')).toBe('Slow down (retry in 15s)')
    expect(formatHttpErrorMessage(502, '')).toMatch(/Server error \(502\)/i)
  })
})

describe('OnboardingModal and LegalModal accessibility', () => {
  it('renders OnboardingModal steps and LegalModal tabs cleanly', () => {
    const onClose = vi.fn()
    const { rerender } = render(<OnboardingModal open={true} onClose={onClose} onQuickAction={vi.fn()} />)
    expect(screen.getByRole('dialog')).toHaveAttribute('aria-modal', 'true')
    fireEvent.click(screen.getByRole('button', { name: /^Next$/i }))
    expect(screen.getByText(/Step 2 of 5/i)).toBeInTheDocument()

    rerender(<LegalModal open={true} onClose={onClose} />)
    expect(screen.getByRole('dialog')).toHaveAttribute('aria-modal', 'true')
    expect(screen.getByText(/External AI provider transmission/i)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: /Terms of Use/i }))
    expect(screen.getByText(/Educational purpose/i)).toBeInTheDocument()
  })
})

describe('AssistantView (AI Workspace)', () => {
  it('does NOT trigger AI analysis when switching modes; only runs on Run Mentor click', async () => {
    vi.spyOn(api, 'presets').mockResolvedValue({ presets: [] })
    vi.spyOn(api, 'knowledge').mockResolvedValue({ documents: [] })
    const streamSpy = vi.spyOn(api, 'assistantStream').mockResolvedValue({
      mode: 'explain',
      level: 'intermediate',
      provider: 'demo',
      summary: 'Explicit run explanation.',
      hints: [],
      rag_sources: [],
      agent_trace: [],
      tutor_steps: [],
      usage: { total_tokens: 15 },
    })

    render(
      <ToastProvider>
        <AssistantView isAdmin={false} onOpenInPlayground={vi.fn()} onRefreshDashboard={vi.fn()} />
      </ToastProvider>
    )

    fireEvent.click(screen.getByRole('button', { name: /^Explain$/i }))
    fireEvent.click(screen.getByRole('button', { name: /^Optimize$/i }))
    fireEvent.click(screen.getByRole('button', { name: /^intermediate$/i }))
    fireEvent.click(screen.getByRole('button', { name: /^Explain$/i }))
    expect(streamSpy).not.toHaveBeenCalled()

    // Click Run Mentor explicitly
    fireEvent.click(screen.getByRole('button', { name: /Run Mentor \(Explain\)/i }))
    await waitFor(() => expect(screen.getByText('Explicit run explanation.')).toBeInTheDocument())
    expect(streamSpy).toHaveBeenCalledTimes(1)
    expect(streamSpy.mock.calls[0][0]).toMatchObject({ mode: 'explain', level: 'intermediate' })
  })

  it('validates empty code and preserves previous results on request error', async () => {
    vi.spyOn(api, 'presets').mockResolvedValue({ presets: [] })
    vi.spyOn(api, 'knowledge').mockResolvedValue({ documents: [] })
    const streamSpy = vi
      .spyOn(api, 'assistantStream')
      .mockResolvedValueOnce({
        mode: 'debug',
        level: 'beginner',
        provider: 'demo',
        summary: 'First successful analysis.',
        hints: ['Check mid update.'],
        rag_sources: [],
        agent_trace: [],
        tutor_steps: [],
      })
      .mockRejectedValueOnce(new Error('Temporary backend error'))

    render(
      <ToastProvider>
        <AssistantView isAdmin={false} onOpenInPlayground={vi.fn()} onRefreshDashboard={vi.fn()} />
      </ToastProvider>
    )

    // Run once successfully
    fireEvent.click(screen.getByRole('button', { name: /Run Mentor \(Debug\)/i }))
    await waitFor(() => expect(screen.getByText('First successful analysis.')).toBeInTheDocument())

    // Clear editor -> validation message shown, API not called, previous result preserved
    fireEvent.change(screen.getByTestId('monaco-editor'), { target: { value: '   ' } })
    fireEvent.click(screen.getByRole('button', { name: /Run Mentor \(Debug\)/i }))
    await waitFor(() => expect(screen.getByText(/Please enter Python code/i)).toBeInTheDocument())
    expect(streamSpy).toHaveBeenCalledTimes(1)
    expect(screen.getByText('First successful analysis.')).toBeInTheDocument()

    // Non-empty DIFFERENT code -> clears stale result from previous context before running
    fireEvent.change(screen.getByTestId('monaco-editor'), { target: { value: 'print(1)' } })
    fireEvent.click(screen.getByRole('button', { name: /Run Mentor \(Debug\)/i }))
    await waitFor(() => expect(screen.getAllByText(/Temporary backend error/i).length).toBeGreaterThanOrEqual(1))
    expect(screen.queryByText('First successful analysis.')).not.toBeInTheDocument()
  })

  it('supports cancelling an active request, New Session, diff accept/dismiss, and honest Demo Mode badge', async () => {
    vi.spyOn(api, 'presets').mockResolvedValue({ presets: [] })
    vi.spyOn(api, 'knowledge').mockResolvedValue({ documents: [] })
    let rejectCanceled
    vi.spyOn(api, 'assistantStream')
      .mockImplementationOnce(
        (_payload, _onEvent, opts) =>
          new Promise((_resolve, reject) => {
            rejectCanceled = reject
            opts?.signal?.addEventListener('abort', () => {
              const err = new Error('Aborted')
              err.name = 'AbortError'
              reject(err)
            })
          })
      )
      .mockResolvedValueOnce({
        mode: 'debug',
        level: 'beginner',
        provider: 'demo',
        fix_source: 'heuristic',
        is_verified: false,
        code_diff: '--- original.py\n+++ suggested.py\n-left = mid\n+left = mid + 1',
        improved_code: 'left = mid + 1',
        syntax_check: { checked: true, valid: true, error: null },
        verification_note: 'Not executed against tests.',
        summary: 'Heuristic debug result.',
        hints: [],
      })

    render(
      <ToastProvider>
        <AssistantView isAdmin={false} onOpenInPlayground={vi.fn()} onRefreshDashboard={vi.fn()} />
      </ToastProvider>
    )

    fireEvent.click(screen.getByRole('button', { name: /Run Mentor \(Debug\)/i }))
    await waitFor(() => expect(screen.getByRole('button', { name: /Cancel/i })).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: /Cancel/i }))
    await waitFor(() => expect(screen.getByText(/Analysis was cancelled/i)).toBeInTheDocument())
    expect(typeof rejectCanceled).toBe('function')

    fireEvent.click(screen.getByRole('button', { name: /Run Mentor \(Debug\)/i }))
    await waitFor(() => expect(screen.getByText('Heuristic debug result.')).toBeInTheDocument())
    expect(screen.getByText(/Demo Mode \(Rule-Based\)/i)).toBeInTheDocument()
    // Hint-first gate hides the suggested fix until the student explicitly reveals it
    fireEvent.click(screen.getByRole('button', { name: /Reveal Suggested Fix/i }))
    expect(screen.getByText(/Heuristic suggestion \(unverified\)/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/Unified diff/i)).toHaveTextContent('+left = mid + 1')

    // Editing code shows stale indicator
    fireEvent.change(screen.getByTestId('monaco-editor'), { target: { value: 'print("changed")' } })
    expect(screen.getByText(/Code changed since this analysis/i)).toBeInTheDocument()

    // Dismiss suggestion hides suggested block
    fireEvent.click(screen.getByRole('button', { name: /^Dismiss$/i }))
    expect(screen.queryByLabelText(/Unified diff/i)).not.toBeInTheDocument()

    // New Session clears result completely
    fireEvent.click(screen.getByRole('button', { name: /New Session/i }))
    expect(screen.queryByText('Heuristic debug result.')).not.toBeInTheDocument()
  })

  it('shows file upload picker for admins and hides upload UI for non-admins', async () => {
    vi.spyOn(api, 'presets').mockResolvedValue({ presets: [] })
    vi.spyOn(api, 'knowledge').mockResolvedValue({ documents: [{ name: 'arrays.md', chunks: 3 }] })

    const { rerender } = render(
      <ToastProvider>
        <AssistantView isAdmin={false} onOpenInPlayground={vi.fn()} onRefreshDashboard={vi.fn()} />
      </ToastProvider>
    )
    fireEvent.click(screen.getByRole('button', { name: /RAG/i }))
    await waitFor(() => expect(screen.getByText(/Indexed RAG Knowledge Base/i)).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: /Index into RAG/i })).not.toBeInTheDocument()

    rerender(
      <ToastProvider>
        <AssistantView isAdmin={true} onOpenInPlayground={vi.fn()} onRefreshDashboard={vi.fn()} />
      </ToastProvider>
    )
    expect(screen.getByText(/Upload Notes to RAG Knowledge Base/i)).toBeInTheDocument()
    const fileInput = document.getElementById('rag-file-input')
    expect(fileInput).toHaveAttribute('type', 'file')
    expect(fileInput).toHaveAttribute('accept', '.md,.txt,text/markdown,text/plain')
  })

  it('validates and uploads a .md file for admins into the RAG knowledge base', async () => {
    vi.spyOn(api, 'presets').mockResolvedValue({ presets: [] })
    vi.spyOn(api, 'knowledge').mockResolvedValue({ documents: [{ name: 'arrays.md', chunks: 3 }] })
    const addKbSpy = vi.spyOn(api, 'addKnowledge').mockResolvedValue({
      source: 'graphs_notes.md',
      total_chunks: 12,
      documents: [
        { name: 'arrays.md', chunks: 3 },
        { name: 'graphs_notes.md', chunks: 4 },
      ],
    })

    render(
      <ToastProvider>
        <AssistantView isAdmin={true} onOpenInPlayground={vi.fn()} onRefreshDashboard={vi.fn()} />
      </ToastProvider>
    )
    fireEvent.click(screen.getByRole('button', { name: /RAG/i }))
    await waitFor(() => expect(document.getElementById('rag-file-input')).toBeInTheDocument())
    const fileInput = document.getElementById('rag-file-input')

    const badFile = new File(['hello'], 'notes.pdf', { type: 'application/pdf' })
    fireEvent.change(fileInput, { target: { files: [badFile] } })
    await waitFor(() => expect(screen.getByText(/Only \.md and \.txt files are supported/i)).toBeInTheDocument())
    expect(addKbSpy).not.toHaveBeenCalled()

    const goodFile = new File(['# Graphs\nUse BFS for shortest path in unweighted graphs.'], 'graphs_notes.md', {
      type: 'text/markdown',
    })
    if (typeof goodFile.text !== 'function') {
      goodFile.text = async () => '# Graphs\nUse BFS for shortest path in unweighted graphs.'
    }
    fireEvent.change(fileInput, { target: { files: [goodFile] } })
    await waitFor(() => expect(screen.getByText(/Loaded "graphs_notes\.md"/i)).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: /Index into RAG/i }))
    await waitFor(() => expect(addKbSpy).toHaveBeenCalledWith('graphs_notes.md', expect.stringContaining('# Graphs')))
    await waitFor(() => expect(screen.getAllByText(/Indexed "graphs_notes\.md"/i).length).toBeGreaterThanOrEqual(1))
  })

  it('prevents duplicate AI requests while an analysis is already running', async () => {
    vi.spyOn(api, 'presets').mockResolvedValue({ presets: [] })
    vi.spyOn(api, 'knowledge').mockResolvedValue({ documents: [] })
    let resolveRun
    const streamSpy = vi.spyOn(api, 'assistantStream').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveRun = resolve
        })
    )
    render(
      <ToastProvider>
        <AssistantView isAdmin={false} onOpenInPlayground={vi.fn()} onRefreshDashboard={vi.fn()} />
      </ToastProvider>
    )
    const runBtn = screen.getByRole('button', { name: /Run Mentor \(Debug\)/i })
    fireEvent.click(runBtn)
    fireEvent.click(runBtn)
    expect(streamSpy).toHaveBeenCalledTimes(1)
    act(() => {
      resolveRun({ mode: 'debug', level: 'beginner', provider: 'demo', summary: 'Done once.', hints: [] })
    })
    await waitFor(() => expect(screen.getByText('Done once.')).toBeInTheDocument())
  })
})

describe('DsaLearningView', () => {
  it('shows problems while topic metadata is still loading', async () => {
    vi.spyOn(api, 'topics').mockImplementation(() => new Promise(() => {}))
    vi.spyOn(api, 'problems').mockResolvedValue({
      problems: [{ id: 'two-sum', title: 'Two Sum', topic: 'Arrays', difficulty: 'Easy' }],
    })
    render(<ToastProvider><DsaLearningView /></ToastProvider>)
    expect(await screen.findByRole('button', { name: /Two Sum/ })).toBeInTheDocument()
  })

  it('clears the previous detail when a similar problem fails to load', async () => {
    vi.spyOn(api, 'topics').mockResolvedValue({ topics: [] })
    vi.spyOn(api, 'problems').mockResolvedValue({
      problems: [{ id: 'two-sum', title: 'Two Sum', topic: 'Arrays', difficulty: 'Easy' }],
    })
    vi.spyOn(api, 'problem')
      .mockResolvedValueOnce({
        problem: { id: 'two-sum', title: 'Two Sum', topic: 'Arrays', difficulty: 'Easy' },
        similar_problems: [{ id: 'missing', title: 'Missing Problem', topic: 'Arrays', similarity: 0.5 }],
      })
      .mockRejectedValueOnce(new Error('Problem not found.'))
    render(<ToastProvider><DsaLearningView /></ToastProvider>)
    fireEvent.click(await screen.findByRole('button', { name: /Two Sum/ }))
    expect(await screen.findByRole('heading', { name: 'Two Sum' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Missing Problem/ }))
    expect((await screen.findAllByText('Problem not found.')).length).toBeGreaterThan(0)
    expect(screen.queryByRole('heading', { name: 'Two Sum' })).not.toBeInTheDocument()
  })

  it('renders topics and handles load cleanly', async () => {
    vi.spyOn(api, 'topics').mockResolvedValue({
      topics: [{ id: 'arrays', name: 'Arrays', mastery_score: 50, problems_solved: 1, problem_count: 2 }],
    })
    vi.spyOn(api, 'problems').mockResolvedValue({
      problems: [{ id: 'two-sum', title: 'Two Sum', topic: 'Arrays', difficulty: 'Easy', time_complexity: 'O(n)', user_status: 'Todo' }],
    })
    render(
      <ToastProvider>
        <DsaLearningView onSolveInPlayground={vi.fn()} onAskAI={vi.fn()} />
      </ToastProvider>
    )
    await waitFor(() => expect(screen.getByText('Two Sum')).toBeInTheDocument())
    expect(screen.getByText(/1\/2 • 50%/)).toBeInTheDocument()
  })
})

describe('PlaygroundView', () => {
  it('renders editor, honest isolation badge, and executes code', async () => {
    vi.spyOn(api, 'problems').mockResolvedValue({ problems: [] })
    vi.spyOn(api, 'runCode').mockResolvedValue({
      status: 'Passed',
      stdout: 'Hello Coder',
      stderr: '',
      runtime_ms: 12.4,
      sandbox_mode: 'local-restricted',
      is_hard_isolated: false,
    })
    render(
      <ToastProvider>
        <PlaygroundView health={{ sandbox_isolated: false, sandbox_mode: 'local-restricted' }} onAskAI={vi.fn()} />
      </ToastProvider>
    )
    expect(screen.getByText(/Trusted Dev Only \(Not Isolated\)/i)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Run/i }))
    await waitFor(() => expect(screen.getByText('Hello Coder')).toBeInTheDocument())
  })

  it('shows visible error when fetching selected problem fails', async () => {
    vi.spyOn(api, 'problems').mockResolvedValue({
      problems: [{ id: 'two-sum', title: 'Two Sum', topic: 'Arrays', difficulty: 'Easy' }],
    })
    vi.spyOn(api, 'problem').mockRejectedValue(new Error('Problem fetch failed'))
    render(
      <ToastProvider>
        <PlaygroundView health={{ sandbox_isolated: false, sandbox_mode: 'local-restricted' }} onAskAI={vi.fn()} />
      </ToastProvider>
    )
    await waitFor(() => expect(screen.getByText(/Two Sum/)).toBeInTheDocument())
    fireEvent.change(screen.getByLabelText(/Select DSA problem/i), { target: { value: 'two-sum' } })
    await waitFor(() => expect(screen.getByText('Problem fetch failed')).toBeInTheDocument())
  })

  it('ignores stale problem responses and preserves per-problem edits & sandbox draft', async () => {
    vi.spyOn(api, 'problems').mockResolvedValue({
      problems: [
        { id: 'prob-a', title: 'Problem A', topic: 'Arrays', difficulty: 'Easy' },
        { id: 'prob-b', title: 'Problem B', topic: 'Strings', difficulty: 'Easy' },
      ],
    })
    let resolveA
    let resolveB
    vi.spyOn(api, 'problem').mockImplementation((id) => {
      if (id === 'prob-a') return new Promise((resolve) => { resolveA = resolve })
      return new Promise((resolve) => { resolveB = resolve })
    })
    render(
      <ToastProvider>
        <PlaygroundView health={{ sandbox_isolated: false, sandbox_mode: 'local-restricted' }} onAskAI={vi.fn()} />
      </ToastProvider>
    )
    await waitFor(() => expect(screen.getByText(/Problem A/)).toBeInTheDocument())

    fireEvent.change(screen.getByTestId('monaco-editor'), { target: { value: 'print("sandbox draft")' } })

    fireEvent.change(screen.getByLabelText(/Select DSA problem/i), { target: { value: 'prob-a' } })
    fireEvent.change(screen.getByLabelText(/Select DSA problem/i), { target: { value: 'prob-b' } })

    act(() => {
      resolveB({ problem: { id: 'prob-b', title: 'Problem B', topic: 'Strings', description: 'Desc B', starter_code: 'def solve(): return "B"' } })
    })
    await waitFor(() => expect(screen.getByTestId('monaco-editor')).toHaveValue('def solve(): return "B"'))

    act(() => {
      resolveA({ problem: { id: 'prob-a', title: 'Problem A', topic: 'Arrays', description: 'Desc A', starter_code: 'def solve(): return "A"' } })
    })
    expect(screen.getByTestId('monaco-editor')).toHaveValue('def solve(): return "B"')

    fireEvent.change(screen.getByLabelText(/Select DSA problem/i), { target: { value: '' } })
    await waitFor(() => expect(screen.getByTestId('monaco-editor')).toHaveValue('print("sandbox draft")'))
  })

  it('shows visible error toast when problem list fails or clipboard copy fails', async () => {
    vi.spyOn(api, 'problems').mockRejectedValue(new Error('Problem bank unavailable'))
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockRejectedValue(new Error('Permission denied')) },
      configurable: true,
    })
    render(
      <ToastProvider>
        <PlaygroundView health={{ sandbox_isolated: false, sandbox_mode: 'local-restricted' }} onAskAI={vi.fn()} />
      </ToastProvider>
    )
    await waitFor(() => expect(screen.getByText('Problem bank unavailable')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: /Copy code to clipboard/i }))
    await waitFor(() => expect(screen.getByText(/Could not copy to clipboard/i)).toBeInTheDocument())
  })
})

describe('AI unavailable badges', () => {
  it('shows AI unavailable badge in AssistantView follow-up chat when fallback is used', async () => {
    vi.spyOn(api, 'presets').mockResolvedValue({ presets: [] })
    vi.spyOn(api, 'knowledge').mockResolvedValue({ documents: [] })
    vi.spyOn(api, 'assistantStream').mockResolvedValue({
      mode: 'explain',
      level: 'beginner',
      provider: 'demo',
      summary: 'Explained code.',
      hints: ['Check loop bounds.'],
      rag_sources: [],
      agent_trace: [],
      tutor_steps: [],
      usage: { total_tokens: 10 },
      ai_unavailable: false,
    })
    vi.spyOn(api, 'chat').mockResolvedValue({
      reply: 'Offline Socratic hint.',
      provider: 'demo',
      ai_unavailable: true,
      ai_error: 'Gemini unreachable',
      rag_sources: [],
    })
    render(
      <ToastProvider>
        <AssistantView isAdmin={false} onOpenInPlayground={vi.fn()} onRefreshDashboard={vi.fn()} />
      </ToastProvider>
    )
    fireEvent.click(screen.getByRole('button', { name: /^Explain$/i }))
    fireEvent.click(screen.getByRole('button', { name: /Run Mentor \(Explain\)/i }))
    await waitFor(() => expect(screen.getByText(/Explained code/i)).toBeInTheDocument())
    fireEvent.change(screen.getByPlaceholderText(/Ask a follow-up question/i), { target: { value: 'Why?' } })
    fireEvent.submit(screen.getByPlaceholderText(/Ask a follow-up question/i).closest('form'))
    await waitFor(() => expect(screen.getByText('AI Unavailable (Demo Fallback)')).toBeInTheDocument())
    expect(screen.getByText('Offline Socratic hint.')).toBeInTheDocument()
  })

  it('shows AI unavailable badge in QuizView when fallback bank is used and does not auto-generate on option changes', async () => {
    const genSpy = vi.spyOn(api, 'generateQuiz').mockResolvedValue({
      topic: 'Mixed',
      difficulty: 'Beginner',
      questions: [{ id: 'q1', topic: 'Arrays', question: 'What is len([1,2])?', options: ['1', '2', '3', '0'] }],
      quiz_token: 'cmq2.fake.fake',
      provider: 'demo',
      ai_unavailable: true,
      ai_error: 'Gemini unavailable',
    })
    render(
      <ToastProvider>
        <QuizView quizHistory={[]} onRefreshDashboard={vi.fn()} />
      </ToastProvider>
    )
    // Changing options must NEVER auto-call generateQuiz
    fireEvent.change(screen.getByLabelText(/Topic:/i), { target: { value: 'Arrays' } })
    fireEvent.change(screen.getByLabelText(/Questions:/i), { target: { value: '8' } })
    expect(genSpy).not.toHaveBeenCalled()

    // Explicit click generates the quiz
    fireEvent.click(screen.getAllByRole('button', { name: /^Generate Quiz$/i })[0])
    await waitFor(() => expect(screen.getByText(/AI unavailable/i)).toBeInTheDocument())
    expect(genSpy).toHaveBeenCalledTimes(1)
  })

  it('renders CodeTracerPanel step navigation and CodeDiffPanel side-by-side mode', () => {
    const trace = {
      status: 'ok',
      supported: true,
      final_output: '12\n',
      steps: [
        { step: 1, line: 1, code: 'x = 2', event: 'assign', scope: '<module>', variables: [{ name: 'x', value: '2' }], changed: [{ name: 'x', old: '', new: '2', kind: 'added' }], stdout: '', note: 'Assigned x' },
        { step: 2, line: 2, code: 'print(x)', event: 'output', scope: '<module>', variables: [{ name: 'x', value: '2' }], changed: [], stdout: '2\n', note: 'Printed 2' },
      ],
      limitations: ['Constrained AST tracer.'],
    }
    render(<CodeTracerPanel trace={trace} sourceCode={'x = 2\nprint(x)'} isStale={true} onRunTrace={vi.fn()} />)
    expect(screen.getByText(/Code changed since this trace/i)).toBeInTheDocument()
    expect(screen.getByText(/Step 1 \/ 2/i)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Next step/i }))
    expect(screen.getByText(/Step 2 \/ 2/i)).toBeInTheDocument()

    render(<CodeDiffPanel original={'a = 1'} suggested={'a = 2'} unifiedDiff={''} viewMode="side-by-side" />)
    expect(screen.getByLabelText(/Side-by-side code comparison/i)).toBeInTheDocument()
  })

  it('supports QuizView Retry Incorrect Only and Check Retry Answers grading', async () => {
    vi.spyOn(api, 'generateQuiz').mockResolvedValue({
      topic: 'Arrays',
      difficulty: 'Beginner',
      questions: [
        { id: 'q1', topic: 'Arrays', question: 'Q1?', options: ['A', 'B', 'C', 'D'] },
      ],
      quiz_token: 'cmq2.fake.fake',
      provider: 'demo',
    })
    vi.spyOn(api, 'submitQuiz').mockResolvedValue({
      score: 0,
      total_questions: 1,
      accuracy: 0,
      results: [
        { id: 'q1', topic: 'Arrays', question: 'Q1?', selected_index: 0, correct_index: 1, is_correct: false, explanation: 'B is right.' },
      ],
    })
    render(
      <ToastProvider>
        <QuizView quizHistory={[]} onRefreshDashboard={vi.fn()} />
      </ToastProvider>
    )
    fireEvent.click(screen.getAllByRole('button', { name: /^Generate Quiz$/i })[0])
    await waitFor(() => expect(screen.getByText('Q1?')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: /^A\./i }))
    fireEvent.click(screen.getByRole('button', { name: /Submit Quiz/i }))
    await waitFor(() => expect(screen.getByRole('button', { name: /Retry Incorrect Only/i })).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: /Retry Incorrect Only/i }))
    fireEvent.click(screen.getByRole('button', { name: /^B\./i }))
    fireEvent.click(screen.getByRole('button', { name: /Check Retry Answers/i }))
    await waitFor(() => expect(screen.getByText(/You scored 1 \/ 1 \(100%\)/i)).toBeInTheDocument())
    expect(screen.getByText(/Practice review completed/i)).toBeInTheDocument()
  })

  it('supports personalized OnboardingModal goal selection and saving', async () => {
    const onSavePreferences = vi.fn().mockResolvedValue(undefined)
    render(
      <OnboardingModal
        open={true}
        user={{ skill_level: 'Beginner', learning_goals: [] }}
        onClose={vi.fn()}
        onSavePreferences={onSavePreferences}
        onQuickAction={vi.fn()}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Intermediate' }))
    fireEvent.click(screen.getByRole('button', { name: 'Skip tour' }))
    await waitFor(() =>
      expect(onSavePreferences).toHaveBeenCalledWith(
        expect.objectContaining({ skill_level: 'Intermediate', onboarding_completed: true })
      )
    )
  })

  it('shows AI unavailable badge in InterviewView on start and evaluation fallback', async () => {
    vi.spyOn(api.interview, 'history').mockResolvedValue({ history: [] })
    vi.spyOn(api.interview, 'start').mockResolvedValue({
      session: { id: 'int-1', topic: 'Arrays', difficulty: 'Beginner', question: 'Explain Two Sum.', hint: 'Use a dict.' },
      provider: 'demo',
      ai_unavailable: true,
      ai_error: 'Gemini unavailable',
    })
    vi.spyOn(api.interview, 'evaluate').mockResolvedValue({
      id: 'int-1',
      score: 70,
      verdict: 'Good',
      feedback: { strengths: ['Mentioned hash map.'], mistakes: [], improvements: [], sample_solution: 'Use dict.' },
      provider: 'demo',
      ai_unavailable: true,
      ai_error: 'Gemini unavailable',
    })
    render(
      <ToastProvider>
        <InterviewView onRefreshDashboard={vi.fn()} />
      </ToastProvider>
    )
    fireEvent.click(screen.getByRole('button', { name: /Start Interview/i }))
    await waitFor(() => expect(screen.getByText('Explain Two Sum.')).toBeInTheDocument())
    expect(screen.getAllByText('AI unavailable').length).toBe(1)

    fireEvent.change(screen.getByPlaceholderText(/Type your interview answer/i), { target: { value: 'Use a hashmap for O(n).' } })
    fireEvent.click(screen.getByRole('button', { name: /Evaluate My Answer/i }))
    await waitFor(() => expect(screen.getByText('70/100')).toBeInTheDocument())
    expect(screen.getAllByText('AI unavailable').length).toBe(2)
  })

  it('clears partial streamed text on reset event and shows AI unavailable badge', async () => {
    vi.spyOn(api, 'presets').mockResolvedValue({ presets: [] })
    vi.spyOn(api, 'knowledge').mockResolvedValue({ documents: [] })
    let emitEvent
    let resolveStream
    vi.spyOn(api, 'assistantStream').mockImplementation((_payload, onEvent) => {
      emitEvent = onEvent
      return new Promise((resolve) => {
        resolveStream = resolve
      })
    })
    render(
      <ToastProvider>
        <AssistantView isAdmin={false} onOpenInPlayground={vi.fn()} onRefreshDashboard={vi.fn()} />
      </ToastProvider>
    )
    fireEvent.click(screen.getByRole('button', { name: /^Explain$/i }))
    fireEvent.click(screen.getByRole('button', { name: /Run Mentor \(Explain\)/i }))
    await waitFor(() => expect(emitEvent).toBeDefined())
    act(() => {
      emitEvent({ type: 'delta', text: 'PARTIAL_STALE_TEXT' })
    })
    await waitFor(() => expect(screen.getByText('PARTIAL_STALE_TEXT')).toBeInTheDocument())
    act(() => {
      emitEvent({ type: 'reset' })
    })
    await waitFor(() => expect(screen.queryByText('PARTIAL_STALE_TEXT')).not.toBeInTheDocument())
    const fallback = {
      mode: 'explain',
      level: 'beginner',
      provider: 'demo',
      summary: 'Clean fallback summary.',
      hints: [],
      rag_sources: [],
      agent_trace: [],
      tutor_steps: [],
      usage: { total_tokens: 12 },
      ai_unavailable: true,
      ai_error: 'Stream interrupted',
    }
    act(() => {
      emitEvent({ type: 'done', result: fallback })
      resolveStream(fallback)
    })
    await waitFor(() => expect(screen.getByText('Clean fallback summary.')).toBeInTheDocument())
    expect(screen.getByText('AI Unavailable (Demo Fallback)')).toBeInTheDocument()
  })

  it('maps Vercel FUNCTION_INVOCATION_FAILED plain-text 500 to an actionable message', async () => {
    const origFetch = globalThis.fetch
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response('A server error has occurred\n\nFUNCTION_INVOCATION_FAILED\n\nbom1::test-id', {
        status: 500,
        headers: { 'content-type': 'text/plain; charset=utf-8' },
      })
    )
    try {
      await expect(api.health()).rejects.toThrow(
        'Backend API failed to start (HTTP 500). Check required server environment variables and deployment logs.'
      )
    } finally {
      globalThis.fetch = origFetch
    }
  })

  it('shows a retryable offline banner on non-dashboard modules when API health fails', async () => {
    vi.spyOn(api, 'health').mockRejectedValue(new Error('Backend API failed to start (HTTP 500).'))
    vi.spyOn(api, 'dashboard').mockRejectedValue(new Error('Backend API failed to start (HTTP 500).'))
    vi.spyOn(api, 'presets').mockResolvedValue({ presets: [] })
    vi.spyOn(api, 'knowledge').mockResolvedValue({ documents: [] })
    window.history.replaceState({}, '', '/assistant')
    render(<App />)
    await waitFor(() =>
      expect(
        screen.getByText(/Backend API is currently unreachable or failed to start/i)
      ).toBeInTheDocument()
    )
    expect(screen.getByRole('button', { name: /Retry/i })).toBeInTheDocument()
  })

  it('shows honest Execution Disabled badge and note when sandbox_mode is disabled', async () => {
    vi.spyOn(api, 'problems').mockResolvedValue({ problems: [] })
    render(
      <ToastProvider>
        <PlaygroundView
          theme="dark"
          health={{ sandbox_mode: 'disabled', sandbox_isolated: false, sandbox_note: 'Disabled until attached.' }}
          onAskAI={vi.fn()}
          onRefreshDashboard={vi.fn()}
        />
      </ToastProvider>
    )
    await waitFor(() => expect(screen.getByText('Execution Disabled (No Sandbox)')).toBeInTheDocument())
    expect(screen.getByText(/Live Python code execution is safely disabled in production/i)).toBeInTheDocument()
  })

  it('shows Quick-Start strip on Dashboard when learner has 0 solved problems and 0 quizzes', () => {
    render(
      <ToastProvider>
        <DashboardView
          data={{
            is_authenticated: true,
            user: { full_name: 'New User', skill_level: 'Beginner', current_streak: 0, best_streak: 0 },
            stats: {
              total_problems_solved: 0,
              total_problems_attempted: 0,
              coding_accuracy: 0,
              quizzes_completed: 0,
              quiz_accuracy: 0,
              current_streak: 0,
              best_streak: 0,
              overall_progress: 0,
              ai_sessions: 0,
              snippets_count: 0,
            },
            progress: [],
            recently_studied_topics: [],
            activity_chart: [],
            recent_submissions: [],
            recommendation: { recommended_topic: 'Arrays', recommended_reason: 'Start here.' },
            ai_history: [],
          }}
          theme="dark"
          onNavigate={vi.fn()}
          onOpenProblem={vi.fn()}
          onOpenAuth={vi.fn()}
        />
      </ToastProvider>
    )
    expect(screen.getByText('Ask the AI Mentor')).toBeInTheDocument()
    expect(screen.getByText('Solve Your First Problem')).toBeInTheDocument()
    expect(screen.getByText('Take a Diagnostic Quiz')).toBeInTheDocument()
  })
})
