import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Trophy,
  CheckCircle2,
  XCircle,
  Sparkles,
  RotateCcw,
  Loader2,
  AlertTriangle,
  Clock,
  Play,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react'
import { api } from '../api.js'
import { formatTimer } from '../utils.js'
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
const QUESTION_TYPES = [
  { id: 'mixed', label: 'Mixed Styles' },
  { id: 'mcq', label: 'Multiple Choice' },
  { id: 'predict_output', label: 'Predict Output' },
  { id: 'find_bug', label: 'Find the Bug' },
  { id: 'complexity', label: 'Time Complexity' },
  { id: 'conceptual', label: 'Conceptual' },
]
const TIME_LIMITS = [
  { value: 0, label: 'No Timer' },
  { value: 300, label: '5 min' },
  { value: 600, label: '10 min' },
  { value: 900, label: '15 min' },
]

export default function QuizView({ recommendedDifficulty, initialTopic, quizHistory, onRefreshDashboard }) {
  const toast = useToast()
  const [difficulty, setDifficulty] = useState(recommendedDifficulty || 'Beginner')
  const [topic, setTopic] = useState(initialTopic || 'Mixed')
  const [count, setCount] = useState(5)
  const [questionType, setQuestionType] = useState('mixed')
  const [timeLimitSec, setTimeLimitSec] = useState(0)
  const [remainingSec, setRemainingSec] = useState(0)
  const [userPickedDifficulty, setUserPickedDifficulty] = useState(false)

  const [questions, setQuestions] = useState([])
  const [quizToken, setQuizToken] = useState('')
  const [answers, setAnswers] = useState({})
  const [activeConfig, setActiveConfig] = useState(null)
  const [currentIdx, setCurrentIdx] = useState(0)
  const [viewMode, setViewMode] = useState('all') // 'all' | 'step'
  const [confirmEndOpen, setConfirmEndOpen] = useState(false)
  const [retryingWrong, setRetryingWrong] = useState(false)
  const [retryKeyMap, setRetryKeyMap] = useState(null)

  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [aiUnavailable, setAiUnavailable] = useState(false)
  const [aiError, setAiError] = useState('')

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

  // Countdown timer for timed quizzes (stops on submit or reset)
  useEffect(() => {
    if (!timeLimitSec || questions.length === 0 || result || remainingSec <= 0) return undefined
    const id = setInterval(() => {
      setRemainingSec((prev) => {
        if (prev <= 1) {
          clearInterval(id)
          toast.warning('Time is up! Review your answers and click Submit Quiz.')
          return 0
        }
        return prev - 1
      })
    }, 1000)
    return () => clearInterval(id)
  }, [timeLimitSec, questions.length, result, remainingSec, toast])

  const cancelQuizGeneration = () => {
    genReqRef.current += 1
    genAbortRef.current?.abort()
    setLoading(false)
    toast.info('Quiz generation cancelled.')
  }

  // Explicit user-triggered quiz generation ONLY (changing filters never auto-calls API)
  const generateQuiz = useCallback(async () => {
    const reqId = ++genReqRef.current
    genAbortRef.current?.abort()
    const ac = new AbortController()
    genAbortRef.current = ac

    setLoading(true)
    setError('')
    setResult(null)
    setAnswers({})
    setCurrentIdx(0)
    setConfirmEndOpen(false)
    setRetryingWrong(false)
    setRetryKeyMap(null)
    try {
      const res = await api.generateQuiz(
        { topic, difficulty, count, question_type: questionType },
        { signal: ac.signal }
      )
      if (!mountedRef.current || reqId !== genReqRef.current || ac.signal.aborted) return
      const qs = Array.isArray(res?.questions) ? res.questions : []
      // Client-side structural validation before rendering AI-generated questions
      const validQs = qs.filter(
        (q) => q && typeof q.question === 'string' && q.question.trim() && Array.isArray(q.options) && q.options.length === 4
      )
      setQuestions(validQs)
      setQuizToken(res?.quiz_token || '')
      setActiveConfig({ topic, difficulty, count, questionType })
      setRemainingSec(timeLimitSec)
      setAiUnavailable(!!res?.ai_unavailable)
      setAiError(res?.ai_error || '')
      if (validQs.length === 0) {
        setError('Generated quiz contained no valid questions. Please try again.')
      }
    } catch (err) {
      if (err?.name === 'AbortError' || !mountedRef.current || reqId !== genReqRef.current) return
      setError(err?.message || 'Could not generate quiz. Please try again.')
    } finally {
      if (mountedRef.current && reqId === genReqRef.current) {
        setLoading(false)
      }
    }
  }, [topic, difficulty, count, questionType, timeLimitSec])

  const handleSubmit = async () => {
    if (submitting || questions.length === 0) return
    setConfirmEndOpen(false)
    setError('')
    setSubmitting(true)
    const payload = {
      topic: activeConfig?.topic || topic,
      difficulty: activeConfig?.difficulty || difficulty,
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

  const retryIncorrectOnly = () => {
    if (!result?.results) return
    const wrongResults = result.results.filter((r) => !r.is_correct)
    const wrongIds = new Set(wrongResults.map((r) => r.id))
    const wrongQs = questions.filter((q) => wrongIds.has(q.id))
    if (wrongQs.length === 0) {
      toast.success('You got every question right!')
      return
    }
    const keyMap = {}
    for (const r of wrongResults) {
      keyMap[r.id] = { correct_index: r.correct_index, explanation: r.explanation, topic: r.topic, question: r.question }
    }
    setRetryKeyMap(keyMap)
    setQuestions(wrongQs)
    setAnswers({})
    setResult(null)
    setCurrentIdx(0)
    setRetryingWrong(true)
    toast.info(`Practice review mode: retrying ${wrongQs.length} missed question(s).`)
  }

  const checkRetryAnswers = () => {
    if (!retryKeyMap || questions.length === 0) return
    const graded = questions.map((q) => {
      const ref = retryKeyMap[q.id]
      const sel = answers[q.id] ?? -1
      const isCorrect = ref && sel === ref.correct_index
      return {
        id: q.id,
        topic: q.topic,
        question: q.question,
        selected_index: sel,
        correct_index: ref?.correct_index ?? 0,
        is_correct: !!isCorrect,
        explanation: ref?.explanation || '',
      }
    })
    const score = graded.filter((g) => g.is_correct).length
    setResult({
      score,
      total_questions: graded.length,
      accuracy: Math.round((score / graded.length) * 100),
      results: graded,
      is_practice_review: true,
    })
    setRetryingWrong(false)
    toast.success(`Review check: ${score}/${graded.length} correct!`)
  }

  const answeredCount = Object.keys(answers).length
  const progressPct = questions.length > 0 ? Math.round((answeredCount / questions.length) * 100) : 0
  const weakTopics = useMemo(() => {
    if (!result?.results) return []
    const missed = new Set(result.results.filter((r) => !r.is_correct).map((r) => r.topic))
    return Array.from(missed)
  }, [result])
  const visibleQuestions = viewMode === 'step' && questions[currentIdx] ? [questions[currentIdx]] : questions
  const settingsChangedAfterGen =
    activeConfig &&
    (activeConfig.topic !== topic ||
      activeConfig.difficulty !== difficulty ||
      activeConfig.count !== count ||
      activeConfig.questionType !== questionType)

  return (
    <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
      <div className="xl:col-span-2 space-y-4 min-w-0">
        {/* Quiz Generator Controls (Explicit Generate Quiz button — never auto-fires) */}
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
                onClick={generateQuiz}
                disabled={loading}
                className="inline-flex items-center gap-1.5 text-xs px-4 py-1.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-60 text-white font-semibold cursor-pointer"
              >
                {loading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : questions.length > 0 ? (
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <Play className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                {loading ? 'Generating...' : questions.length > 0 ? 'Generate New Quiz' : 'Generate Quiz'}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-800">
            <label htmlFor="quiz-topic-select" className="text-[11px] text-slate-400 flex items-center gap-1.5">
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

            <label htmlFor="quiz-type-select" className="text-[11px] text-slate-400 flex items-center gap-1.5">
              Style:
              <select
                id="quiz-type-select"
                value={questionType}
                onChange={(e) => setQuestionType(e.target.value)}
                className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1 text-xs text-slate-100 outline-none focus:border-indigo-400"
              >
                {QUESTION_TYPES.map((qt) => (
                  <option key={qt.id} value={qt.id}>
                    {qt.label}
                  </option>
                ))}
              </select>
            </label>

            <label htmlFor="quiz-count-select" className="text-[11px] text-slate-400 flex items-center gap-1.5">
              Questions:
              <select
                id="quiz-count-select"
                value={count}
                onChange={(e) => setCount(Number(e.target.value))}
                className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1 text-xs text-slate-100 outline-none focus:border-indigo-400"
              >
                {[3, 5, 8, 10].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>

            <label htmlFor="quiz-timer-select" className="text-[11px] text-slate-400 flex items-center gap-1.5">
              Timer:
              <select
                id="quiz-timer-select"
                value={timeLimitSec}
                onChange={(e) => setTimeLimitSec(Number(e.target.value))}
                className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1 text-xs text-slate-100 outline-none focus:border-indigo-400"
              >
                {TIME_LIMITS.map((tl) => (
                  <option key={tl.value} value={tl.value}>
                    {tl.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {settingsChangedAfterGen && (
            <p className="text-[11px] text-amber-300">
              Settings updated — your current quiz is preserved until you click <strong>Generate New Quiz</strong>.
            </p>
          )}

          {aiUnavailable && (
            <div
              title={aiError || 'Live AI model was unavailable; showing curated quiz bank.'}
              className="inline-flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-full bg-rose-500/15 border border-rose-500/35 text-rose-200 font-medium"
            >
              <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
              AI unavailable — showing curated quiz bank
            </div>
          )}
        </div>

        {error && (
          <div role="alert" className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-200">
            {error}
          </div>
        )}

        {/* Active Quiz Progress + Timer Bar */}
        {questions.length > 0 && !result && (
          <div className="glass-card rounded-2xl p-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-3">
                <span className="font-semibold text-white tabular-nums">
                  {answeredCount} / {questions.length} answered ({progressPct}%)
                </span>
                {timeLimitSec > 0 && (
                  <span className={`inline-flex items-center gap-1 font-mono tabular-nums px-2 py-0.5 rounded-full border ${remainingSec <= 60 ? 'bg-rose-500/15 border-rose-500/35 text-rose-200' : 'bg-slate-900 border-slate-700 text-cyan-300'}`}>
                    <Clock className="w-3 h-3" aria-hidden="true" />
                    {formatTimer(remainingSec)}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setViewMode((m) => (m === 'all' ? 'step' : 'all'))}
                  className="text-[11px] px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer"
                >
                  {viewMode === 'all' ? 'One-by-One View' : 'Show All Questions'}
                </button>
              </div>
            </div>
            <div role="progressbar" aria-valuenow={progressPct} aria-valuemin={0} aria-valuemax={100} className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
              <div className="h-full rounded-full bg-indigo-500 transition-all" style={{ width: `${progressPct}%` }} />
            </div>
          </div>
        )}

        {result && (
          <div role="status" className="glass-card rounded-2xl p-5 border-emerald-500/30 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="p-3 rounded-xl bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 shrink-0">
                  <Trophy className="w-6 h-6" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-white">
                    You scored {result.score} / {result.total_questions} ({result.accuracy}%)
                  </h3>
                  <p className="text-xs text-slate-300">
                    {result.is_practice_review
                      ? 'Practice review completed (does not overwrite your original graded attempt).'
                      : 'Topic mastery & spaced-repetition revision schedule updated from your result.'}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {result.score < result.total_questions && (
                  <button
                    type="button"
                    onClick={retryIncorrectOnly}
                    className="px-3.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-xs font-semibold text-amber-200 cursor-pointer"
                  >
                    Retry Incorrect Only
                  </button>
                )}
                <button
                  type="button"
                  onClick={generateQuiz}
                  className="px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-xs font-semibold text-white cursor-pointer"
                >
                  New Quiz
                </button>
              </div>
            </div>
            {weakTopics.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-xs pt-2 border-t border-slate-800">
                <span className="text-amber-300 font-medium">Review topics:</span>
                {weakTopics.map((wt) => (
                  <span key={wt} className="px-2 py-0.5 rounded-full bg-amber-500/10 border border-amber-500/25 text-amber-200">
                    {wt}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Empty Initial State — encourages explicit Generate Quiz click */}
        {!loading && questions.length === 0 && (
          <div className="glass-card rounded-2xl p-8 sm:p-12 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center mx-auto">
              <Sparkles className="w-6 h-6 text-indigo-300" aria-hidden="true" />
            </div>
            <h3 className="text-base font-bold text-white">Ready to Start Your Quiz?</h3>
            <p className="text-xs text-slate-400 max-w-md mx-auto leading-relaxed">
              Choose your topic, difficulty, question style, count, and optional timer above. Changing options never triggers an automatic request — click <strong>Generate Quiz</strong> when ready.
            </p>
            <button
              type="button"
              onClick={generateQuiz}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold cursor-pointer"
            >
              <Play className="w-4 h-4" aria-hidden="true" /> Generate Quiz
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
            {visibleQuestions.map((q) => {
              const idx = questions.findIndex((item) => item.id === q.id)
              const graded = result?.results?.find((r) => r.id === q.id)
              return (
                <fieldset key={q.id} className="glass-card rounded-2xl p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-indigo-300">
                      Question {idx + 1} of {questions.length} • {q.topic}
                      {q.question_type && q.question_type !== 'mcq' && (
                        <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-cyan-300 border border-slate-700 uppercase">
                          {q.question_type.replace('_', ' ')}
                        </span>
                      )}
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

            {viewMode === 'step' && questions.length > 1 && (
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={currentIdx === 0}
                  onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs text-slate-200 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" aria-hidden="true" /> Previous
                </button>
                <span className="text-xs text-slate-400 tabular-nums">
                  {currentIdx + 1} / {questions.length}
                </span>
                <button
                  type="button"
                  disabled={currentIdx >= questions.length - 1}
                  onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs text-slate-200 cursor-pointer"
                >
                  Next <ChevronRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            )}

            {!result && questions.length > 0 && !retryingWrong && (
              <div className="space-y-2">
                {confirmEndOpen && (
                  <div role="alertdialog" aria-label="Confirm quiz submission" className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/35 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-200">
                    <span>
                      You have {questions.length - answeredCount} unanswered question(s). Submit quiz now?
                    </span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmEndOpen(false)}
                        className="px-3 py-1 rounded-lg bg-slate-800 text-slate-200 cursor-pointer"
                      >
                        Keep Working
                      </button>
                      <button
                        type="button"
                        onClick={handleSubmit}
                        className="px-3 py-1 rounded-lg bg-amber-500 text-slate-950 font-semibold cursor-pointer"
                      >
                        Submit Anyway
                      </button>
                    </div>
                  </div>
                )}
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      if ((timeLimitSec > 0 || answeredCount < questions.length) && answeredCount > 0 && answeredCount < questions.length) {
                        setConfirmEndOpen(true)
                      } else {
                        handleSubmit()
                      }
                    }}
                    disabled={submitting || answeredCount === 0}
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
              </div>
            )}

            {!result && questions.length > 0 && retryingWrong && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-amber-300">
                  Practice review mode — answer missed questions and check your understanding.
                </p>
                <button
                  type="button"
                  onClick={checkRetryAnswers}
                  disabled={answeredCount === 0}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 text-xs font-semibold cursor-pointer"
                >
                  Check Retry Answers ({answeredCount}/{questions.length})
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
