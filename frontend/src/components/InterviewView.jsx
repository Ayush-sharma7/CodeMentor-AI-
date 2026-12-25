import React, { useEffect, useState } from 'react'
import {
  Briefcase,
  Lightbulb,
  Send,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  Clock,
  ArrowRight,
} from 'lucide-react'
import { api } from '../api.js'

const TOPICS = [
  'Arrays',
  'Strings',
  'Searching',
  'Sorting',
  'Recursion',
  'Linked Lists',
  'Stacks',
  'Queues',
  'Trees',
  'Graphs',
  'Dynamic Programming',
]

export default function InterviewView({ onRefreshDashboard }) {
  const [topic, setTopic] = useState('Arrays')
  const [difficulty, setDifficulty] = useState('Beginner')
  const [session, setSession] = useState(null)
  const [showHint, setShowHint] = useState(false)
  const [answer, setAnswer] = useState('')
  const [evaluation, setEvaluation] = useState(null)
  const [history, setHistory] = useState([])
  const [loading, setLoading] = useState(false)
  const [evaluating, setEvaluating] = useState(false)
  const [error, setError] = useState('')
  const [startAiUnavailable, setStartAiUnavailable] = useState(false)
  const [startAiError, setStartAiError] = useState('')
  const [evalAiUnavailable, setEvalAiUnavailable] = useState(false)
  const [evalAiError, setEvalAiError] = useState('')
  const [seconds, setSeconds] = useState(0)

  const loadHistory = () => {
    api.interview.history().then((r) => setHistory(r.history || [])).catch(() => {})
  }

  useEffect(() => {
    loadHistory()
  }, [])

  useEffect(() => {
    if (!session || evaluation) return
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000)
    return () => clearInterval(timer)
  }, [session, evaluation])

  const startQuestion = async () => {
    setLoading(true)
    setError('')
    setEvaluation(null)
    setAnswer('')
    setShowHint(false)
    setSeconds(0)
    setStartAiUnavailable(false)
    setStartAiError('')
    setEvalAiUnavailable(false)
    setEvalAiError('')
    try {
      const res = await api.interview.start({ topic, difficulty })
      setSession(res.session)
      setStartAiUnavailable(!!res.ai_unavailable)
      setStartAiError(res.ai_error || '')
    } catch (err) {
      setError(err?.message || 'Sign in to start a mock interview session.')
    } finally {
      setLoading(false)
    }
  }

  const submitAnswer = async () => {
    if (!session || !answer.trim()) return
    setEvaluating(true)
    setError('')
    try {
      const res = await api.interview.evaluate({ session_id: session.id, answer })
      setEvaluation(res)
      setEvalAiUnavailable(!!res.ai_unavailable)
      setEvalAiError(res.ai_error || '')
      loadHistory()
      onRefreshDashboard?.()
    } catch (err) {
      setError(err?.message || 'Could not evaluate answer. Please sign in and retry.')
    } finally {
      setEvaluating(false)
    }
  }

  const fmtTime = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`

  return (
    <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
      <div className="xl:col-span-2 space-y-4">
        {/* Controls */}
        <div className="glass-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              className="bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-100 outline-none"
            >
              {TOPICS.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
            <div className="inline-flex rounded-xl p-0.5 bg-slate-900 border border-slate-700">
              {['Beginner', 'Intermediate', 'Advanced'].map((lvl) => (
                <button
                  key={lvl}
                  onClick={() => setDifficulty(lvl)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                    difficulty === lvl ? 'bg-indigo-500 text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {lvl}
                </button>
              ))}
            </div>
          </div>

          <button
            onClick={startQuestion}
            disabled={loading}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Briefcase className="w-4 h-4" />}
            {session ? 'Next Question' : 'Start Interview'}
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-200">
            {error}
          </div>
        )}

        {!session ? (
          <div className="glass-card rounded-2xl p-12 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center mx-auto">
              <Briefcase className="w-6 h-6 text-indigo-300" />
            </div>
            <h3 className="text-base font-bold text-white">Python Technical Interview Simulator</h3>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              Practice one interview question at a time. Explain your logic and Big-O complexity, then get instant structured feedback with strengths, mistakes, and a model answer.
            </p>
            <button
              onClick={startQuestion}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold cursor-pointer"
            >
              Ask My First Question <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <div className="glass-card rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs px-2.5 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                  {session.topic}
                </span>
                <span className="text-xs px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
                  {session.difficulty}
                </span>
                {startAiUnavailable && (
                  <span
                    title={startAiError || 'Live AI model was unavailable; showing curated interview question.'}
                    className="inline-flex items-center gap-1 text-[11px] px-2.5 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/35 text-rose-200 font-medium"
                  >
                    <AlertTriangle className="w-3 h-3" />
                    AI unavailable
                  </span>
                )}
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-mono text-slate-400">
                <Clock className="w-3.5 h-3.5" /> {fmtTime(seconds)}
              </span>
            </div>

            <div className="p-4 rounded-xl bg-slate-900 border border-slate-800">
              <p className="text-sm font-semibold text-white leading-relaxed">{session.question}</p>
            </div>

            {session.hint && (
              <div>
                <button
                  onClick={() => setShowHint((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs text-amber-300 hover:text-amber-200 cursor-pointer"
                >
                  <Lightbulb className="w-3.5 h-3.5" />
                  {showHint ? 'Hide Hint' : 'Need a hint?'}
                </button>
                {showHint && (
                  <p className="mt-2 p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-200">
                    {session.hint}
                  </p>
                )}
              </div>
            )}

            <div className="space-y-2">
              <label className="text-xs font-medium text-slate-300">
                Your Answer (explain approach, data structures, edge cases & Big-O):
              </label>
              <textarea
                rows={6}
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                disabled={!!evaluation}
                placeholder="Type your interview answer or pseudocode here..."
                className="w-full bg-slate-900 border border-slate-700 rounded-xl p-3 text-sm text-slate-100 outline-none focus:border-indigo-400 disabled:opacity-70"
              />
            </div>

            {!evaluation && (
              <div className="flex justify-end">
                <button
                  onClick={submitAnswer}
                  disabled={evaluating || !answer.trim()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-semibold cursor-pointer"
                >
                  {evaluating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  Evaluate My Answer
                </button>
              </div>
            )}

            {evaluation && (
              <div className="pt-3 border-t border-slate-800 space-y-3">
                <div className="flex items-center justify-between p-4 rounded-xl bg-slate-900 border border-slate-700">
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="text-xs text-slate-400 uppercase tracking-wider">Evaluation Verdict</p>
                      {evalAiUnavailable && (
                        <span
                          title={evalAiError || 'Live AI model was unavailable; graded with offline rubric fallback.'}
                          className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/35 text-rose-200 font-medium"
                        >
                          <AlertTriangle className="w-3 h-3" />
                          AI unavailable
                        </span>
                      )}
                    </div>
                    <p className="text-lg font-bold text-white mt-0.5">{evaluation.verdict}</p>
                  </div>
                  <div className="text-right">
                    <span
                      className={`text-2xl font-bold ${
                        evaluation.score >= 75
                          ? 'text-emerald-300'
                          : evaluation.score >= 48
                          ? 'text-indigo-300'
                          : 'text-amber-300'
                      }`}
                    >
                      {evaluation.score}/100
                    </span>
                  </div>
                </div>

                {evaluation.feedback?.strengths?.length > 0 && (
                  <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs space-y-1">
                    <p className="font-semibold text-emerald-300 flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Strengths
                    </p>
                    {evaluation.feedback.strengths.map((s, i) => (
                      <p key={i} className="text-slate-200">• {s}</p>
                    ))}
                  </div>
                )}

                {evaluation.feedback?.mistakes?.length > 0 && (
                  <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs space-y-1">
                    <p className="font-semibold text-amber-300 flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5" /> Gaps / Mistakes
                    </p>
                    {evaluation.feedback.mistakes.map((m, i) => (
                      <p key={i} className="text-slate-200">• {m}</p>
                    ))}
                  </div>
                )}

                {evaluation.feedback?.improvements?.length > 0 && (
                  <div className="p-3 rounded-xl bg-indigo-500/10 border border-indigo-500/25 text-xs space-y-1">
                    <p className="font-semibold text-indigo-300 flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5" /> How to Improve
                    </p>
                    {evaluation.feedback.improvements.map((imp, i) => (
                      <p key={i} className="text-slate-200">• {imp}</p>
                    ))}
                  </div>
                )}

                {evaluation.feedback?.sample_solution && (
                  <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 text-xs">
                    <p className="font-semibold text-cyan-300 mb-1">Model Answer</p>
                    <p className="text-slate-200 leading-relaxed">{evaluation.feedback.sample_solution}</p>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* History */}
      <div className="glass-card rounded-2xl p-5 h-fit space-y-3">
        <h3 className="text-sm font-semibold text-white">Interview History</h3>
        <div className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
          {history.length === 0 ? (
            <p className="text-xs text-slate-400">No mock interviews yet. Click Start Interview!</p>
          ) : (
            history.map((h) => (
              <div key={h.id} className="p-3 rounded-xl bg-slate-900 border border-slate-800 text-xs space-y-1">
                <div className="flex justify-between items-center">
                  <span className="font-medium text-indigo-300">{h.topic}</span>
                  <span className="font-bold text-slate-200">
                    {h.score !== null && h.score !== undefined ? `${h.score}/100` : 'Pending'}
                  </span>
                </div>
                <p className="text-slate-400 line-clamp-2">{h.question}</p>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
