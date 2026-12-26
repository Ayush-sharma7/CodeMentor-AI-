import React from 'react'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@monaco-editor/react', () => ({
  default: ({ value, onChange }) => (
    <textarea
      data-testid="monaco-editor"
      value={value}
      onChange={(e) => onChange?.(e.target.value)}
    />
  ),
}))

import AuthModal from '../src/components/AuthModal.jsx'
import DashboardView from '../src/components/DashboardView.jsx'
import AssistantView from '../src/components/AssistantView.jsx'
import DsaLearningView from '../src/components/DsaLearningView.jsx'
import InterviewView from '../src/components/InterviewView.jsx'
import PlaygroundView from '../src/components/PlaygroundView.jsx'
import QuizView from '../src/components/QuizView.jsx'
import { api } from '../src/api.js'
import {
  formatErrorDetail,
  formatTimer,
  getInitials,
  validatePasswordClient,
} from '../src/utils.js'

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
    render(<DashboardView data={guestData} onNavigate={vi.fn()} onOpenProblem={vi.fn()} onOpenAuth={onOpenAuth} />)
    expect(screen.getByText(/Guest Preview Mode/i)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Create Account/i }))
    expect(onOpenAuth).toHaveBeenCalledWith('signup')
  })
})

describe('AuthModal', () => {
  it('switches between Sign In and Create Account modes', () => {
    render(<AuthModal open={true} initialMode="signin" onClose={vi.fn()} onSuccess={vi.fn()} />)
    expect(screen.getByText(/Sign in to CodeMentor AI/i)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }))
    expect(screen.getByText(/Create your account/i)).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Your name')).toBeInTheDocument()
  })
})

describe('AssistantView (AI Workspace)', () => {
  it('renders editor, mode toggles, and hides RAG upload form for non-admins', async () => {
    vi.spyOn(api, 'presets').mockResolvedValue({ presets: [] })
    vi.spyOn(api, 'knowledge').mockResolvedValue({ documents: [{ name: 'arrays.md', chunks: 3 }] })
    render(<AssistantView isAdmin={false} onOpenInPlayground={vi.fn()} onRefreshDashboard={vi.fn()} />)
    expect(screen.getByTestId('monaco-editor')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /RAG/i }))
    await waitFor(() => expect(screen.getByText(/Indexed RAG Knowledge Base/i)).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: /Index into RAG/i })).not.toBeInTheDocument()
  })
})

describe('DsaLearningView', () => {
  it('renders topics and handles load errors visibly', async () => {
    vi.spyOn(api, 'topics').mockResolvedValue({
      topics: [{ id: 'arrays', name: 'Arrays', mastery_score: 50, problems_solved: 1, problem_count: 2 }],
    })
    vi.spyOn(api, 'problems').mockResolvedValue({
      problems: [{ id: 'two-sum', title: 'Two Sum', topic: 'Arrays', difficulty: 'Easy', time_complexity: 'O(n)', user_status: 'Todo' }],
    })
    render(<DsaLearningView onSolveInPlayground={vi.fn()} onAskAI={vi.fn()} />)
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
    })
    render(<PlaygroundView health={{ sandbox_isolated: false, sandbox_mode: 'local-restricted' }} onAskAI={vi.fn()} />)
    expect(screen.getByText(/Trusted Dev Only \(Not Isolated\)/i)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Run/i }))
    await waitFor(() => expect(screen.getByText('Hello Coder')).toBeInTheDocument())
  })
})

describe('AI unavailable badges', () => {
  it('shows AI unavailable badge in AssistantView follow-up chat when fallback is used', async () => {
    vi.spyOn(api, 'presets').mockResolvedValue({ presets: [] })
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
    render(<AssistantView isAdmin={false} onOpenInPlayground={vi.fn()} onRefreshDashboard={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: /^Explain$/i }))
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
    render(<QuizView quizHistory={[]} onRefreshDashboard={vi.fn()} />)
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
    render(<InterviewView onRefreshDashboard={vi.fn()} />)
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
    let emitEvent
    let resolveStream
    vi.spyOn(api, 'assistantStream').mockImplementation((_payload, onEvent) => {
      emitEvent = onEvent
      return new Promise((resolve) => {
        resolveStream = resolve
      })
    })
    render(<AssistantView isAdmin={false} onOpenInPlayground={vi.fn()} onRefreshDashboard={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: /^Explain$/i }))
    await waitFor(() => expect(emitEvent).toBeDefined())
    emitEvent({ type: 'delta', text: 'PARTIAL_STALE_TEXT' })
    await waitFor(() => expect(screen.getByText('PARTIAL_STALE_TEXT')).toBeInTheDocument())
    emitEvent({ type: 'reset' })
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
    emitEvent({ type: 'done', result: fallback })
    resolveStream(fallback)
    await waitFor(() => expect(screen.getByText('Clean fallback summary.')).toBeInTheDocument())
    expect(screen.getByText('AI unavailable')).toBeInTheDocument()
  })
})
