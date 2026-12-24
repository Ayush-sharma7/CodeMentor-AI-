import React, { useEffect, useState } from 'react'
import Editor from '@monaco-editor/react'
import {
  Play,
  CheckCircle2,
  XCircle,
  Loader2,
  ShieldCheck,
  Sparkles,
  RotateCcw,
  Copy,
  Check,
} from 'lucide-react'
import { api } from '../api.js'

export default function PlaygroundView({ initialCode, initialProblemId, onAskAI, onRefreshDashboard }) {
  const [problems, setProblems] = useState([])
  const [selectedProblemId, setSelectedProblemId] = useState(initialProblemId || '')
  const [code, setCode] = useState(
    initialCode ||
      `# Welcome to CodeMentor AI Sandbox Playground!\n# Write any Python code or select a DSA problem above to run test cases.\n\ndef greet(name):\n    return f"Hello {name}, ready to master DSA?"\n\nprint(greet("Coder"))\n`
  )
  const [running, setRunning] = useState(false)
  const [output, setOutput] = useState(null)
  const [copied, setCopied] = useState(false)

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    api.problems().then((r) => setProblems(r.problems || [])).catch(() => {})
  }, [])

  useEffect(() => {
    if (initialProblemId) {
      loadProblem(initialProblemId)
    }
  }, [initialProblemId])

  useEffect(() => {
    if (initialCode && !initialProblemId) {
      setSelectedProblemId('')
      setCode(initialCode)
      setOutput(null)
    }
  }, [initialCode, initialProblemId])

  const loadProblem = async (pid) => {
    setSelectedProblemId(pid)
    setOutput(null)
    if (!pid) return
    const res = await api.problem(pid)
    if (res?.problem) setCode(res.problem.starter_code)
  }

  const handleRun = async () => {
    setRunning(true)
    try {
      const res = await api.runCode({
        code,
        language: 'python',
        problem_id: selectedProblemId || null,
      })
      setOutput(res)
      if (selectedProblemId) onRefreshDashboard?.()
    } catch (e) {
      setOutput({ status: 'Error', stderr: e.message, stdout: '', runtime_ms: 0 })
    } finally {
      setRunning(false)
    }
  }

  const activeProblem = problems.find((p) => p.id === selectedProblemId)

  return (
    <div className="space-y-4">
      <div className="glass-card rounded-2xl p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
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
          <span className="inline-flex items-center gap-1.5 text-[11px] text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 px-2.5 py-1 rounded-full">
            <ShieldCheck className="w-3.5 h-3.5" />
            Isolated AST-Guarded Sandbox
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={copyCode}
            className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer"
            title="Copy code"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
          <button
            onClick={() => onAskAI?.(code, 'debug', output?.stderr || '')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-300 border border-indigo-500/30 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Ask AI Mentor
          </button>
          <button
            onClick={() => (activeProblem ? setCode(activeProblem.starter_code) : setOutput(null))}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 cursor-pointer"
            title="Reset"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
          <button
            onClick={handleRun}
            disabled={running}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-xl text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 shadow-lg shadow-emerald-500/20 cursor-pointer"
          >
            {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
            {selectedProblemId ? 'Run & Submit Tests' : 'Run Code'}
            <span className="hidden sm:inline text-[10px] opacity-70 ml-0.5">(Ctrl+↵)</span>
          </button>
        </div>
      </div>

      {activeProblem && (
        <div className="glass-card rounded-2xl px-4 py-3 text-xs text-slate-300">
          <strong className="text-white">{activeProblem.title}:</strong> {activeProblem.description}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div
          className="xl:col-span-2 glass-card rounded-2xl overflow-hidden h-[480px]"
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
            theme="vs-dark"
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

        {/* Console & Test Case Output */}
        <div className="glass-card rounded-2xl p-4 flex flex-col max-h-[480px] overflow-y-auto space-y-3">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Execution Output
            </span>
            {output && (
              <span className="text-[11px] text-slate-400">
                {output.runtime_ms}ms • {output.sandbox_mode}
              </span>
            )}
          </div>

          {!output ? (
            <p className="text-xs text-slate-500 py-10 text-center">
              Click <strong>Run Code</strong> to execute inside the sandbox.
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
                  {output.status === 'Passed' ? (
                    <CheckCircle2 className="w-4 h-4" />
                  ) : (
                    <XCircle className="w-4 h-4" />
                  )}
                  Status: {output.status}
                </span>
                {typeof output.total === 'number' && (
                  <span>
                    {output.passed}/{output.total} passed
                  </span>
                )}
              </div>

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
            </>
          )}
        </div>
      </div>
    </div>
  )
}
