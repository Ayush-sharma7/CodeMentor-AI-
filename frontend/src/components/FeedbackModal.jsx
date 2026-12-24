import React, { useState } from 'react'
import { X, Star, Send, Loader2, CheckCircle2 } from 'lucide-react'
import { api } from '../api.js'

export default function FeedbackModal({ open, onClose }) {
  const [category, setCategory] = useState('suggestion')
  const [rating, setRating] = useState(5)
  const [message, setMessage] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState('')

  if (!open) return null

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    setSubmitting(true)
    try {
      await api.feedback({ category, rating, message })
      setDone(true)
      setMessage('')
      setTimeout(() => {
        setDone(false)
        onClose()
      }, 1200)
    } catch (err) {
      setError(err.message || 'Could not submit feedback.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl bg-slate-900 border border-slate-700/80 shadow-2xl overflow-hidden">
        <div className="p-4 border-b border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-bold text-white">Send Feedback</h3>
          <button onClick={onClose} className="text-slate-400 hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        {done ? (
          <div className="p-8 text-center space-y-2">
            <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto" />
            <p className="text-sm font-semibold text-white">Thanks for your feedback!</p>
          </div>
        ) : (
          <form onSubmit={submit} className="p-4 space-y-3">
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'suggestion', label: 'Suggestion' },
                { id: 'bug', label: 'Bug Report' },
                { id: 'praise', label: 'Praise' },
              ].map((c) => (
                <button
                  type="button"
                  key={c.id}
                  onClick={() => setCategory(c.id)}
                  className={`py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                    category === c.id
                      ? 'bg-indigo-500/20 text-indigo-200 border-indigo-400/50'
                      : 'bg-slate-950 text-slate-400 border-slate-800'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-xs text-slate-400 mr-1">Rating:</span>
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  type="button"
                  key={n}
                  onClick={() => setRating(n)}
                  className="p-1 cursor-pointer"
                >
                  <Star className={`w-4 h-4 ${n <= rating ? 'text-amber-400 fill-amber-400' : 'text-slate-600'}`} />
                </button>
              ))}
            </div>

            <textarea
              required
              minLength={3}
              rows={4}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Tell us what's working well or what to improve..."
              className="w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-xs text-white outline-none focus:border-indigo-400"
            />
            {error && <p className="text-xs text-rose-300">{error}</p>}

            <div className="flex justify-end gap-2">
              <button type="button" onClick={onClose} className="px-3 py-1.5 rounded-lg bg-slate-800 text-xs text-slate-300 cursor-pointer">
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-xs font-semibold text-white cursor-pointer"
              >
                {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                Submit
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
