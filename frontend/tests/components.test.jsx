import React from 'react'
import { render, screen, fireEvent } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import AuthModal from '../src/components/AuthModal.jsx'
import DashboardView from '../src/components/DashboardView.jsx'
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
