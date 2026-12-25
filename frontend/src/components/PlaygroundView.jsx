import React, { useEffect, useState } from 'react'
import Editor from '@monaco-editor/react'
import {
  Play,
  CheckCircle2,
  XCircle,
  Loader2,
  ShieldCheck,
  ShieldAlert,
  Sparkles,
  RotateCcw,
  Copy,
  Check,
  Download,
  Trash2,
  Terminal,
  Bookmark,
} from 'lucide-react'
import { api } from '../api.js'

const DEFAULT_PLAYGROUND = `# Welcome to CodeMentor AI Python Sandbox!
# Try custom input below or select a DSA problem to run automated test cases.

def greet(name):
    return f"Hello {name}, ready to master Python & DSA?"

print(greet("Coder"))
`

export default function PlaygroundView({
  initialCode,
  initialProblemId,
  theme = 'dark',
  health,
  onAskAI,
  onRefreshDashboard,
}) {
  const [problems, setProblems] = useState([])
  const [selectedProblemId, setSelectedProblemId] = useState(initialProblemId || '')
  const [code, setCode] = useState(() => {
    if (initialCode) return initialCode
    try {
      return localStorage.getItem('cm_playground_draft') || DEFAULT_PLAYGROUND
    } catch {
      return DEFAULT_PLAYGROUND
    }
  })
  const [stdin, setStdin] = useState('')
  const [showStdin, setShowStdin] = useState(false)
  const [running, setRunning] = useState(false)
  const [output, setOutput] = useState(null)
  const [copied, setCopied] = useState(false)
  const [savedMsg, setSavedMsg] = useState('')

  const saveSnippet = async () => {
    if (!code.trim()) return
    try {
      await api.snippets.create({
        title: activeProblem ? `${activeProblem.title} Solution` : 'Playground Snippet',
        topic: activeProblem?.topic || 'Python',
        code,
        notes: output?.status ? `Last run: ${output.status}` : '',
      })
      setSavedMsg('Saved!')
      setTimeout(() => setSavedMsg(''), 1800)
      onRefreshDashboard?.()
    } catch {
      setSavedMsg('Error')
    }
  }

  useEffect(() => {
    api.problems().then((r) => setProblems(r.problems || [])).catch(() => {})
  }, [])

  useEffect(() => {
    if (initialProblemId) loadProblem(initialProblemId)
  }, [initialProblemId])

  useEffect(() => {
    if (initialCode && !initialProblemId) {
      setSelectedProblemId('')
      setCode(initialCode)
      setOutput(null)
    }
  }, [initialCode, initialProblemId])

  useEffect(() => {
    if (!selectedProblemId) {
      try {
        localStorage.setItem('cm_playground_draft', code)
      } catch {
        // ignore storage errors
      }
    }
  }, [code, selectedProblemId])

  const loadProblem = async (pid) => {
    setSelectedProblemId(pid)
    setOutput(null)
    if (!pid) return
    const res = await api.problem(pid)
    if (res?.problem) setCode(res.problem.starter_code)
  }

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      // ignore
    }
  }

  const downloadCode = () => {
    const blob = new Blob([code], { type: 'text/x-python;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = selectedProblemId ? `${selectedProblemId}.py` : 'playground.py'
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleRun = async () => {
    setRunning(true)
    try {
      const res = await api.runCode({
        code,
        stdin: selectedProblemId ? '' : stdin,
        language: 'python',
        problem_id: selectedProblemId || null,
      })
      setOutput(res)
      if (selectedProblemId) onRefreshDashboard?.()
    } catch (e) {
      setOutput({ status: 'Error', stderr: e.message, error_summary: e.message, stdout: '', runtime_ms: 0 })
    } finally {
      setRunning(false)
    }
  }

  const activeProblem = problems.find((p) => p.id === selectedProblemId)
  const isHardIsolated = !!health?.sandbox_isolated

  return (
    <div className="space-y-4">
      <div className="glass-card rounded-2xl p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={selectedProblemId}
            onChange={(e) => loadProblem(e.target.value)}
            className="bg-slate-900 border border-slate-700 text-xs text-slate-100 rounded-xl px-3 py-2 outline-none focus:border-indigo-400"
          >
            <option value="">Free Sandbox Mode (Custom Python)</option>
            {problems.map((p) => (
              <option key={p.id} value={p.id}>
                [{p.difficulty}] {p.title} ({p.topic})
              </option>
            ))}
          </select>

          <span
            title={health?.sandbox_note || ''}
            className={`inline-flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-full border ${
              isHardIsolated
                ? 'text-emerald-300 bg-emerald-500/10 border-emerald-500/25'
                : 'text-amber-300 bg-amber-500/10 border-amber-500/25'
            }`}
          >
            {isHardIsolated ? <ShieldCheck className="w-3.5 h-3.5" /> : <ShieldAlert className="w-3.5 h-3.5" />}
            {isHardIsolated ? `Isolated (${health?.sandbox_mode})` : 'Trusted Dev Only (Not Isolated)'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {!selectedProblemId && (
            <button
              onClick={() => setShowStdin((v) => !v)}
              className={`inline-flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-medium border cursor-pointer ${
                showStdin
                  ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30'
                  : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
              }`}
            >
              <Terminal className="w-3.5 h-3.5" /> Stdin
            </button>
          )}
          <button
            onClick={saveSnippet}
            className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-medium bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-700 cursor-pointer"
            title="Save to Snippets"
          >
            <Bookmark className="w-3.5 h-3.5" />
            {savedMsg || 'Save'}
          </button>
          <button
            onClick={copyCode}
            className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer"
            title="Copy code"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
          </button>
          <button
            onClick={downloadCode}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 cursor-pointer"
            title="Download .py"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setCode('')}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-rose-300 border border-slate-700 cursor-pointer"
            title="Clear editor"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => (activeProblem ? setCode(activeProblem.starter_code) : setCode(DEFAULT_PLAYGROUND))}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 cursor-pointer"
            title="Reset code"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => onAskAI?.(code, 'debug', output?.stderr || '')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-300 border border-indigo-500/30 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Ask AI
          </button>
          <button
            onClick={handleRun}
            disabled={running}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 cursor-pointer"
          >
            {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
            {selectedProblemId ? 'Run Tests' : 'Run'}
            <span className="hidden sm:inline text-[10px] opacity-70">(Ctrl+↵)</span>
          </button>
        </div>
      </div>

      {activeProblem && (
        <div className="glass-card rounded-2xl px-4 py-3 text-xs text-slate-300">
          <strong className="text-white">{activeProblem.title}:</strong> {activeProblem.description}
        </div>
      )}

      {showStdin && !selectedProblemId && (
        <div className="glass-card rounded-2xl p-3 space-y-1.5">
          <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Custom Standard Input (fed to `input()`)
          </label>
          <textarea
            rows={2}
            value={stdin}
            onChange={(e) => setStdin(e.target.value)}
            placeholder="Example: 42"
            className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-slate-100 outline-none focus:border-cyan-400"
          />
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div
          className="xl:col-span-2 glass-card rounded-2xl overflow-hidden h-[340px] lg:h-[480px]"
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !running) {
              e.preventDefault()
              handleRun()
            }
          }}
        >
          <Editor
            height="100%"
            language="python"
            theme={theme === 'light' ? 'light' : 'vs-dark'}
            value={code}
            onChange={(v) => setCode(v || '')}
            options={{
              fontSize: 14,
              minimap: { enabled: false },
              scrollBeyondLastLine: false,
              padding: { top: 14 },
              automaticLayout: true,
            }}
          />
        </div>

        {/* Output Panel */}
        <div className="glass-card rounded-2xl p-4 flex flex-col max-h-[480px] overflow-y-auto space-y-3">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Execution Output
            </span>
            <div className="flex items-center gap-2">
              {output && (
                <>
                  <span className="text-[11px] text-slate-400">{output.runtime_ms}ms</span>
                  <button
                    onClick={() => setOutput(null)}
                    className="text-[11px] text-slate-500 hover:text-slate-200 cursor-pointer"
                  >
                    Clear
                  </button>
                </>
              )}
            </div>
          </div>

          {!output ? (
            <p className="text-xs text-slate-500 py-10 text-center">
              Click <strong>Run</strong> (or press <kbd className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700">Ctrl+Enter</kbd>) to execute Python code.
            </p>
          ) : (
            <>
              <div
                className={`p-3 rounded-xl border text-xs font-semibold flex items-center justify-between ${
                  output.status === 'Passed'
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                    : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  {output.status === 'Passed' ? <CheckCircle2 className="w-4 h-4" /> : <XCircle className="w-4 h-4" />}
                  {output.status}
                </span>
                {typeof output.total === 'number' && (
                  <span>{output.passed}/{output.total} passed</span>
                )}
              </div>

              {output.error_summary && (
                <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200">
                  <strong>Error:</strong> {output.error_summary}
                </div>
              )}

              {output.results?.length > 0 && (
                <div className="space-y-2">
                  {output.results.map((tc) => (
                    <div
                      key={tc.index}
                      className={`p-2.5 rounded-xl border text-xs font-mono ${
                        tc.passed
                          ? 'bg-emerald-500/5 border-emerald-500/20 text-emerald-200'
                          : 'bg-rose-500/5 border-rose-500/20 text-rose-200'
                      }`}
                    >
                      <div className="font-sans font-semibold flex justify-between mb-1">
                        <span>Test Case #{tc.index}</span>
                        <span>{tc.passed ? 'PASS' : 'FAIL'}</span>
                      </div>
                      <div className="text-slate-300">args: {JSON.stringify(tc.args)}</div>
                      <div className="text-slate-300">expected: {JSON.stringify(tc.expected)}</div>
                      {tc.error ? (
                        <div className="text-rose-300">error: {tc.error}</div>
                      ) : (
                        <div>actual: {JSON.stringify(tc.actual)}</div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {output.stdout && (
                <div>
                  <p className="text-[11px] text-slate-400 mb-1">STDOUT</p>
                  <pre className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs font-mono text-emerald-200 whitespace-pre-wrap">
                    {output.stdout}
                  </pre>
                </div>
              )}

              {output.stderr && (
                <div>
                  <p className="text-[11px] text-rose-300 mb-1">STDERR</p>
                  <pre className="p-3 rounded-xl bg-rose-950/30 border border-rose-500/30 text-xs font-mono text-rose-200 whitespace-pre-wrap">
                    {output.stderr}
                  </pre>
                  <button
                    onClick={() => onAskAI?.(code, 'debug', output.stderr)}
                    className="mt-2 w-full py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-200 text-xs font-medium cursor-pointer"
                  >
                    Explain & Fix This Error with AI
                  </button>
                </div>
              )}

              {output.persisted === false && (
                <p className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-lg px-2.5 py-1.5">
                  Guest run — sign in to save this submission and update your mastery progress.
                </p>
              )}

              <p className="text-[10px] text-slate-500 pt-1 border-t border-slate-800">
                Backend: {output.sandbox_mode}
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
