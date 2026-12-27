import React from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from '../src/api.js'
import SnippetsView from '../src/components/SnippetsView.jsx'
import LegalModal from '../src/components/LegalModal.jsx'
import FeedbackModal from '../src/components/FeedbackModal.jsx'
import { ToastProvider } from '../src/components/ToastContext.jsx'

afterEach(() => vi.restoreAllMocks())

function deferred() {
  let resolve
  const promise = new Promise((r) => { resolve = r })
  return { promise, resolve }
}

describe('Snippet search and feedback', () => {
  it('shows loading, applies searches, and clears filters', async () => {
    const first = deferred()
    const list = vi.spyOn(api.snippets, 'list').mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce({ snippets: [] }).mockResolvedValueOnce({ snippets: [] })
    render(<ToastProvider><SnippetsView /></ToastProvider>)
    expect(screen.getByRole('status')).toHaveTextContent('Loading saved snippets')
    await act(async () => first.resolve({ snippets: [] }))
    fireEvent.change(screen.getByRole('textbox', { name: /search saved/i }), { target: { value: 'trees' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search snippets' }))
    await screen.findByText('No matching snippets')
    expect(list).toHaveBeenLastCalledWith('trees', false, expect.any(Object))
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    await screen.findByText('No saved snippets yet')
  })

  it('publishes the legal contact and policy details', () => {
    render(<LegalModal open onClose={vi.fn()} />)
    expect(screen.getByText('Retention')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'ayushhsharmaa7@gmail.com' })).toHaveAttribute('href', 'mailto:ayushhsharmaa7@gmail.com')
    fireEvent.click(screen.getByRole('tab', { name: 'Terms of Use' }))
    expect(screen.getByText('Governing law')).toBeInTheDocument()
    expect(screen.getByText(/No exclusive governing jurisdiction/)).toBeInTheDocument()
  })

  it('announces a pending feedback submission', async () => {
    const pending = deferred()
    vi.spyOn(api, 'feedback').mockReturnValue(pending.promise)
    render(<ToastProvider><FeedbackModal open onClose={vi.fn()} /></ToastProvider>)
    fireEvent.change(screen.getByRole('textbox', { name: /feedback message/i }), { target: { value: 'Helpful tool' } })
    fireEvent.click(screen.getByRole('button', { name: 'Submit feedback' }))
    expect(screen.getByRole('status')).toHaveTextContent('Sending your feedback')
    await act(async () => pending.resolve({}))
    await waitFor(() => expect(screen.getByText('Thanks for your feedback!')).toBeInTheDocument())
  })
})
