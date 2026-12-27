import React, { useCallback, useEffect, useRef, useState } from 'react'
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
import { formatTimer } from '../utils.js'
import { applyInterviewEvaluation, interviewStatus, mergeInterviewHistory } from '../interviewHistory.js'
import { useToast } from './ToastContext.jsx'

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
  const toast = useToast()
  const [topic, setTopic] = useState('Arrays')
  const [difficulty, setDifficulty] = useState('Beginner')
  const [interviewMode, setInterviewMode] = useState('technical')
  const [session, setSession] = useState(null)
  const [showHint, setShowHint] = useState(false)
  const [answer, setAnswer] = useState('')
  const [evaluation, setEvaluation] = useState(null)
  const [history, setHistory] = useState([])
  const [historyHasMore, setHistoryHasMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [retryingId, setRetryingId] = useState(null)
  const [loading, setLoading] = useState(false)
  const [evaluating, setEvaluating] = useState(false)
  const [error, setError] = useState('')
  const [startAiUnavailable, setStartAiUnavailable] = useState(false)
  const [startAiError, setStartAiError] = useState('')
  const [evalAiUnavailable, setEvalAiUnavailable] = useState(false)
  const [evalAiError, setEvalAiError] = useState('')
  const [seconds, setSeconds] = useState(0)
  const mountedRef = useRef(true)
  const historyRevision = useRef(0)

  const loadHistory = useCallback(() => {
    const revision = ++historyRevision.current
    api
      .interview
      .history()
      .then((r) => {
        if (mountedRef.current && revision === historyRevision.current) {
          const rows = Array.isArray(r?.history) ? r.history : []
          setHistory((current) => mergeInterviewHistory(current, rows))
          setHistoryHasMore(rows.length === 12)
        }
      })
      .catch(() => {
        // guest users may not have history
      })
  }, [])

  const loadMoreHistory = async () => {
    if (loadingMore) return
    const revision = historyRevision.current
    setLoadingMore(true)
    try {
      const res = await api.interview.history(12, { offset: history.length })
      if (!mountedRef.current || revision !== historyRevision.current) return
      const rows = Array.isArray(res?.history) ? res.history : []
      setHistory((current) => mergeInterviewHistory(current, rows, true))
      setHistoryHasMore(rows.length === 12)
    } catch (err) {
      if (mountedRef.current) toast.error(err?.message || 'Could not load more interviews.')
    } finally {
      if (mountedRef.current) setLoadingMore(false)
    }
  }

  const retryHistoryScore = async (id) => {
    if (retryingId) return
    setRetryingId(id)
    try {
      const res = await api.interview.retry(id)
      if (!mountedRef.current) return
      historyRevision.current += 1
      setHistory((current) => current.map((row) => row.id === id ? { ...row, ...res } : row))
      if (res.score === null || res.score === undefined) {
        toast.error('Grading is still unavailable. You can retry later.')
      } else {
        toast.success(`Answer evaluated: ${res.score}/100.`)
        onRefreshDashboard?.()
      }
    } catch (err) {
      if (mountedRef.current) toast.error(err?.message || 'Could not retry this interview.')
    } finally {
      if (mountedRef.current) setRetryingId(null)
    }
  }

  useEffect(() => {
    mountedRef.current = true
    loadHistory()
    return () => {
      mountedRef.current = false
      historyRevision.current += 1
    }
  }, [loadHistory])

  useEffect(() => {
    if (!session || evaluation) return undefined
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000)
    return () => clearInterval(timer)
  }, [session, evaluation])

  const startQuestion = async () => {
    if (loading) return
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
      const res = await api.interview.start({ topic, difficulty, interview_mode: interviewMode })
      if (!mountedRef.current) return
      setSession(res.session)
      setStartAiUnavailable(!!res.ai_unavailable)
      setStartAiError(res.ai_error || '')
    } catch (err) {
      if (!mountedRef.current) return
      const msg = err?.message || 'Sign in to start a mock interview session.'
      setError(msg)
      toast.error(msg)
    } finally {
      if (mountedRef.current) setLoading(false)
    }
  }

  const submitAnswer = async () => {
    if (!session || !answer.trim() || evaluating) return
    setEvaluating(true)
    setError('')
    try {
      const res = await api.interview.evaluate({ session_id: session.id, answer: answer.trim() })
      if (!mountedRef.current) return
      historyRevision.current += 1
      setHistory((current) => applyInterviewEvaluation(current, res, session))
      setEvaluation(res)
      setEvalAiUnavailable(!!res.ai_unavailable)
      setEvalAiError(res.ai_error || '')
      if (res.score === null || res.score === undefined) {
        toast.error('Answer saved without a score. You can retry evaluation.')
      } else {
        toast.success(`Answer evaluated: ${res.score}/100.`)
      }
      loadHistory()
      onRefreshDashboard?.()
    } catch (err) {
      if (!mountedRef.current) return
      const msg = err?.message || 'Could not evaluate answer. Please sign in and retry.'
      setError(msg)
      toast.error(msg)
    } finally {
      if (mountedRef.current) setEvaluating(false)
    }
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
      <div className="xl:col-span-2 space-y-4 min-w-0">
        {/* Controls */}
        <div className="glass-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div role="group" aria-label="Interview mode" className="inline-flex rounded-xl p-0.5 bg-slate-900 border border-slate-700">
              {[{ id: 'technical', label: 'Technical' }, { id: 'hr', label: 'HR' }, { id: 'mixed', label: 'Mixed' }].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={interviewMode === m.id}
                  onClick={() => setInterviewMode(m.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                    interviewMode === m.id ? 'bg-cyan-500/25 text-cyan-200' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            {interviewMode !== 'hr' && (
              <>
                <label htmlFor="interview-topic-select" className="sr-only">
                  Interview topic
                </label>
                <select
                  id="interview-topic-select"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  className="bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-100 outline-none focus:border-indigo-400"
                >
                  {TOPICS.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </>
            )}
            <div role="group" aria-label="Interview difficulty" className="inline-flex rounded-xl p-0.5 bg-slate-900 border border-slate-700">
              {['Beginner', 'Intermediate', 'Advanced'].map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  aria-pressed={difficulty === lvl}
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
            type="button"
            onClick={startQuestion}
            disabled={loading}
            aria-busy={loading}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <Briefcase className="w-4 h-4" aria-hidden="true" />
            )}
            {session ? 'Next Question' : 'Start Interview'}
          </button>
        </div>

        {error && (
          <div role="alert" className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-200">
            {error}
          </div>
        )}

        {!session ? (
          <div className="glass-card rounded-2xl p-8 sm:p-12 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center mx-auto">
              <Briefcase className="w-6 h-6 text-indigo-300" aria-hidden="true" />
            </div>
            <h3 className="text-base font-bold text-white">Python Technical Interview Simulator</h3>
            <p className="text-xs text-slate-400 max-w-md mx-auto leading-relaxed">
              Practice one interview question at a time. Explain your logic and Big-O complexity, then get instant structured feedback with strengths, mistakes, and a model answer.
            </p>
            <button
              type="button"
              onClick={startQuestion}
              disabled={loading}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
            >
              Ask My First Question <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        ) : (
          <div className="glass-card rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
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
                    <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                    AI unavailable
                  </span>
                )}
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-mono text-slate-400 tabular-nums">
                <Clock className="w-3.5 h-3.5" aria-hidden="true" /> {formatTimer(seconds)}
              </span>
            </div>

            <div className="p-4 rounded-xl bg-slate-900 border border-slate-800">
              <p className="text-sm font-semibold text-white leading-relaxed">{session.question}</p>
            </div>

            {session.hint && (
              <div>
                <button
                  type="button"
                  aria-expanded={showHint}
                  onClick={() => setShowHint((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs text-amber-300 hover:text-amber-200 cursor-pointer"
                >
                  <Lightbulb className="w-3.5 h-3.5" aria-hidden="true" />
                  {showHint ? 'Hide Hint' : 'Need a hint?'}
                </button>
                {showHint && (
                  <p className="mt-2 p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-200 leading-relaxed">
                    {session.hint}
                  </p>
                )}
              </div>
            )}

            <div className="space-y-2">
              <label htmlFor="interview-answer" className="text-xs font-medium text-slate-300 block">
                Your Answer (explain approach, data structures, edge cases &amp; Big-O):
              </label>
              <textarea
                id="interview-answer"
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
                  type="button"
                  onClick={submitAnswer}
                  disabled={evaluating || !answer.trim()}
                  aria-busy={evaluating}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-semibold cursor-pointer"
                >
                  {evaluating ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Send className="w-4 h-4" aria-hidden="true" />
                  )}
                  {evaluating ? 'Evaluating...' : 'Evaluate My Answer'}
                </button>
              </div>
            )}

            {evaluation && (
              <div className="pt-3 border-t border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 p-4 rounded-xl bg-slate-900 border border-slate-700">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-xs text-slate-400 uppercase tracking-wider">Evaluation Verdict</p>
                      {evalAiUnavailable && (
                        <span
                          title={evalAiError || 'Live AI model was unavailable; graded with offline rubric fallback.'}
                          className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/35 text-rose-200 font-medium"
                        >
                          <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                          AI unavailable
                        </span>
                      )}
                    </div>
                    <p className="text-lg font-bold text-white mt-0.5">{evaluation.verdict}</p>
                  </div>
                  <div className="text-right tabular-nums">
                    <span
                      className={`text-2xl font-bold ${
                        evaluation.score >= 75
                          ? 'text-emerald-300'
                          : evaluation.score >= 48
                          ? 'text-indigo-300'
                          : 'text-amber-300'
                      }`}
                    >
                      {evaluation.score === null || evaluation.score === undefined ? 'Unscored' : `${evaluation.score}/100`}
                    </span>
                  </div>
                </div>

                {evaluation.feedback?.scoring_method === 'unscored' && evaluation.ai_unavailable && (
                  <button
                    type="button"
                    onClick={submitAnswer}
                    disabled={evaluating}
                    className="px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-60 text-white text-xs font-semibold"
                  >
                    {evaluating ? 'Evaluating...' : 'Retry Evaluation'}
                  </button>
                )}

                {evaluation.feedback?.criteria?.length > 0 && (
                  <div className="p-3 rounded-xl bg-slate-900 border border-slate-700 text-xs space-y-2">
                    <p className="font-semibold text-indigo-300">Scoring criteria</p>
                    <p className="text-slate-400">Each criterion is rated 0 (missing), 1 (partial), or 2 (correct). The score is the percentage of available points.</p>
                    {evaluation.feedback.criteria.map((c, i) => (
                      <div key={i} className="text-slate-200">
                        <span className="font-medium">{c.rating}/2</span> · {c.criterion}
                        {c.evidence && <p className="text-slate-400 mt-0.5">“{c.evidence}”</p>}
                        {c.missing_elements?.length > 0 && (
                          <p className="text-amber-300 mt-0.5">Missing for full credit: {c.missing_elements.join(', ')}</p>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {evaluation.feedback?.rubric && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    {[
                      { label: 'Correctness', val: evaluation.feedback.rubric.technical_correctness },
                      { label: 'Approach', val: evaluation.feedback.rubric.problem_solving_approach },
                      { label: 'Clarity', val: evaluation.feedback.rubric.explanation_clarity },
                      { label: 'Complexity', val: evaluation.feedback.rubric.complexity_analysis },
                    ]
                      .filter((r) => r.val !== null && r.val !== undefined)
                      .map((r) => (
                        <div key={r.label} className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 text-center">
                          <div className="text-[10px] uppercase tracking-wider text-slate-400">{r.label}</div>
                          <div className="text-sm font-bold text-indigo-300 tabular-nums mt-0.5">{r.val}%</div>
                        </div>
                      ))}
                  </div>
                )}

                {evaluation.feedback?.strengths?.length > 0 && (
                  <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs space-y-1">
                    <p className="font-semibold text-emerald-300 flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" /> Strengths
                    </p>
                    {evaluation.feedback.strengths.map((s, i) => (
                      <p key={i} className="text-slate-200">• {s}</p>
                    ))}
                  </div>
                )}

                {evaluation.feedback?.mistakes?.length > 0 && (
                  <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs space-y-1">
                    <p className="font-semibold text-amber-300 flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" /> Gaps / Mistakes
                    </p>
                    {evaluation.feedback.mistakes.map((m, i) => (
                      <p key={i} className="text-slate-200">• {m}</p>
                    ))}
                  </div>
                )}

                {evaluation.feedback?.improvements?.length > 0 && (
                  <div className="p-3 rounded-xl bg-indigo-500/10 border border-indigo-500/25 text-xs space-y-1">
                    <p className="font-semibold text-indigo-300 flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5" aria-hidden="true" /> How to Improve
                    </p>
                    {evaluation.feedback.improvements.map((imp, i) => (
                      <p key={i} className="text-slate-200">• {imp}</p>
                    ))}
                  </div>
                )}

                {evaluation.feedback?.sample_solution && (
                  <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 text-xs">
                    <p className="font-semibold text-cyan-300 mb-1">Model Answer</p>
                    <p className="text-slate-200 leading-relaxed whitespace-pre-wrap">
                      {evaluation.feedback.sample_solution}
                    </p>
                  </div>
                )}

                <p className="text-[11px] text-slate-400 italic">
                  Note: Mock interview scores and feedback are automated practice aids, not an authoritative assessment of your engineering ability.
                </p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* History */}
      <div className="glass-card rounded-2xl p-5 h-fit space-y-3 min-w-0">
        <h3 className="text-sm font-semibold text-white">Interview History</h3>
        <div className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
          {history.length === 0 ? (
            <p className="text-xs text-slate-400">No mock interviews yet. Click Start Interview!</p>
          ) : (
            history.map((h) => (
              <div key={h.id} className="p-3 rounded-xl bg-slate-900 border border-slate-800 text-xs space-y-1">
                <div className="flex justify-between items-center gap-2">
                  <span className="font-medium text-indigo-300 truncate">{h.topic}</span>
                  <span className="font-bold text-slate-200 shrink-0 tabular-nums">
                    {interviewStatus(h) === 'scored' ? `${h.score}/100` : interviewStatus(h) === 'unscored' ? 'Unscored' : 'Pending'}
                  </span>
                </div>
                <p className="text-slate-400 line-clamp-2">{h.question}</p>
                {interviewStatus(h) === 'unscored' && (
                  <button
                    type="button"
                    onClick={() => retryHistoryScore(h.id)}
                    disabled={!!retryingId}
                    className="text-indigo-300 hover:text-indigo-200 disabled:opacity-60 font-semibold"
                  >
                    {retryingId === h.id ? 'Retrying...' : 'Retry saved answer'}
                  </button>
                )}
              </div>
            ))
          )}
          {historyHasMore && (
            <button type="button" onClick={loadMoreHistory} disabled={loadingMore}
              className="text-indigo-300 hover:text-indigo-200 disabled:opacity-60 font-semibold">
              {loadingMore ? 'Loading...' : 'Load more'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
