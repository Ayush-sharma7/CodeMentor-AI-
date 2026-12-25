import React, { useEffect, useState } from 'react'
import {
  Search,
  BookOpen,
  Code2,
  Lightbulb,
  Sparkles,
  ArrowRight,
  Layers,
  CheckCircle2,
  Clock,
} from 'lucide-react'
import { api } from '../api.js'

const diffColors = {
  Easy: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  Medium: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  Hard: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
}

export default function DsaLearningView({ initialProblemId, initialTopic = 'All', onSolveInPlayground, onAskAI }) {
  const [topics, setTopics] = useState([])
  const [selectedTopic, setSelectedTopic] = useState(initialTopic || 'All')
  const [selectedDifficulty, setSelectedDifficulty] = useState('All')
  const [problems, setProblems] = useState([])
  const [detail, setDetail] = useState(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState(null)
  const [showSolution, setShowSolution] = useState(false)
  const [loadingList, setLoadingList] = useState(true)
  const [loadError, setLoadError] = useState('')

  useEffect(() => {
    Promise.all([api.topics(), api.problems(initialTopic || 'All', 'All')])
      .then(([tRes, pRes]) => {
        setTopics(tRes.topics || [])
        setProblems(pRes.problems || [])
      })
      .catch((err) => setLoadError(err?.message || 'Could not load DSA problems.'))
      .finally(() => setLoadingList(false))
  }, [])

  useEffect(() => {
    if (initialTopic && initialTopic !== selectedTopic) {
      filterTopic(initialTopic, selectedDifficulty)
    }
  }, [initialTopic])

  useEffect(() => {
    if (initialProblemId) {
      openProblem(initialProblemId)
    }
  }, [initialProblemId])

  const filterTopic = async (topicName, diff = selectedDifficulty) => {
    setSelectedTopic(topicName)
    setSelectedDifficulty(diff)
    setSearchResults(null)
    const r = await api.problems(topicName, diff)
    setProblems(r.problems || [])
  }

  const openProblem = async (id) => {
    setShowSolution(false)
    const res = await api.problem(id)
    setDetail(res)
  }

  const handleSemanticSearch = async (e) => {
    e.preventDefault()
    if (!searchQuery.trim()) {
      setSearchResults(null)
      return
    }
    const res = await api.searchProblems(searchQuery)
    setSearchResults(res.results || [])
  }

  return (
    <div className="space-y-5">
      {/* 11 DSA Topics Roadmap Grid */}
      <div className="glass-card rounded-2xl p-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-3">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-indigo-300" />
            <h3 className="text-sm font-semibold text-white">DSA Learning Roadmap (11 Python Topics)</h3>
          </div>

          <form onSubmit={handleSemanticSearch} className="flex gap-2 w-full md:w-80">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Semantic search (e.g., shortest path, pair sum)"
                className="w-full bg-slate-900 border border-slate-700 rounded-xl pl-8 pr-3 py-1.5 text-xs text-slate-100 outline-none focus:border-indigo-400"
              />
            </div>
            <button
              type="submit"
              className="px-3 py-1.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-xs font-medium text-white cursor-pointer"
            >
              Find
            </button>
          </form>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => filterTopic('All')}
            className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition cursor-pointer ${
              selectedTopic === 'All'
                ? 'bg-indigo-500/20 text-indigo-200 border-indigo-400/50'
                : 'bg-slate-900 text-slate-300 border-slate-800 hover:bg-slate-800'
            }`}
          >
            All Topics
          </button>
          {topics.map((t) => (
            <button
              key={t.id}
              onClick={() => filterTopic(t.name)}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition flex items-center gap-1.5 cursor-pointer ${
                selectedTopic === t.name
                  ? 'bg-indigo-500/20 text-indigo-200 border-indigo-400/50'
                  : 'bg-slate-900 text-slate-300 border-slate-800 hover:bg-slate-800'
              }`}
            >
              <span>{t.name}</span>
              <span className="text-[10px] px-1.5 py-0.2 rounded bg-slate-800 text-cyan-300">
                {t.problems_solved}/{t.problem_count} • {Math.round(t.mastery_score)}%
              </span>
            </button>
          ))}
        </div>

        {searchResults && (
          <div className="mt-3 pt-3 border-t border-slate-800">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-cyan-300 font-medium inline-flex items-center gap-1">
                <Sparkles className="w-3.5 h-3.5" />
                Semantic Search Matches (TF-IDF Cosine Similarity)
              </span>
              <button
                onClick={() => {
                  setSearchResults(null)
                  setSearchQuery('')
                }}
                className="text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                Clear
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2">
              {searchResults.map((r) => (
                <button
                  key={r.id}
                  onClick={() => openProblem(r.id)}
                  className="text-left p-2.5 rounded-xl bg-cyan-500/5 border border-cyan-500/20 hover:border-cyan-400/50 transition cursor-pointer"
                >
                  <div className="text-xs font-semibold text-white">{r.title}</div>
                  <div className="text-[11px] text-slate-400 mt-0.5 flex justify-between">
                    <span>{r.topic}</span>
                    <span className="text-cyan-300">sim {r.similarity}</span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Problem Bank & Step-by-Step Mentor Detail */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <div className="glass-card rounded-2xl p-4 space-y-2 max-h-[560px] overflow-y-auto">
          <div className="flex items-center justify-between gap-2 mb-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Problems ({problems.length})
            </p>
            <div className="flex gap-1">
              {['All', 'Easy', 'Medium', 'Hard'].map((d) => (
                <button
                  key={d}
                  onClick={() => filterTopic(selectedTopic, d)}
                  className={`text-[10px] px-2 py-0.5 rounded-full border cursor-pointer ${
                    selectedDifficulty === d
                      ? 'bg-indigo-500/25 text-indigo-200 border-indigo-400/50'
                      : 'bg-slate-900 text-slate-400 border-slate-800 hover:bg-slate-800'
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>
          {loadingList && (
            <p className="text-xs text-slate-400 py-8 text-center">Loading DSA problems…</p>
          )}
          {!loadingList && loadError && (
            <p className="text-xs text-rose-300 py-6 text-center px-2">{loadError}</p>
          )}
          {!loadingList && !loadError && problems.length === 0 && (
            <p className="text-xs text-slate-500 py-8 text-center">No problems match these filters.</p>
          )}
          {problems.map((p) => {
            const active = detail?.problem?.id === p.id
            return (
              <button
                key={p.id}
                onClick={() => openProblem(p.id)}
                className={`w-full text-left p-3 rounded-xl border transition cursor-pointer ${
                  active
                    ? 'bg-indigo-500/15 border-indigo-400/50'
                    : 'bg-slate-900/70 border-slate-800 hover:bg-slate-800/70'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-sm font-medium text-white flex items-center gap-1.5">
                    {p.user_status === 'Passed' && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                    {p.user_status === 'Attempted' && <Clock className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                    <span>{p.title}</span>
                  </span>
                  <span className={`text-[10px] px-2 py-0.5 rounded-full border shrink-0 ${diffColors[p.difficulty]}`}>
                    {p.difficulty}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-[11px] text-slate-400 mt-1">
                  <span>{p.topic}</span>
                  <span>•</span>
                  <span>{p.time_complexity}</span>
                </div>
              </button>
            )
          })}
        </div>

        <div className="xl:col-span-2 glass-card rounded-2xl p-5 max-h-[560px] overflow-y-auto space-y-4">
          {!detail ? (
            <div className="py-24 text-center text-slate-400 text-sm">
              <BookOpen className="w-8 h-8 text-indigo-400/60 mx-auto mb-2" />
              Select any DSA problem to view step-by-step hints, RAG concept guides, and similar problems.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-xs px-2.5 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                      {detail.problem.topic}
                    </span>
                    <span className={`text-xs px-2.5 py-0.5 rounded-full border ${diffColors[detail.problem.difficulty]}`}>
                      {detail.problem.difficulty}
                    </span>
                  </div>
                  <h2 className="text-xl font-bold text-white">{detail.problem.title}</h2>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => onAskAI?.(detail.problem.solution_code, 'explain')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-indigo-200 border border-slate-700 text-xs font-medium cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Explain Logic
                  </button>
                  <button
                    onClick={() => onSolveInPlayground(detail.problem.id)}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold shadow-lg shadow-indigo-500/20 cursor-pointer"
                  >
                    <Code2 className="w-4 h-4" />
                    Solve in Playground
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <p className="text-sm text-slate-200 leading-relaxed">{detail.problem.description}</p>
              {detail.problem.constraints && (
                <p className="text-xs text-slate-400">
                  <strong>Constraints:</strong> {detail.problem.constraints}
                </p>
              )}

              {/* Examples */}
              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">Examples</h4>
                {detail.problem.examples.map((ex, i) => (
                  <div key={i} className="p-3 rounded-xl bg-slate-900 border border-slate-800 font-mono text-xs space-y-1">
                    <div className="text-slate-300">Input: {ex.input}</div>
                    <div className="text-emerald-300">Output: {ex.output}</div>
                  </div>
                ))}
              </div>

              {/* Step-by-Step Mentor Hints */}
              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                  <Lightbulb className="w-3.5 h-3.5" />
                  Step-by-Step DSA Mentor Hints
                </h4>
                {detail.problem.hints.map((h, i) => (
                  <div key={i} className="p-3 rounded-xl bg-amber-500/5 border border-amber-500/20 text-xs text-slate-200">
                    <strong className="text-amber-300 mr-1.5">Step {i + 1}:</strong>
                    {h}
                  </div>
                ))}
              </div>

              {/* Optimal Solution Toggle */}
              <div>
                <button
                  onClick={() => setShowSolution((v) => !v)}
                  className="text-xs px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-indigo-300 border border-slate-700 cursor-pointer"
                >
                  {showSolution ? 'Hide Optimal Solution' : 'Reveal Optimal Solution & Complexity'}
                </button>
                {showSolution && (
                  <div className="mt-3 space-y-2">
                    <div className="flex gap-2 text-xs">
                      <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
                        Time: {detail.problem.time_complexity}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300">
                        Space: {detail.problem.space_complexity}
                      </span>
                    </div>
                    <p className="text-xs text-slate-300 whitespace-pre-wrap leading-relaxed">
                      {detail.problem.solution_explanation}
                    </p>
                    <pre className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs font-mono text-emerald-200 overflow-x-auto">
                      {detail.problem.solution_code}
                    </pre>
                  </div>
                )}
              </div>

              {/* Similar Problems via ML Semantic Search */}
              {detail.similar_problems?.length > 0 && (
                <div className="pt-3 border-t border-slate-800">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-cyan-300 mb-2">
                    Similar Problems (ML Semantic Search)
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                    {detail.similar_problems.map((sp) => (
                      <button
                        key={sp.id}
                        onClick={() => openProblem(sp.id)}
                        className="text-left p-2.5 rounded-xl bg-slate-900 border border-slate-800 hover:border-cyan-500/40 cursor-pointer"
                      >
                        <div className="text-xs font-medium text-white">{sp.title}</div>
                        <div className="text-[11px] text-slate-400 flex justify-between mt-0.5">
                          <span>{sp.topic}</span>
                          <span className="text-cyan-300">{Math.round(sp.similarity * 100)}%</span>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
