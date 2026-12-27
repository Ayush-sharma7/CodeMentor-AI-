import React, { useCallback, useEffect, useRef, useState } from 'react'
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
  Loader2,
  AlertTriangle,
  Shuffle,
  Copy,
  Check,
  X,
  Bookmark,
} from 'lucide-react'
import { api } from '../api.js'
import { useToast } from './ToastContext.jsx'

const diffColors = {
  Easy: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  Medium: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  Hard: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
}

export default function DsaLearningView({ initialProblemId, initialTopic = 'All', onSolveInPlayground, onAskAI }) {
  const toast = useToast()
  const [topics, setTopics] = useState([])
  const [selectedTopic, setSelectedTopic] = useState(initialTopic || 'All')
  const [selectedDifficulty, setSelectedDifficulty] = useState('All')
  const [statusFilter, setStatusFilter] = useState('All') // All | Solved | Unsolved | Attempted | Bookmarked | Weak
  const [relevanceFilter, setRelevanceFilter] = useState('All') // All | High | Medium
  const [problems, setProblems] = useState([])
  const [detail, setDetail] = useState(null)
  const [loadingDetail, setLoadingDetail] = useState(false)
  const [detailError, setDetailError] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [searchResults, setSearchResults] = useState(null)
  const [showSolution, setShowSolution] = useState(false)
  const [revealedHints, setRevealedHints] = useState(1)
  const [bookmarkBusyId, setBookmarkBusyId] = useState('')
  const [loadingList, setLoadingList] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [copiedSol, setCopiedSol] = useState(false)

  const listReqRef = useRef(0)
  const detailReqRef = useRef(0)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const fetchProblems = useCallback(async (topicName, diff) => {
    const reqId = ++listReqRef.current
    setLoadingList(true)
    setLoadError('')
    try {
      const r = await api.problems(topicName, diff)
      if (!mountedRef.current || reqId !== listReqRef.current) return
      setProblems(Array.isArray(r?.problems) ? r.problems : [])
    } catch (err) {
      if (!mountedRef.current || reqId !== listReqRef.current) return
      setLoadError(err?.message || 'Could not load DSA problems.')
    } finally {
      if (mountedRef.current && reqId === listReqRef.current) {
        setLoadingList(false)
      }
    }
  }, [])

  const filterTopic = useCallback(
    async (topicName, diff = selectedDifficulty) => {
      setSelectedTopic(topicName)
      setSelectedDifficulty(diff)
      setSearchResults(null)
      await fetchProblems(topicName, diff)
    },
    [fetchProblems, selectedDifficulty]
  )

  const openProblem = useCallback(async (id) => {
    const reqId = ++detailReqRef.current
    setDetail(null)
    setShowSolution(false)
    setRevealedHints(1)
    setDetailError('')
    setLoadingDetail(true)
    try {
      const res = await api.problem(id)
      if (!mountedRef.current || reqId !== detailReqRef.current) return
      setDetail(res)
    } catch (err) {
      if (!mountedRef.current || reqId !== detailReqRef.current) return
      const msg = err?.message || 'Could not load problem details.'
      setDetailError(msg)
      toast.error(msg)
    } finally {
      if (mountedRef.current && reqId === detailReqRef.current) {
        setLoadingDetail(false)
      }
    }
  }, [toast])

  useEffect(() => {
    const startTopic = initialTopic || 'All'
    setSelectedTopic(startTopic)
    let active = true
    Promise.allSettled([api.topics(), api.problems(startTopic, 'All')])
      .then(([tRes, pRes]) => {
        if (!active) return
        if (tRes.status === 'fulfilled') {
          setTopics(Array.isArray(tRes.value?.topics) ? tRes.value.topics : [])
        }
        if (pRes.status === 'fulfilled') {
          setProblems(Array.isArray(pRes.value?.problems) ? pRes.value.problems : [])
          setLoadError('')
        } else {
          setLoadError(pRes.reason?.message || 'Could not load DSA problems.')
        }
      })
      .finally(() => {
        if (active) setLoadingList(false)
      })
    return () => {
      active = false
    }
  }, [initialTopic])

  useEffect(() => {
    if (initialProblemId) {
      openProblem(initialProblemId)
    }
  }, [initialProblemId, openProblem])

  const handleSemanticSearch = async (e) => {
    e.preventDefault()
    if (!searchQuery.trim()) {
      setSearchResults(null)
      return
    }
    setSearching(true)
    try {
      const res = await api.searchProblems(searchQuery.trim())
      if (mountedRef.current) {
        setSearchResults(Array.isArray(res?.results) ? res.results : [])
      }
    } catch (err) {
      if (mountedRef.current) {
        toast.error(err?.message || 'Semantic search failed.')
      }
    } finally {
      if (mountedRef.current) setSearching(false)
    }
  }

  const pickRandomProblem = () => {
    const pool = problems.filter((p) => p.user_status !== 'Passed')
    const list = pool.length > 0 ? pool : problems
    if (list.length === 0) {
      toast.warning('No problems available to pick from.')
      return
    }
    const chosen = list[Math.floor(Math.random() * list.length)]
    openProblem(chosen.id)
    toast.info(`Picked "${chosen.title}" (${chosen.difficulty}).`)
  }

  const toggleBookmark = async (pid) => {
    if (!pid || bookmarkBusyId) return
    setBookmarkBusyId(pid)
    try {
      const res = await api.toggleBookmark(pid)
      setProblems((prev) => prev.map((p) => (p.id === pid ? { ...p, is_bookmarked: !!res.bookmarked } : p)))
      toast.success(res.bookmarked ? 'Problem bookmarked.' : 'Bookmark removed.')
    } catch (err) {
      toast.error(err?.message || 'Sign in to bookmark problems.')
    } finally {
      if (mountedRef.current) setBookmarkBusyId('')
    }
  }

  const weakTopicSet = new Set(
    topics
      .filter((t) => ((t.problems_attempted || 0) > 0 || (t.mastery_score || 0) > 0) && (t.mastery_score || 0) < 50)
      .map((t) => t.name)
  )
  const filteredProblems = problems.filter((p) => {
    if (statusFilter === 'Solved' && p.user_status !== 'Passed') return false
    if (statusFilter === 'Unsolved' && p.user_status === 'Passed') return false
    if (statusFilter === 'Attempted' && p.user_status !== 'Attempted') return false
    if (statusFilter === 'Bookmarked' && !p.is_bookmarked) return false
    if (statusFilter === 'Weak' && !weakTopicSet.has(p.topic)) return false
    if (relevanceFilter !== 'All' && (p.interview_relevance || 'Medium') !== relevanceFilter) return false
    return true
  })

  const copySolution = async () => {
    const sol = detail?.problem?.solution_code
    if (!sol) return
    try {
      await navigator.clipboard.writeText(sol)
      setCopiedSol(true)
      toast.success('Optimal solution copied to clipboard.')
      setTimeout(() => {
        if (mountedRef.current) setCopiedSol(false)
      }, 1600)
    } catch {
      toast.error('Could not copy solution to clipboard.')
    }
  }

  return (
    <div className="space-y-5">
      {/* 11 DSA Topics Roadmap Grid */}
      <div className="glass-card rounded-2xl p-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-3">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-indigo-300 shrink-0" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-white">DSA Learning Roadmap (11 Python Topics)</h3>
          </div>

          <form onSubmit={handleSemanticSearch} className="flex gap-2 w-full md:w-80">
            <div className="relative flex-1 min-w-0">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <label htmlFor="dsa-semantic-search" className="sr-only">
                Search problems by keyword (TF-IDF)
              </label>
              <input
                id="dsa-semantic-search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Keyword search (e.g., shortest path)"
                className="w-full bg-slate-900 border border-slate-700 rounded-xl pl-8 pr-7 py-1.5 text-xs text-slate-100 outline-none focus:border-indigo-400"
              />
              {searchQuery && (
                <button
                  type="button"
                  aria-label="Clear search query"
                  onClick={() => {
                    setSearchQuery('')
                    setSearchResults(null)
                  }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
            <button
              type="submit"
              disabled={searching}
              className="px-3 py-1.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-60 text-xs font-medium text-white cursor-pointer shrink-0"
            >
              {searching ? '...' : 'Find'}
            </button>
            <button
              type="button"
              onClick={pickRandomProblem}
              disabled={loadingList || problems.length === 0}
              title="Pick a random unsolved problem"
              aria-label="Pick a random problem"
              className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-xs text-slate-200 border border-slate-700 cursor-pointer shrink-0"
            >
              <Shuffle className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </form>
        </div>

        <div role="group" aria-label="Filter by DSA topic" className="flex flex-wrap gap-2">
          <button
            type="button"
            aria-pressed={selectedTopic === 'All'}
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
              type="button"
              aria-pressed={selectedTopic === t.name}
              onClick={() => filterTopic(t.name)}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition flex items-center gap-1.5 cursor-pointer ${
                selectedTopic === t.name
                  ? 'bg-indigo-500/20 text-indigo-200 border-indigo-400/50'
                  : 'bg-slate-900 text-slate-300 border-slate-800 hover:bg-slate-800'
              }`}
            >
              <span>{t.name}</span>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-cyan-300 tabular-nums">
                {t.problems_solved}/{t.problem_count} • {Math.round(t.mastery_score)}%
              </span>
            </button>
          ))}
        </div>

        {searchResults && (
          <div className="mt-3 pt-3 border-t border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <span className="text-xs text-cyan-300 font-medium inline-flex items-center gap-1">
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                Keyword Matches (TF-IDF Cosine Similarity)
              </span>
              <button
                type="button"
                onClick={() => {
                  setSearchResults(null)
                  setSearchQuery('')
                }}
                className="text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                Clear
              </button>
            </div>
            {searchResults.length === 0 ? (
              <p className="text-xs text-slate-400">No matching problems found for that query.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2">
                {searchResults.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => openProblem(r.id)}
                    className="text-left p-2.5 rounded-xl bg-cyan-500/5 border border-cyan-500/20 hover:border-cyan-400/50 transition cursor-pointer"
                  >
                    <div className="text-xs font-semibold text-white">{r.title}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5 flex justify-between gap-2">
                      <span className="truncate">{r.topic}</span>
                      <span className="text-cyan-300 shrink-0 tabular-nums">sim {r.similarity}</span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Problem Bank & Step-by-Step Mentor Detail */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <div className="glass-card rounded-2xl p-4 space-y-2 max-h-[560px] overflow-y-auto min-w-0">
          <div className="space-y-2 mb-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Problems ({filteredProblems.length})
              </p>
              <div role="group" aria-label="Filter by difficulty" className="flex flex-wrap gap-1">
                {['All', 'Easy', 'Medium', 'Hard'].map((d) => (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={selectedDifficulty === d}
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
            <div className="flex flex-wrap gap-1.5">
              <label htmlFor="dsa-status-filter" className="sr-only">Filter by status</label>
              <select
                id="dsa-status-filter"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="flex-1 min-w-[110px] bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-[11px] text-slate-200 outline-none focus:border-indigo-400"
              >
                <option value="All">Status: All</option>
                <option value="Solved">Solved</option>
                <option value="Unsolved">Unsolved</option>
                <option value="Attempted">Attempted</option>
                <option value="Bookmarked">Bookmarked</option>
                <option value="Weak">Weak Topics</option>
              </select>
              <label htmlFor="dsa-relevance-filter" className="sr-only">Filter by interview relevance</label>
              <select
                id="dsa-relevance-filter"
                value={relevanceFilter}
                onChange={(e) => setRelevanceFilter(e.target.value)}
                className="flex-1 min-w-[110px] bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-[11px] text-slate-200 outline-none focus:border-indigo-400"
              >
                <option value="All">Interview: All</option>
                <option value="High">High Relevance</option>
                <option value="Medium">Medium Relevance</option>
              </select>
            </div>
          </div>
          {loadingList && (
            <p role="status" className="text-xs text-slate-400 py-8 text-center">
              Loading DSA problems…
            </p>
          )}
          {!loadingList && loadError && (
            <div role="alert" className="text-xs text-rose-300 py-6 text-center px-2 space-y-2">
              <p>{loadError}</p>
              <button
                type="button"
                onClick={() => fetchProblems(selectedTopic, selectedDifficulty)}
                className="px-3 py-1 rounded-lg bg-slate-800 text-slate-100 border border-slate-700 cursor-pointer"
              >
                Retry
              </button>
            </div>
          )}
          {!loadingList && !loadError && filteredProblems.length === 0 && (
            <p className="text-xs text-slate-400 py-8 text-center">No problems match these filters.</p>
          )}
          {filteredProblems.map((p) => {
            const active = detail?.problem?.id === p.id
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => openProblem(p.id)}
                className={`w-full text-left p-3 rounded-xl border transition cursor-pointer ${
                  active
                    ? 'bg-indigo-500/15 border-indigo-400/50'
                    : 'bg-slate-900/70 border-slate-800 hover:bg-slate-800/70'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-sm font-medium text-white flex items-center gap-1.5 min-w-0">
                    {p.user_status === 'Passed' && (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-label="Solved" />
                    )}
                    {p.user_status === 'Attempted' && (
                      <Clock className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-label="Attempted" />
                    )}
                    <span className="truncate">{p.title}</span>
                  </span>
                  <span className={`text-[10px] px-2 py-0.5 rounded-full border shrink-0 ${diffColors[p.difficulty] || diffColors.Easy}`}>
                    {p.difficulty}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400 mt-1">
                  <span>{p.topic}</span>
                  <span aria-hidden="true">•</span>
                  <span className="font-mono">{p.time_complexity}</span>
                </div>
              </button>
            )
          })}
        </div>

        <div className="xl:col-span-2 glass-card rounded-2xl p-5 max-h-[560px] overflow-y-auto space-y-4 min-w-0">
          {loadingDetail && (
            <div role="status" className="py-16 text-center text-xs text-indigo-300 space-y-2">
              <Loader2 className="w-6 h-6 animate-spin mx-auto" aria-hidden="true" />
              <p>Loading problem details…</p>
            </div>
          )}

          {!loadingDetail && detailError && (
            <div role="alert" className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{detailError}</span>
            </div>
          )}

          {!loadingDetail && !detailError && !detail && (
            <div className="py-20 text-center text-slate-400 text-sm">
              <BookOpen className="w-8 h-8 text-indigo-400/60 mx-auto mb-2" aria-hidden="true" />
              Select any DSA problem to view step-by-step hints, RAG concept guides, and similar problems.
            </div>
          )}

          {!loadingDetail && detail?.problem && (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 mb-1">
                    <span className="text-xs px-2.5 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                      {detail.problem.topic}
                    </span>
                    <span className={`text-xs px-2.5 py-0.5 rounded-full border ${diffColors[detail.problem.difficulty] || diffColors.Easy}`}>
                      {detail.problem.difficulty}
                    </span>
                    {detail.problem.interview_relevance === 'High' && (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                        Interview Focus
                      </span>
                    )}
                  </div>
                  <h2 className="text-xl font-bold text-white break-words">{detail.problem.title}</h2>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={bookmarkBusyId === detail.problem.id}
                    onClick={() => toggleBookmark(detail.problem.id)}
                    aria-label="Toggle bookmark"
                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-medium cursor-pointer disabled:opacity-50 ${
                      problems.find((p) => p.id === detail.problem.id)?.is_bookmarked
                        ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                        : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700'
                    }`}
                  >
                    <Bookmark className="w-3.5 h-3.5" aria-hidden="true" />
                    {problems.find((p) => p.id === detail.problem.id)?.is_bookmarked ? 'Bookmarked' : 'Bookmark'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onAskAI?.(detail.problem.solution_code, 'explain')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-indigo-200 border border-slate-700 text-xs font-medium cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                    Explain Logic
                  </button>
                  <button
                    type="button"
                    onClick={() => onSolveInPlayground?.(detail.problem.id)}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold shadow-lg shadow-indigo-500/20 cursor-pointer"
                  >
                    <Code2 className="w-4 h-4" aria-hidden="true" />
                    Solve in Playground
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <p className="text-sm text-slate-200 leading-relaxed">{detail.problem.description}</p>
              {detail.problem.constraints && (
                <p className="text-xs text-slate-400">
                  <strong>Constraints:</strong> {detail.problem.constraints}
                </p>
              )}
              {(detail.problem.input_format || detail.problem.output_format) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  {detail.problem.input_format && (
                    <div className="p-2.5 rounded-xl bg-slate-900/70 border border-slate-800 text-slate-300">
                      <strong className="text-slate-200 block mb-0.5">Input Format</strong>
                      {detail.problem.input_format}
                    </div>
                  )}
                  {detail.problem.output_format && (
                    <div className="p-2.5 rounded-xl bg-slate-900/70 border border-slate-800 text-slate-300">
                      <strong className="text-slate-200 block mb-0.5">Output Format</strong>
                      {detail.problem.output_format}
                    </div>
                  )}
                </div>
              )}

              {/* Examples */}
              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">Examples</h4>
                {(detail.problem.examples || []).map((ex, i) => (
                  <div key={i} className="p-3 rounded-xl bg-slate-900 border border-slate-800 font-mono text-xs space-y-1 overflow-x-auto">
                    <div className="text-slate-300">Input: {ex.input}</div>
                    <div className="text-emerald-300">Output: {ex.output}</div>
                  </div>
                ))}
              </div>

              {/* Progressive Hints */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                    <Lightbulb className="w-3.5 h-3.5" aria-hidden="true" />
                    Progressive Hints ({Math.min(revealedHints, (detail.problem.hints || []).length)}/{(detail.problem.hints || []).length})
                  </h4>
                  {revealedHints < (detail.problem.hints || []).length && (
                    <button
                      type="button"
                      onClick={() => setRevealedHints((h) => h + 1)}
                      className="text-[11px] text-amber-300 hover:text-amber-200 cursor-pointer"
                    >
                      Show Next Hint →
                    </button>
                  )}
                </div>
                {(detail.problem.hints || []).slice(0, revealedHints).map((h, i) => (
                  <div key={i} className="p-3 rounded-xl bg-amber-500/5 border border-amber-500/20 text-xs text-slate-200 leading-relaxed">
                    <strong className="text-amber-300 mr-1.5">Hint {i + 1}:</strong>
                    {h}
                  </div>
                ))}
              </div>

              {/* Optimal Solution Toggle */}
              <div>
                <button
                  type="button"
                  aria-expanded={showSolution}
                  onClick={() => setShowSolution((v) => !v)}
                  className="text-xs px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-indigo-300 border border-slate-700 cursor-pointer"
                >
                  {showSolution ? 'Hide Optimal Solution' : 'Reveal Optimal Solution & Complexity'}
                </button>
                {showSolution && (
                  <div className="mt-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap gap-2">
                        <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 font-mono">
                          Time: {detail.problem.time_complexity}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300 font-mono">
                          Space: {detail.problem.space_complexity}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={copySolution}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer"
                      >
                        {copiedSol ? <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
                        {copiedSol ? 'Copied' : 'Copy Solution'}
                      </button>
                    </div>
                    <p className="text-xs text-slate-300 whitespace-pre-wrap leading-relaxed">
                      {detail.problem.solution_explanation}
                    </p>
                    <pre className="p-3 rounded-xl cm-code-block border text-xs font-mono overflow-x-auto">
                      <code>{detail.problem.solution_code}</code>
                    </pre>
                  </div>
                )}
              </div>

              {/* Similar Problems */}
              {detail.similar_problems?.length > 0 && (
                <div className="pt-3 border-t border-slate-800">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-cyan-300 mb-2">
                    Similar Problems (TF-IDF Keyword Match)
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                    {detail.similar_problems.map((sp) => (
                      <button
                        key={sp.id}
                        type="button"
                        onClick={() => openProblem(sp.id)}
                        className="text-left p-2.5 rounded-xl bg-slate-900 border border-slate-800 hover:border-cyan-500/40 cursor-pointer"
                      >
                        <div className="text-xs font-medium text-white truncate">{sp.title}</div>
                        <div className="text-[11px] text-slate-400 flex justify-between mt-0.5">
                          <span>{sp.topic}</span>
                          <span className="text-cyan-300 tabular-nums">{Math.round(sp.similarity * 100)}%</span>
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
