import React, { useEffect, useState } from 'react'
import Editor from '@monaco-editor/react'
import {
  Sparkles,
  Bug,
  Zap,
  FileCode2,
  TestTube2,
  BookOpen,
  ClipboardCheck,
  ChevronRight,
  CheckCircle2,
  AlertTriangle,
  Upload,
  Play,
  Loader2,
  Cpu,
  Copy,
  Check,
  Download,
  Trash2,
  RotateCcw,
  MessageSquare,
  Send,
  ShieldAlert,
  Bookmark,
  History,
} from 'lucide-react'
import { api } from '../api.js'

const DEFAULT_PYTHON_SNIPPET = `def binary_search(nums, target):
    left, right = 0, len(nums) - 1
    while left <= right:
        mid = (left + right) // 2
        if nums[mid] == target:
            return mid
        elif nums[mid] < target:
            left = mid
        else:
            right = mid
    return -1

print(binary_search([1, 3, 5, 7, 9], 8))
`

const MODES = [
  { id: 'explain', label: 'Explain', icon: BookOpen },
  { id: 'debug', label: 'Debug', icon: Bug },
  { id: 'optimize', label: 'Optimize', icon: Zap },
  { id: 'review', label: 'Code Review', icon: ClipboardCheck },
  { id: 'testcases', label: 'Test Cases', icon: TestTube2 },
  { id: 'generate', label: 'Generate', icon: FileCode2 },
]

const LEVELS = ['beginner', 'intermediate', 'advanced']

