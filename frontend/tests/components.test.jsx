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
import { ToastProvider, useToast } from '../src/components/ToastContext.jsx'
import { api } from '../src/api.js'
import {
  formatErrorDetail,
  formatTimer,
  getChartTheme,
  getInitials,
  parseModuleFromLocation,
  validatePasswordClient,
} from '../src/utils.js'

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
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

  it('parses module routes and falls back to dashboard for invalid paths', () => {
    expect(parseModuleFromLocation({ pathname: '/playground', hash: '' })).toBe('playground')
    expect(parseModuleFromLocation({ pathname: '/', hash: '#/quiz' })).toBe('quiz')
    expect(parseModuleFromLocation({ pathname: '/nonexistent-route', hash: '' })).toBe('dashboard')
    expect(parseModuleFromLocation({ pathname: '/', hash: '' })).toBe('dashboard')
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

  it('updates URL on navigation, handles browser history, and toggles theme', async () => {
    vi.spyOn(api, 'health').mockResolvedValue({ status: 'ok', ai_provider: 'demo', db_provider: 'sqlite', rag_documents: 1, rag_chunks: 1 })
    vi.spyOn(api, 'dashboard').mockResolvedValue(sampleDashboard)
    vi.spyOn(api, 'presets').mockResolvedValue({ presets: [] })
    vi.spyOn(api, 'knowledge').mockResolvedValue({ documents: [] })

    render(<App />)
    await waitFor(() => expect(screen.getByText(/Welcome back, Guest Learner/i)).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: 'AI Workspace' }))
    await waitFor(() => expect(window.location.pathname).toBe('/assistant'))
    expect(screen.getByTestId('monaco-editor')).toBeInTheDocument()

    // Browser Back returns to Dashboard
    await act(async () => {
      window.history.pushState({}, '', '/')
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    await waitFor(() => expect(screen.getByText(/Welcome back, Guest Learner/i)).toBeInTheDocument())

    // Theme toggle switches html class
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: /Switch to light mode/i }))
    expect(document.documentElement.classList.contains('light')).toBe(true)
  })
})

describe('AuthModal accessibility', () => {
  it('exposes dialog semantics, switches modes, and closes on Escape', () => {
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
    expect(screen.getByLabelText('Full Name')).toBeInTheDocument()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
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

    // Non-empty code, second call fails -> error shown, previous result preserved
    fireEvent.change(screen.getByTestId('monaco-editor'), { target: { value: 'print(1)' } })
    fireEvent.click(screen.getByRole('button', { name: /Run Mentor \(Debug\)/i }))
    await waitFor(() => expect(screen.getAllByText(/Temporary backend error/i).length).toBeGreaterThanOrEqual(1))
    expect(screen.getByText('First successful analysis.')).toBeInTheDocument()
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
})

describe('DsaLearningView', () => {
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
    await waitFor(() => expect(screen.getByText('AI unavailable')).toBeInTheDocument())
    expect(screen.getByText('Offline Socratic hint.')).toBeInTheDocument()
  })

  it('shows AI unavailable badge in QuizView when fallback bank is used', async () => {
    vi.spyOn(api, 'generateQuiz').mockResolvedValue({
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
    await waitFor(() => expect(screen.getByText(/AI unavailable/i)).toBeInTheDocument())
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
    expect(screen.getByText('AI unavailable')).toBeInTheDocument()
  })
})
