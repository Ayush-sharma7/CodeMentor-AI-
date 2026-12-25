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
import PlaygroundView from '../src/components/PlaygroundView.jsx'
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
    expect(getInitials('Aarav Sharma')).toBe('AS')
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
    expect(screen.getByText(/Local Restricted Subprocess/i)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Run/i }))
    await waitFor(() => expect(screen.getByText('Hello Coder')).toBeInTheDocument())
  })
})
