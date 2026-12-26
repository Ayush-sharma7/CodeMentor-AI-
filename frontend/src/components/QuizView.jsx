import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  Trophy,
  CheckCircle2,
  XCircle,
  Sparkles,
  RotateCcw,
  Loader2,
  AlertTriangle,
} from 'lucide-react'
import { api } from '../api.js'
import { ListSkeleton } from './Skeleton.jsx'
import { useToast } from './ToastContext.jsx'

const LEVELS = ['Beginner', 'Intermediate', 'Advanced']
const TOPICS = [
  'Mixed',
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

export default function QuizView({ recommendedDifficulty, initialTopic, quizHistory, onRefreshDashboard }) {
  const toast = useToast()
  const [difficulty, setDifficulty] = useState(recommendedDifficulty || 'Beginner')
  const [topic, setTopic] = useState(initialTopic || 'Mixed')
  const [count, setCount] = useState(5)
  const [userPickedDifficulty, setUserPickedDifficulty] = useState(false)
  const [questions, setQuestions] = useState([])
  const [quizToken, setQuizToken] = useState('')
  const [answers, setAnswers] = useState({})
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [aiUnavailable, setAiUnavailable] = useState(false)
  const [aiError, setAiError] = useState('')
  const lastKeyRef = useRef('')
  const genReqRef = useRef(0)
  const genAbortRef = useRef(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      genAbortRef.current?.abort()
    }
  }, [])

  useEffect(() => {
    if (recommendedDifficulty && !userPickedDifficulty && recommendedDifficulty !== difficulty) {
      setDifficulty(recommendedDifficulty)
    }
  }, [recommendedDifficulty, userPickedDifficulty, difficulty])

  useEffect(() => {
    if (initialTopic) setTopic(initialTopic)
  }, [initialTopic])

  const cancelQuizGeneration = () => {
    genReqRef.current += 1
    genAbortRef.current?.abort()
    setLoading(false)
    toast.info('Quiz generation cancelled.')
  }

  const generateQuiz = useCallback(async (t, lvl, n) => {
    const reqId = ++genReqRef.current
    genAbortRef.current?.abort()
    const ac = new AbortController()
    genAbortRef.current = ac

    setLoading(true)
    setError('')
    setResult(null)
    setAnswers({})
    try {
      const res = await api.generateQuiz({ topic: t, difficulty: lvl, count: n }, { signal: ac.signal })
      if (!mountedRef.current || reqId !== genReqRef.current || ac.signal.aborted) return
      setQuestions(Array.isArray(res?.questions) ? res.questions : [])
      setQuizToken(res?.quiz_token || '')
      setAiUnavailable(!!res?.ai_unavailable)
      setAiError(res?.ai_error || '')
    } catch (err) {
      if (err?.name === 'AbortError' || !mountedRef.current || reqId !== genReqRef.current) return
      setError(err?.message || 'Could not generate quiz. Please try again.')
    } finally {
      if (mountedRef.current && reqId === genReqRef.current) {
        setLoading(false)
      }
    }
  }, [])

  useEffect(() => {
    const key = `${topic}|${difficulty}|${count}`
    if (lastKeyRef.current === key) return
    lastKeyRef.current = key
    generateQuiz(topic, difficulty, count)
  }, [difficulty, topic, count, generateQuiz])

  const handleSubmit = async () => {
    if (submitting || questions.length === 0) return
    setError('')
    setSubmitting(true)
    const payload = {
      topic,
      difficulty,
      quiz_token: quizToken || undefined,
      answers: questions.map((q) => ({
        id: q.id,
        selected_index: answers[q.id] ?? -1,
      })),
    }
    try {
      const res = await api.submitQuiz(payload)
      if (!mountedRef.current) return
      setResult(res)
      toast.success(`Quiz graded: ${res.score}/${res.total_questions} (${res.accuracy}%).`)
      onRefreshDashboard?.()
    } catch (err) {
      if (!mountedRef.current) return
      const msg = err?.message || 'Could not submit quiz. Please sign in to save and grade results.'
      setError(msg)
      toast.error(msg)
    } finally {
      if (mountedRef.current) setSubmitting(false)
    }
  }

  const answeredCount = Object.keys(answers).length

  return (
    <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
      <div className="xl:col-span-2 space-y-4 min-w-0">
        {/* Quiz Generator Controls */}
        <div className="glass-card rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div role="group" aria-label="Quiz difficulty" className="flex flex-wrap items-center gap-2">
              {LEVELS.map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  aria-pressed={difficulty === lvl}
                  onClick={() => {
                    setUserPickedDifficulty(true)
                    setDifficulty(lvl)
                  }}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                    difficulty === lvl
                      ? 'bg-indigo-500 text-white border-indigo-400'
                      : 'bg-slate-900 text-slate-300 border-slate-700 hover:bg-slate-800'
                  }`}
                >
                  {lvl}
                  {recommendedDifficulty === lvl && (
                    <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-cyan-400/20 text-cyan-200">
                      Adaptive
                    </span>
                  )}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              {loading && (
                <button
                  type="button"
                  onClick={cancelQuizGeneration}
                  className="text-xs px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 border border-rose-500/35 cursor-pointer"
                >
                  Cancel
                </button>
              )}
              <button
                type="button"
                onClick={() => generateQuiz(topic, difficulty, count)}
                disabled={loading}
                className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-60 text-slate-200 border border-slate-700 cursor-pointer"
              >
                {loading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                New Quiz
              </button>
            </div>
          </div>

          {aiUnavailable && (
            <div
              title={aiError || 'Live AI model was unavailable; showing curated quiz bank.'}
              className="inline-flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-full bg-rose-500/15 border border-rose-500/35 text-rose-200 font-medium"
            >
              <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
              AI unavailable — showing curated quiz bank
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-800">
            <label htmlFor="quiz-topic-select" className="text-[11px] text-slate-400 flex items-center gap-2">
              Topic:
              <select
                id="quiz-topic-select"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1 text-xs text-slate-100 outline-none focus:border-indigo-400"
              >
                {TOPICS.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
            <label htmlFor="quiz-count-select" className="text-[11px] text-slate-400 flex items-center gap-2">
              Questions:
              <select
                id="quiz-count-select"
                value={count}
                onChange={(e) => setCount(Number(e.target.value))}
                className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1 text-xs text-slate-100 outline-none focus:border-indigo-400"
              >
                {[3, 5, 8].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {error && (
          <div role="alert" className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-200">
            {error}
          </div>
        )}

        {result && (
          <div role="status" className="glass-card rounded-2xl p-5 border-emerald-500/30 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="p-3 rounded-xl bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 shrink-0">
                <Trophy className="w-6 h-6" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-white">
                  You scored {result.score} / {result.total_questions} ({result.accuracy}%)
                </h3>
                <p className="text-xs text-slate-300">
                  Topic mastery &amp; adaptive recommendations updated from your quiz result.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => generateQuiz(topic, difficulty, count)}
              className="px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-xs font-semibold text-white cursor-pointer"
            >
              Generate Again
            </button>
          </div>
        )}

        {/* Questions */}
        {loading ? (
          <div className="glass-card rounded-2xl p-5">
            <ListSkeleton rows={3} />
          </div>
        ) : (
          <div className="space-y-4">
            {questions.map((q, idx) => {
              const graded = result?.results?.find((r) => r.id === q.id)
              return (
                <fieldset key={q.id} className="glass-card rounded-2xl p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-indigo-300">
                      Question {idx + 1} • {q.topic}
                    </span>
                    {graded && (
                      <span
                        className={`inline-flex items-center gap-1 text-xs font-medium ${
                          graded.is_correct ? 'text-emerald-300' : 'text-rose-300'
                        }`}
                      >
                        {graded.is_correct ? (
                          <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                        ) : (
                          <XCircle className="w-4 h-4" aria-hidden="true" />
                        )}
                        {graded.is_correct ? 'Correct' : 'Incorrect'}
                      </span>
                    )}
                  </div>
                  <legend className="text-sm font-medium text-white w-full leading-relaxed">{q.question}</legend>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {(q.options || []).map((opt, optIdx) => {
                      const selected = answers[q.id] === optIdx
                      let style = 'bg-slate-900/80 border-slate-700/80 text-slate-200 hover:bg-slate-800'
                      if (graded) {
                        if (optIdx === graded.correct_index) {
                          style = 'bg-emerald-500/15 border-emerald-400/60 text-emerald-200'
                        } else if (selected && !graded.is_correct) {
                          style = 'bg-rose-500/15 border-rose-400/60 text-rose-200'
                        } else {
                          style = 'bg-slate-900/40 border-slate-800 text-slate-400'
                        }
                      } else if (selected) {
                        style = 'bg-indigo-500/20 border-indigo-400/70 text-indigo-100'
                      }
                      return (
                        <button
                          key={optIdx}
                          type="button"
                          aria-pressed={selected}
                          disabled={!!result}
                          onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: optIdx }))}
                          className={`text-left p-3 rounded-xl border text-xs transition cursor-pointer disabled:cursor-default ${style}`}
                        >
                          <span className="font-semibold mr-1.5">{String.fromCharCode(65 + optIdx)}.</span>
                          {opt}
                        </button>
                      )
                    })}
                  </div>
                  {graded && (
                    <div className="p-3 rounded-xl bg-slate-900/90 border border-slate-800 text-xs text-slate-300 leading-relaxed">
                      <strong className="text-cyan-300">Explanation: </strong>
                      {graded.explanation}
                    </div>
                  )}
                </fieldset>
              )
            })}

            {!result && questions.length > 0 && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={submitting || answeredCount < questions.length}
                  aria-busy={submitting}
                  className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
                >
                  {submitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Sparkles className="w-4 h-4" aria-hidden="true" />
                  )}
                  {submitting ? 'Grading...' : `Submit Quiz (${answeredCount}/${questions.length} answered)`}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Right Sidebar: Quiz History */}
      <div className="glass-card rounded-2xl p-5 h-fit space-y-3 min-w-0">
        <h3 className="text-sm font-semibold text-white">Recent Quiz Results</h3>
        <div className="space-y-2">
          {(quizHistory || []).length === 0 ? (
            <p className="text-xs text-slate-400">Complete a quiz to track your progress!</p>
          ) : (
            quizHistory.map((q) => (
              <div
                key={q.id}
                className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-medium text-slate-100 truncate">{q.topic}</div>
                  <div className="text-[11px] text-slate-400">{q.difficulty}</div>
                </div>
                <div className="text-right shrink-0 tabular-nums">
                  <div
                    className={`font-bold ${
                      q.accuracy >= 80 ? 'text-emerald-300' : q.accuracy >= 60 ? 'text-indigo-300' : 'text-amber-300'
                    }`}
                  >
                    {q.accuracy}%
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {q.score}/{q.total_questions}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
