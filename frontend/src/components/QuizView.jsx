import React, { useEffect, useState } from 'react'
import {
  Trophy,
  CheckCircle2,
  XCircle,
  Sparkles,
  RotateCcw,
} from 'lucide-react'
import { api } from '../api.js'

const LEVELS = ['Beginner', 'Intermediate', 'Advanced']

export default function QuizView({ recommendedDifficulty, quizHistory, onRefreshDashboard }) {
  const [difficulty, setDifficulty] = useState(recommendedDifficulty || 'Beginner')
  const [userPickedDifficulty, setUserPickedDifficulty] = useState(false)
  const [questions, setQuestions] = useState([])
  const [answers, setAnswers] = useState({})
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (recommendedDifficulty && !userPickedDifficulty && recommendedDifficulty !== difficulty) {
      setDifficulty(recommendedDifficulty)
    }
  }, [recommendedDifficulty, userPickedDifficulty, difficulty])

  useEffect(() => {
    loadQuiz(difficulty)
  }, [difficulty])

  const loadQuiz = async (lvl) => {
    setLoading(true)
    setResult(null)
    setAnswers({})
    try {
      const res = await api.quiz(lvl)
      setQuestions(res.questions || [])
    } finally {
      setLoading(false)
    }
  }

  const handleSubmit = async () => {
    const payload = {
      topic: 'Mixed',
      difficulty,
      answers: questions.map((q) => ({
        id: q.id,
        selected_index: answers[q.id] ?? -1,
      })),
    }
    const res = await api.submitQuiz(payload)
    setResult(res)
    onRefreshDashboard?.()
  }

  const answeredCount = Object.keys(answers).length

  return (
    <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
      <div className="xl:col-span-2 space-y-4">
        {/* Difficulty Selector */}
        <div className="glass-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {LEVELS.map((lvl) => (
              <button
                key={lvl}
                onClick={() => {
                  setUserPickedDifficulty(true)
                  setDifficulty(lvl)
                }}
                className={`px-4 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                  difficulty === lvl
                    ? 'bg-indigo-500 text-white border-indigo-400 shadow-lg shadow-indigo-500/20'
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

          <button
            onClick={() => loadQuiz(difficulty)}
            className="inline-flex items-center gap-1.5 text-xs px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset Quiz
          </button>
        </div>

        {/* Score Banner */}
        {result && (
          <div className="glass-card rounded-2xl p-5 border-emerald-500/30 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="p-3 rounded-xl bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                <Trophy className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-white">
                  You scored {result.score} / {result.total_questions} ({result.accuracy}%)
                </h3>
                <p className="text-xs text-slate-300">
                  Your topic mastery & adaptive difficulty recommendations have been updated!
                </p>
              </div>
            </div>
            <button
              onClick={() => loadQuiz(difficulty)}
              className="px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-xs font-semibold text-white cursor-pointer"
            >
              Try Again
            </button>
          </div>
        )}

        {/* Questions */}
        {loading ? (
          <div className="glass-card rounded-2xl p-10 text-center text-slate-400 text-sm">
            Loading {difficulty} quiz...
          </div>
        ) : (
          <div className="space-y-4">
            {questions.map((q, idx) => {
              const graded = result?.results?.find((r) => r.id === q.id)
              return (
                <div key={q.id} className="glass-card rounded-2xl p-5 space-y-3">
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
                        {graded.is_correct ? <CheckCircle2 className="w-4 h-4" /> : <XCircle className="w-4 h-4" />}
                        {graded.is_correct ? 'Correct' : 'Incorrect'}
                      </span>
                    )}
                  </div>
                  <p className="text-sm font-medium text-white">{q.question}</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {q.options.map((opt, optIdx) => {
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
                    <div className="p-3 rounded-xl bg-slate-900/90 border border-slate-800 text-xs text-slate-300">
                      <strong className="text-cyan-300">Explanation: </strong>
                      {graded.explanation}
                    </div>
                  )}
                </div>
              )
            })}

            {!result && questions.length > 0 && (
              <div className="flex justify-end">
                <button
                  onClick={handleSubmit}
                  disabled={answeredCount < questions.length}
                  className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white text-sm font-semibold shadow-lg shadow-indigo-500/25 cursor-pointer"
                >
                  <Sparkles className="w-4 h-4" />
                  Submit Quiz ({answeredCount}/{questions.length} answered)
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Right Sidebar: Quiz History */}
      <div className="glass-card rounded-2xl p-5 h-fit space-y-3">
        <h3 className="text-sm font-semibold text-white">Recent Quiz Results</h3>
        <div className="space-y-2">
          {(quizHistory || []).length === 0 ? (
            <p className="text-xs text-slate-400">Complete a quiz to track your progress!</p>
          ) : (
            quizHistory.map((q) => (
              <div
                key={q.id}
                className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 flex items-center justify-between text-xs"
              >
                <div>
                  <div className="font-medium text-slate-100">{q.topic}</div>
                  <div className="text-[11px] text-slate-400">{q.difficulty}</div>
                </div>
                <div className="text-right">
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