function downloadPythonFile(content, filename = 'codementor_snippet.py') {
  const blob = new Blob([content], { type: 'text/x-python;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export default function AssistantView({
  initialCode,
  initialMode,
  initialError,
  theme = 'dark',
  isAdmin = false,
  onOpenInPlayground,
  onRefreshDashboard,
}) {
  const [presets, setPresets] = useState([])
  const [mode, setMode] = useState(initialMode || 'debug')
  const [level, setLevel] = useState('beginner')
  const [errorContext, setErrorContext] = useState(initialError || '')
  const [code, setCode] = useState(() => {
    if (initialCode) return initialCode
    try {
      return localStorage.getItem('cm_assistant_draft') || DEFAULT_PYTHON_SNIPPET
    } catch {
      return DEFAULT_PYTHON_SNIPPET
    }
  })
  const [prompt, setPrompt] = useState('Write a Python function to check if a string is a palindrome using two pointers')
  const [loading, setLoading] = useState(false)
  const [streamText, setStreamText] = useState('')
  const [streamStep, setStreamStep] = useState('')
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [revealedHints, setRevealedHints] = useState(1)
  const [kbOpen, setKbOpen] = useState(false)
  const [kbDocs, setKbDocs] = useState([])
  const [kbTitle, setKbTitle] = useState('')
  const [kbContent, setKbContent] = useState('')
  const [kbMsg, setKbMsg] = useState('')
  const [copied, setCopied] = useState(false)
  const [chatInput, setChatInput] = useState('')
  const [chatMessages, setChatMessages] = useState([])
  const [chatLoading, setChatLoading] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [historyQuery, setHistoryQuery] = useState('')
  const [historyItems, setHistoryItems] = useState([])
  const [savedNotice, setSavedNotice] = useState('')

  const loadHistory = async (q = historyQuery) => {
    try {
      const r = await api.assistantHistory(20, q)
      setHistoryItems(r.history || [])
    } catch {
      // ignore
    }
  }

  const saveSnippet = async (snippetCode, defaultTitle) => {
    if (!snippetCode?.trim()) return
    try {
      await api.snippets.create({
        title: defaultTitle || `${mode} snippet`,
        topic: result?.analysis?.detected_topics?.[0] || 'Python',
        code: snippetCode,
        notes: `Saved from AI Workspace (${mode})`,
      })
      setSavedNotice('Saved to Snippets!')
      setTimeout(() => setSavedNotice(''), 2000)
      onRefreshDashboard?.()
    } catch {
      setSavedNotice('Failed to save')
    }
  }

  useEffect(() => {
    api.presets().then((r) => setPresets(r.presets || [])).catch(() => {})
    api.knowledge().then((r) => setKbDocs(r.documents || [])).catch(() => {})
  }, [])

  useEffect(() => {
    if (initialCode) setCode(initialCode)
  }, [initialCode])

  useEffect(() => {
    try {
      localStorage.setItem('cm_assistant_draft', code)
    } catch {
      // ignore storage errors
    }
  }, [code])

  useEffect(() => {
    if (initialMode) setMode(initialMode)
  }, [initialMode])

  useEffect(() => {
    setErrorContext(initialError || '')
  }, [initialError])

  const handleAnalyze = async (overrideMode) => {
    const activeMode = overrideMode || mode
    setMode(activeMode)
    setLoading(true)
    setError('')
    setStreamText('')
    setStreamStep('Connecting to AI mentor...')
    setRevealedHints(1)
    try {
      const payload = {
        mode: activeMode,
        code: activeMode === 'generate' ? '' : code,
        prompt: activeMode === 'generate' ? prompt : '',
        language: 'python',
        error_output: activeMode === 'debug' ? errorContext : '',
        level,
      }
      const finalRes = await api.assistantStream(payload, (evt) => {
        if (evt.type === 'status') setStreamStep(evt.step)
        else if (evt.type === 'trace') setStreamStep(`Running: ${evt.trace.step}`)
        else if (evt.type === 'delta') setStreamText((prev) => prev + evt.text)
        else if (evt.type === 'reset') setStreamText('')
        else if (evt.type === 'done' && evt.result) setResult(evt.result)
      })
      if (finalRes) setResult(finalRes)
      onRefreshDashboard?.()
    } catch (e) {
      setError(e.message || 'Failed to reach AI backend.')
    } finally {
      setLoading(false)
      setStreamStep('')
    }
  }

  const handleUploadKb = async (e) => {
    e.preventDefault()
    if (!kbTitle.trim() || !kbContent.trim()) return
    try {
      const res = await api.addKnowledge(kbTitle, kbContent)
      setKbDocs(res.documents || [])
      setKbMsg(`Indexed "${res.source}" — ${res.total_chunks} total RAG chunks ready!`)
      setKbTitle('')
      setKbContent('')
    } catch (err) {
      setKbMsg(err.message)
    }
  }

  const copyImproved = async () => {
    if (!result?.improved_code) return
    try {
      await navigator.clipboard.writeText(result.improved_code)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      // clipboard denied
    }
  }

  const sendFollowUp = async (e) => {
    e.preventDefault()
    const q = chatInput.trim()
    if (!q || chatLoading) return
    const nextHistory = [...chatMessages, { role: 'user', content: q }]
    setChatMessages(nextHistory)
    setChatInput('')
    setChatLoading(true)
    try {
      const res = await api.chat({
        question: q,
        code: mode === 'generate' ? result?.improved_code || '' : code,
        language: 'python',
        history: nextHistory,
      })
      setChatMessages([
        ...nextHistory,
        {
          role: 'assistant',
          content: res.reply,
          ai_unavailable: !!res.ai_unavailable,
          ai_error: res.ai_error || '',
        },
      ])
    } catch (err) {
      setChatMessages([...nextHistory, { role: 'assistant', content: `Error: ${err.message}` }])
    } finally {
      setChatLoading(false)
    }
  }

  return (
    <div className="space-y-4">
      {/* Mode + Level Toolbar */}
      <div className="glass-card rounded-2xl p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {MODES.map((m) => {
            const Icon = m.icon
            const active = mode === m.id
            return (
              <button
                key={m.id}
                onClick={() => handleAnalyze(m.id)}
                disabled={loading}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition cursor-pointer ${
                  active
                    ? 'bg-indigo-500/20 text-indigo-200 border-indigo-400/50'
                    : 'bg-slate-900/70 text-slate-300 border-slate-700/70 hover:bg-slate-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {m.label}
              </button>
            )
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl p-0.5 bg-slate-900 border border-slate-700">
            {LEVELS.map((lvl) => (
              <button
                key={lvl}
                onClick={() => setLevel(lvl)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium capitalize transition cursor-pointer ${
                  level === lvl ? 'bg-indigo-500 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {lvl}
              </button>
            ))}
          </div>

          <span className="text-[11px] font-semibold px-2.5 py-1.5 rounded-lg bg-emerald-500/10 text-emerald-300 border border-emerald-500/25">
            Python 3
          </span>

          <button
            onClick={() => {
              const next = !historyOpen
              setHistoryOpen(next)
              if (next) loadHistory(historyQuery)
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-800 text-slate-200 border border-slate-700 hover:bg-slate-700 transition cursor-pointer"
          >
            <History className="w-3.5 h-3.5" />
            History
          </button>

          <button
            onClick={() => setKbOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-cyan-500/10 text-cyan-300 border border-cyan-500/30 hover:bg-cyan-500/20 transition cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            RAG ({kbDocs.length})
          </button>
        </div>
      </div>

      {savedNotice && (
        <div className="px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs w-fit">
          {savedNotice}
        </div>
      )}

      {historyOpen && (
        <div className="glass-card rounded-2xl p-4 space-y-3 border-indigo-500/30">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-semibold text-white">Search Previous AI Conversations</h4>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                loadHistory(historyQuery)
              }}
              className="flex gap-2"
            >
              <input
                value={historyQuery}
                onChange={(e) => setHistoryQuery(e.target.value)}
                placeholder="Search keyword or mode..."
                className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-1 text-xs text-white outline-none focus:border-indigo-400"
              />
              <button type="submit" className="px-3 py-1 rounded-lg bg-indigo-500 text-xs text-white cursor-pointer">
                Search
              </button>
            </form>
          </div>
          {historyItems.length === 0 ? (
            <p className="text-xs text-slate-400">No matching AI sessions found.</p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-44 overflow-y-auto pr-1">
              {historyItems.map((it) => (
                <div key={it.id} className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 text-xs">
                  <div className="flex justify-between mb-1">
                    <span className="capitalize font-semibold text-indigo-300">{it.mode}</span>
                    <span className="text-[10px] text-slate-500">{String(it.created_at).slice(0, 10)}</span>
                  </div>
                  <p className="text-slate-300 truncate">{it.preview}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Collapsible Knowledge Base Upload Panel */}
      {kbOpen && (
        <div className="glass-card rounded-2xl p-4 border-cyan-500/30">
          <div className="flex flex-col md:flex-row gap-4">
            <div className="flex-1">
              <h4 className="text-sm font-semibold text-white mb-1">
                {isAdmin ? 'Add Custom Python Notes to RAG' : 'Indexed RAG Knowledge Base'}
              </h4>
              {isAdmin ? (
                <>
                  <p className="text-xs text-slate-400 mb-3">
                    Upload `.md` or `.txt` study notes — indexed immediately by the TF-IDF RAG engine (admin-only).
                  </p>
                  <form onSubmit={handleUploadKb} className="space-y-2">
                    <input
                      value={kbTitle}
                      onChange={(e) => setKbTitle(e.target.value)}
                      placeholder="Note title (e.g., sorting_notes.md)"
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 outline-none focus:border-cyan-400"
                    />
                    <textarea
                      value={kbContent}
                      onChange={(e) => setKbContent(e.target.value)}
                      rows={3}
                      placeholder="# Heading&#10;Paste concept notes, pitfalls, or formulas..."
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 outline-none focus:border-cyan-400"
                    />
                    <div className="flex items-center gap-3">
                      <button
                        type="submit"
                        className="px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs cursor-pointer"
                      >
                        Index into RAG
                      </button>
                      {kbMsg && <span className="text-xs text-emerald-300">{kbMsg}</span>}
                    </div>
                  </form>
                </>
              ) : (
                <p className="text-xs text-slate-400">
                  Every AI explanation and debug response cites sections retrieved from these verified Python & DSA guides. Uploading new documents requires administrator privileges.
                </p>
              )}
            </div>
            <div className="md:w-64">
              <p className="text-xs font-semibold text-slate-300 mb-2">Indexed Guides</p>
              <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                {kbDocs.map((d) => (
                  <div key={d.name} className="flex justify-between text-xs bg-slate-900/80 border border-slate-800 rounded-lg px-2.5 py-1.5">
                    <span className="truncate text-slate-200">{d.name}</span>
                    <span className="text-cyan-300 ml-2 shrink-0">{d.chunks}c</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Main Split Workspace: Editor | Mentor */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* Left Pane: Python Editor / Prompt */}
        <div className="glass-card rounded-2xl overflow-hidden flex flex-col">
          <div className="px-4 py-2.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-900/70">
            <span className="text-xs font-semibold text-slate-200">
              {mode === 'generate' ? 'Natural Language Prompt' : 'Python Code Editor'}
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {mode !== 'generate' && presets.map((p) => (
                <button
                  key={p.id}
                  onClick={() => {
                    setCode(p.code)
                    setMode(p.mode)
                  }}
                  className="text-[11px] px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 cursor-pointer"
                >
                  {p.title.split('(')[0].trim()}
                </button>
              ))}
              {mode !== 'generate' && (
                <>
                  <button
                    onClick={() => downloadPythonFile(code, 'codementor_workspace.py')}
                    className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 cursor-pointer"
                    title="Download .py"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => setCode(DEFAULT_PYTHON_SNIPPET)}
                    className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 cursor-pointer"
                    title="Reset preset"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => setCode('')}
                    className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-rose-300 border border-slate-700 cursor-pointer"
                    title="Clear editor"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </div>
          </div>

          {mode === 'generate' ? (
            <div className="p-4 flex-1 flex flex-col gap-3 min-h-[440px]">
              <textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                rows={8}
                placeholder="Describe the Python function or algorithm you want to build..."
                className="w-full flex-1 bg-slate-900 border border-slate-700 rounded-xl p-3 text-sm text-slate-100 outline-none focus:border-indigo-400 resize-none"
              />
              <div className="flex flex-wrap gap-1.5">
                {['Binary search in sorted array', 'Palindrome using two pointers', 'Fibonacci with DP', 'Check prime number', 'Two Sum with HashMap'].map((idea) => (
                  <button
                    key={idea}
                    onClick={() => setPrompt(idea)}
                    className="text-xs px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                  >
                    {idea}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="h-[440px]">
              <Editor
                height="100%"
                language="python"
                theme={theme === 'light' ? 'light' : 'vs-dark'}
                value={code}
                onChange={(v) => setCode(v || '')}
                options={{
                  fontSize: 13,
                  minimap: { enabled: false },
                  scrollBeyondLastLine: false,
                  padding: { top: 14 },
                  automaticLayout: true,
                }}
              />
            </div>
          )}

          {errorContext && mode === 'debug' && (
            <div className="mx-4 mt-3 px-3 py-2 rounded-lg bg-rose-500/10 border border-rose-500/30 text-[11px] text-rose-200 flex items-start justify-between gap-2">
              <div className="font-mono truncate">Runtime error attached: {errorContext}</div>
              <button onClick={() => setErrorContext('')} className="text-rose-300 hover:text-white shrink-0 cursor-pointer">
                ✕
              </button>
            </div>
          )}

          <div className="px-4 py-3 border-t border-slate-800 flex items-center justify-between bg-slate-900/60">
            <button
              onClick={() => onOpenInPlayground?.(code)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 text-emerald-400" />
              Test in Playground
            </button>
            <button
              onClick={() => handleAnalyze(mode)}
              disabled={loading}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-xl text-xs font-semibold bg-indigo-500 hover:bg-indigo-400 disabled:opacity-60 text-white cursor-pointer"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              Run Mentor ({mode})
            </button>
          </div>
        </div>

        {/* Right Pane: Structured 7-Step AI Mentor */}
        <div className="glass-card rounded-2xl p-5 overflow-y-auto max-h-[580px] space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-xs">
              {error}
            </div>
          )}

          {!result && !loading && (
            <div className="h-full flex flex-col items-center justify-center text-center py-16 px-6">
              <div className="w-12 h-12 rounded-2xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center mb-3">
                <Sparkles className="w-6 h-6 text-indigo-300" />
              </div>
              <h3 className="text-base font-semibold text-white">Python AI Coding Mentor</h3>
              <p className="text-xs text-slate-400 mt-1.5 max-w-sm">
                Choose a mode and explanation level above. Every response follows a structured 7-step flow grounded in AST analysis and RAG guides.
              </p>
            </div>
          )}

          {loading && (
            <div className="py-12 px-4 space-y-4">
              <div className="flex items-center gap-2.5 text-sm text-indigo-300">
                <Loader2 className="w-5 h-5 animate-spin" />
                <span>{streamStep || 'Thinking...'}</span>
              </div>
              {streamText && (
                <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 text-sm text-slate-200 leading-relaxed">
                  {streamText.replace(/\*\*/g, '')}
                </div>
              )}
              <div className="space-y-2">
                <div className="skeleton h-10 w-full" />
                <div className="skeleton h-10 w-5/6" />
              </div>
            </div>
          )}

          {result && !loading && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-indigo-300">
                    {result.mode} • {result.level || level}
                  </span>
                  {result.verification_status === 'generated' && (
                    <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                      <ShieldAlert className="w-3 h-3" /> Generated (untested)
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  {result.usage && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 border border-slate-700">
                      ~{result.usage.total_tokens} tok
                    </span>
                  )}
                  {result.ai_unavailable ? (
                    <span
                      title={result.ai_error || 'Live AI model was unavailable; showing offline fallback analysis.'}
                      className="inline-flex items-center gap-1 text-[11px] px-2.5 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/35 text-rose-200 font-medium"
                    >
                      <AlertTriangle className="w-3 h-3" />
                      AI unavailable
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[11px] px-2.5 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-slate-300">
                      <Cpu className="w-3 h-3 text-cyan-300" />
                      {result.provider === 'gemini' ? 'Gemini Live' : 'Smart AIML'}
                    </span>
                  )}
                </div>
              </div>

              {/* Summary */}
              <div className="rounded-xl bg-slate-900/90 border border-slate-700/70 p-4">
                <p className="text-sm text-slate-100 leading-relaxed whitespace-pre-wrap">
                  {result.summary.replace(/\*\*/g, '')}
                </p>
                {result.current_complexity && (
                  <div className="flex flex-wrap gap-2 mt-3 text-xs">
                    <span className="px-2.5 py-1 rounded-lg bg-slate-800 text-slate-300 border border-slate-700">
                      Current: <strong>{result.current_complexity.time}</strong> / {result.current_complexity.space}
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-300 border border-emerald-500/30">
                      Target: <strong>{result.optimized_complexity?.time}</strong> / {result.optimized_complexity?.space}
                    </span>
                  </div>
                )}
              </div>

              {/* 7-Step Tutor Workflow */}
              {result.tutor_steps?.length > 0 && (
                <details className="rounded-xl bg-slate-900/60 border border-slate-800 p-3" open={mode === 'explain' || mode === 'review'}>
                  <summary className="text-xs font-semibold uppercase tracking-wider text-slate-300 cursor-pointer">
                    7-Step Mentor Breakdown
                  </summary>
                  <div className="mt-2.5 space-y-1.5">
                    {result.tutor_steps.map((st) => (
                      <div key={st.id} className="text-xs flex gap-2">
                        <span className="text-indigo-300 font-semibold shrink-0">{st.id}.</span>
                        <div>
                          <span className="font-medium text-slate-200">{st.title}: </span>
                          <span className="text-slate-400">{st.content}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </details>
              )}

              {/* Progressive Hint Ladder */}
              {result.hints?.length > 0 && (
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                      Progressive Hints
                    </h4>
                    {revealedHints < result.hints.length && (
                      <button
                        onClick={() => setRevealedHints((h) => h + 1)}
                        className="text-xs text-indigo-300 hover:text-indigo-200 inline-flex items-center gap-0.5 cursor-pointer"
                      >
                        Reveal Hint {revealedHints + 1} <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="space-y-2">
                    {result.hints.slice(0, revealedHints).map((hint, idx) => (
                      <div
                        key={idx}
                        className="p-3 rounded-xl bg-indigo-500/10 border border-indigo-500/25 text-xs text-slate-100"
                      >
                        <span className="font-semibold text-indigo-300 mr-1.5">Hint {idx + 1}:</span>
                        {hint.replace(/\*\*/g, '')}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* AST Findings */}
              {result.analysis?.findings?.length > 0 && (
                <div>
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
                    AST Static Findings ({result.analysis.findings.length})
                  </h4>
                  <div className="space-y-2">
                    {result.analysis.findings.map((f, i) => (
                      <div key={i} className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs space-y-1">
                        <div className="flex items-center gap-1.5 font-semibold text-amber-300">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          Line {f.line}: {f.category}
                        </div>
                        <p className="text-slate-200">{f.message}</p>
                        <p className="text-emerald-300">Fix: {f.fix}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Line-by-Line */}
              {result.mode === 'explain' && result.analysis?.line_explanations?.length > 0 && (
                <div>
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
                    Line-by-Line Breakdown
                  </h4>
                  <div className="space-y-1.5">
                    {result.analysis.line_explanations.map((le) => (
                      <div key={le.line} className="p-2.5 rounded-lg bg-slate-900/80 border border-slate-800 text-xs">
                        <div className="font-mono text-cyan-300 mb-0.5">
                          L{le.line}: {le.code}
                        </div>
                        <div className="text-slate-300">{le.explanation}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Test Cases */}
              {result.mode === 'testcases' && result.test_cases?.length > 0 && (
                <div>
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
                    Edge & Stress Test Cases
                  </h4>
                  <div className="space-y-2">
                    {result.test_cases.map((tc, i) => (
                      <div key={i} className="p-3 rounded-xl bg-slate-900 border border-slate-800 text-xs">
                        <div className="font-semibold text-cyan-300">{tc.name}</div>
                        <div className="font-mono text-slate-200 mt-0.5">{tc.input}</div>
                        <div className="text-slate-400 mt-0.5">{tc.focus}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Suggested Code */}
              {result.improved_code && (
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
                      {result.mode === 'generate' ? 'Generated Python Code' : 'Suggested Improved Code'}
                    </h4>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        onClick={() => saveSnippet(result.improved_code, `${result.mode} Python code`)}
                        className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-lg bg-slate-800 text-amber-300 border border-slate-700 hover:bg-slate-700 cursor-pointer"
                        title="Save to Snippets"
                      >
                        <Bookmark className="w-3 h-3" /> Save
                      </button>
                      <button
                        onClick={copyImproved}
                        className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-lg bg-slate-800 text-slate-200 border border-slate-700 hover:bg-slate-700 cursor-pointer"
                      >
                        {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                        {copied ? 'Copied' : 'Copy'}
                      </button>
                      <button
                        onClick={() => downloadPythonFile(result.improved_code, 'codementor_suggested.py')}
                        className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-lg bg-slate-800 text-slate-200 border border-slate-700 hover:bg-slate-700 cursor-pointer"
                      >
                        <Download className="w-3 h-3" /> .py
                      </button>
                      {result.mode !== 'generate' && (
                        <button
                          onClick={() => setCode(result.improved_code)}
                          className="text-xs px-2 py-1 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/25 cursor-pointer"
                        >
                          Apply
                        </button>
                      )}
                      <button
                        onClick={() => onOpenInPlayground?.(result.improved_code)}
                        className="text-xs px-2 py-1 rounded-lg bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 hover:bg-indigo-500/25 cursor-pointer"
                      >
                        Verify in Playground
                      </button>
                    </div>
                  </div>
                  <pre className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs font-mono text-emerald-200 overflow-x-auto">
                    {result.improved_code}
                  </pre>
                </div>
              )}

              {/* RAG Sources */}
              {result.rag_sources?.length > 0 && (
                <div>
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
                    RAG Retrieved Sources
                  </h4>
                  <div className="space-y-1.5">
                    {result.rag_sources.map((s) => (
                      <div key={s.id} className="p-2.5 rounded-lg bg-cyan-500/5 border border-cyan-500/20 text-xs">
                        <div className="flex justify-between font-medium text-cyan-300">
                          <span>{s.title}</span>
                          <span>score {s.score}</span>
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5">{s.source}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Agent Trace */}
              {result.agent_trace?.length > 0 && (
                <div className="pt-2 border-t border-slate-800">
                  <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2">
                    Agent Pipeline Trace
                  </h4>
                  <div className="space-y-1.5">
                    {result.agent_trace.map((t, i) => (
                      <div key={i} className="flex items-start gap-2 text-[11px] text-slate-400">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                        <div className="flex-1">
                          <span className="text-slate-200 font-medium">{t.step}</span>
                          <span className="ml-1.5">— {t.detail}</span>
                        </div>
                        <span className="text-slate-500 shrink-0">{t.ms}ms</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Follow-Up Socratic Chat */}
              <div className="pt-3 border-t border-slate-800 space-y-2.5">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-indigo-300 flex items-center gap-1.5">
                  <MessageSquare className="w-3.5 h-3.5" />
                  Follow-Up Socratic Q&A
                </h4>
                {chatMessages.length > 0 && (
                  <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                    {chatMessages.map((m, idx) => (
                      <div
                        key={idx}
                        className={`p-2.5 rounded-xl text-xs leading-relaxed ${
                          m.role === 'user'
                            ? 'bg-indigo-500/20 border border-indigo-500/30 text-indigo-100 ml-8'
                            : 'bg-slate-900 border border-slate-800 text-slate-200 mr-4'
                        }`}
                      >
                        {m.role === 'assistant' && m.ai_unavailable && (
                          <div className="mb-1.5">
                            <span
                              title={m.ai_error || 'Live AI model was unavailable; showing offline fallback.'}
                              className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/35 text-rose-200 font-medium"
                            >
                              <AlertTriangle className="w-3 h-3" />
                              AI unavailable
                            </span>
                          </div>
                        )}
                        {m.content.replace(/\*\*/g, '')}
                      </div>
                    ))}
                  </div>
                )}
                <form onSubmit={sendFollowUp} className="flex gap-2">
                  <input
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder="Ask a follow-up question about this code..."
                    className="flex-1 bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-100 outline-none focus:border-indigo-400"
                  />
                  <button
                    type="submit"
                    disabled={chatLoading || !chatInput.trim()}
                    className="px-3 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white cursor-pointer"
                  >
                    {chatLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  </button>
                </form>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
