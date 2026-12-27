import React from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { applyInterviewEvaluation, interviewStatus, mergeInterviewHistory } from '../src/interviewHistory.js'
import InterviewView from '../src/components/InterviewView.jsx'
import { api } from '../src/api.js'

vi.mock('../src/api.js', () => ({
  api: { interview: { history: vi.fn(), start: vi.fn(), evaluate: vi.fn(), retry: vi.fn() } },
}))
vi.mock('../src/components/ToastContext.jsx', () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn() }),
}))

const pending = { id: 'session-1', topic: 'Arrays', question: 'Explain arrays.', difficulty: 'Beginner', score: null }
const scored = { ...pending, score: 82, verdict: 'Strong', evaluated_at: '2026-12-27T12:00:00Z', evaluation_status: 'scored' }

describe('interview history', () => {
  beforeEach(() => vi.clearAllMocks())

  it('distinguishes zero scores, unscored evaluations and pending sessions', () => {
    expect(interviewStatus({ ...pending, score: 0 })).toBe('scored')
    expect(interviewStatus({ ...pending, evaluated_at: scored.evaluated_at })).toBe('unscored')
    expect(interviewStatus(pending)).toBe('pending')
  })

  it('does not replace a completed evaluation with a stale pending row', () => {
    expect(mergeInterviewHistory([scored], [pending])[0]).toMatchObject({ score: 82 })
    expect(applyInterviewEvaluation([pending], scored, pending)[0]).toMatchObject({ score: 82 })
    const newer = { ...scored, score: null, verdict: 'Unscored', evaluated_at: '2026-12-27T12:01:00Z' }
    expect(mergeInterviewHistory([scored], [newer])[0]).toMatchObject({ score: null })
  })

  it('shows the result even when older history requests return Pending', async () => {
    let resolveOld
    api.interview.history
      .mockReturnValueOnce(new Promise((resolve) => { resolveOld = resolve }))
      .mockResolvedValue({ history: [pending] })
    api.interview.start.mockResolvedValue({ session: pending })
    api.interview.evaluate.mockResolvedValue(scored)
    render(<InterviewView />)
    fireEvent.click(screen.getByRole('button', { name: 'Ask My First Question' }))
    const input = await screen.findByLabelText(/Your Answer/)
    fireEvent.change(input, { target: { value: 'Use an array.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Evaluate My Answer' }))
    await waitFor(() => expect(screen.getAllByText('82/100').length).toBeGreaterThan(0))
    await act(async () => resolveOld({ history: [pending] }))
    expect(screen.queryByText('Pending')).not.toBeInTheDocument()
    expect(screen.getAllByText('82/100').length).toBeGreaterThan(0)
  })
})
