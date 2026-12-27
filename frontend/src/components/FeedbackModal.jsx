import React, { useEffect, useRef, useState } from 'react'
import { X, Star, Send, Loader2, CheckCircle2 } from 'lucide-react'
import { api } from '../api.js'
import { useModalAccessibility } from '../hooks/useModalAccessibility.js'
import { useToast } from './ToastContext.jsx'

export default function FeedbackModal({ open, onClose }) {
  const toast = useToast()
  const [category, setCategory] = useState('suggestion')
  const [rating, setRating] = useState(5)
  const [message, setMessage] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState('')
  const closeTimerRef = useRef(null)
  const dialogRef = useModalAccessibility(open, onClose)

  useEffect(() => {
    if (open) {
      setDone(false)
      setError('')
    }
    return () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current)
    }
  }, [open])

  if (!open) return null

  const submit = async (e) => {
    e.preventDefault()
    if (submitting || !message.trim()) return
    setError('')
    setSubmitting(true)
    try {
      await api.feedback({ category, rating, message: message.trim() })
      setDone(true)
      setMessage('')
      toast.success('Thank you! Your feedback has been submitted.')
      closeTimerRef.current = setTimeout(() => {
        setDone(false)
        onClose()
      }, 1200)
    } catch (err) {
      const msg = err?.message || 'Could not submit feedback.'
      setError(msg)
      toast.error(msg)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="feedback-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-slate-900 border border-slate-700/80 shadow-2xl overflow-hidden"
      >
        <div className="p-4 border-b border-slate-800 flex items-center justify-between">
          <h3 id="feedback-modal-title" className="text-sm font-bold text-white">
            Send Feedback
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close feedback modal"
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {done ? (
          <div role="status" className="p-8 text-center space-y-2">
            <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto" aria-hidden="true" />
            <p className="text-sm font-semibold text-white">Thanks for your feedback!</p>
          </div>
        ) : (
          <form onSubmit={submit} className="p-4 space-y-3">
            <div role="group" aria-label="Feedback category" className="grid grid-cols-3 gap-2">
              {[
                { id: 'suggestion', label: 'Suggestion' },
                { id: 'bug', label: 'Bug Report' },
                { id: 'praise', label: 'Praise' },
              ].map((c) => (
                <button
                  type="button"
                  key={c.id}
                  aria-pressed={category === c.id}
                  onClick={() => setCategory(c.id)}
                  className={`py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                    category === c.id
                      ? 'bg-indigo-500/20 text-indigo-200 border-indigo-400/50'
                      : 'bg-slate-950 text-slate-400 border-slate-800 hover:bg-slate-800'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5" role="group" aria-label="Rating">
              <span className="text-xs text-slate-400 mr-1">Rating:</span>
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  type="button"
                  key={n}
                  aria-label={`Rate ${n} out of 5`}
                  aria-pressed={n === rating}
                  onClick={() => setRating(n)}
                  className="p-1 rounded cursor-pointer hover:bg-slate-800"
                >
                  <Star
                    className={`w-4 h-4 ${n <= rating ? 'text-amber-400 fill-amber-400' : 'text-slate-600'}`}
                    aria-hidden="true"
                  />
                </button>
              ))}
            </div>

            <div>
              <label htmlFor="feedback-message" className="sr-only">
                Feedback message
              </label>
              <textarea
                id="feedback-message"
                required
                minLength={3}
                maxLength={2000}
                rows={4}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Tell us what's working well or what to improve..."
                className="w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-xs text-white outline-none focus:border-indigo-400"
              />
              <p className="text-[10px] text-slate-400 text-right mt-1 tabular-nums">
                {message.length}/2000
              </p>
            </div>

            {error && (
              <p role="alert" className="text-xs text-rose-300">
                {error}
              </p>
            )}

            {submitting && <p role="status" className="text-xs text-indigo-300">Sending your feedback. Please wait…</p>}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || message.trim().length < 3}
                aria-busy={submitting}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 disabled:opacity-60 text-xs font-semibold text-white cursor-pointer"
              >
                {submitting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                {submitting ? 'Sending…' : 'Submit feedback'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
