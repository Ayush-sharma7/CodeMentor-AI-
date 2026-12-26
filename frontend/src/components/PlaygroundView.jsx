import React, { useCallback, useEffect, useRef, useState } from 'react'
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
  AlertTriangle,
} from 'lucide-react'
import { api } from '../api.js'
import { loadDraft, saveDraft } from '../draftStorage.js'
import { downloadTextFile } from '../utils.js'
import { useToast } from './ToastContext.jsx'

const DEFAULT_PLAYGROUND = `# Welcome to CodeMentor AI Python Sandbox!
# Try custom input below or select a DSA problem to run automated test cases.

def greet(name):
    return f"Hello {name}, ready to master Python & DSA?"

print(greet("Coder"))
`

export default function PlaygroundView({
  userId = null,
  initialCode,
  initialProblemId,
  theme = 'dark',
  health,
  onAskAI,
  onRefreshDashboard,
  onProblemChange,
}) {
  const toast = useToast()
  const [problems, setProblems] = useState([])
  const [loadingProblems, setLoadingProblems] = useState(true)
  const [problemsError, setProblemsError] = useState('')
  const [selectedProblemId, setSelectedProblemId] = useState(initialProblemId || '')
  const [activeProblemDetail, setActiveProblemDetail] = useState(null)
  const [loadingProblem, setLoadingProblem] = useState(false)
  const [problemError, setProblemError] = useState('')

  const [code, setCode] = useState(() => {
    if (initialCode) return initialCode
    return loadDraft(userId, 'playground', initialProblemId || '') ?? DEFAULT_PLAYGROUND
  })
  const [stdin, setStdin] = useState('')
  const [showStdin, setShowStdin] = useState(false)
  const [running, setRunning] = useState(false)
  const [output, setOutput] = useState(null)
  const [copied, setCopied] = useState(false)
  const [saving, setSaving] = useState(false)

  const problemReqRef = useRef(0)
  const problemAbortRef = useRef(null)
  const runInFlightRef = useRef(false)
  const mountedRef = useRef(true)
  const handleRunRef = useRef(null)
  const draftsRef = useRef(new Map())
  const selectedProblemIdRef = useRef(selectedProblemId)
  const initializedPropRef = useRef('')
  const prevUserIdRef = useRef(userId)

  useEffect(() => {
    selectedProblemIdRef.current = selectedProblemId
  }, [selectedProblemId])

  // Switch draft namespace cleanly when signing in, signing out, or switching accounts
  useEffect(() => {
    if (prevUserIdRef.current !== userId) {
      prevUserIdRef.current = userId
      draftsRef.current.clear()
      const pid = selectedProblemIdRef.current
      const stored = loadDraft(userId, 'playground', pid)
      if (stored !== null) {
        setCode(stored)
      } else if (!pid) {
        setCode(DEFAULT_PLAYGROUND)
      } else if (activeProblemDetail?.starter_code) {
        setCode(activeProblemDetail.starter_code)
      }
    }
  }, [userId, activeProblemDetail?.starter_code])

  const fetchProblems = useCallback(async () => {
    setLoadingProblems(true)
    setProblemsError('')
    try {
      const r = await api.problems()
      if (mountedRef.current) {
        setProblems(Array.isArray(r?.problems) ? r.problems : [])
      }
    } catch (err) {
      if (mountedRef.current) {
        setProblemsError(err?.message || 'Could not load DSA problem list.')
      }
    } finally {
      if (mountedRef.current) setLoadingProblems(false)
    }
  }, [])

  useEffect(() => {
    mountedRef.current = true
    fetchProblems()
    return () => {
      mountedRef.current = false
      problemAbortRef.current?.abort()
    }
  }, [fetchProblems])

  const loadProblem = useCallback(async (pid, { syncUrl = false } = {}) => {
    selectedProblemIdRef.current = pid

    const reqId = ++problemReqRef.current
    problemAbortRef.current?.abort()

    setSelectedProblemId(pid)
    initializedPropRef.current = pid
    setOutput(null)
    setProblemError('')
    if (syncUrl) onProblemChange?.(pid)

    if (!pid) {
      setActiveProblemDetail(null)
      setLoadingProblem(false)
      const savedSandbox = draftsRef.current.get('__sandbox__')
      setCode(typeof savedSandbox === 'string' ? savedSandbox : (loadDraft(userId, 'playground') ?? DEFAULT_PLAYGROUND))
      return
    }

    const ac = new AbortController()
    problemAbortRef.current = ac
    setLoadingProblem(true)

    try {
      const res = await api.problem(pid, { signal: ac.signal })
      if (!mountedRef.current || reqId !== problemReqRef.current) return
      if (res?.problem) {
        setActiveProblemDetail(res.problem)
        const existingDraft = draftsRef.current.get(pid) ?? loadDraft(userId, 'playground', pid)
        setCode(typeof existingDraft === 'string' ? existingDraft : res.problem.starter_code || '')
        setProblemError('')
      } else {
        setActiveProblemDetail(null)
        setProblemError('Problem details were not found in the response.')
      }
    } catch (err) {
      if (err?.name === 'AbortError' || !mountedRef.current || reqId !== problemReqRef.current) return
      setActiveProblemDetail(null)
      setProblemError(err?.message || 'Failed to load problem details.')
    } finally {
      if (mountedRef.current && reqId === problemReqRef.current) {
        setLoadingProblem(false)
      }
    }
  }, [onProblemChange, userId])

  useEffect(() => {
    if (initialProblemId && initialProblemId !== initializedPropRef.current) {
      initializedPropRef.current = initialProblemId
      loadProblem(initialProblemId)
    } else if (!initialProblemId) {
      initializedPropRef.current = ''
    }
  }, [initialProblemId, loadProblem])

  useEffect(() => {
    if (initialCode && !initialProblemId) {
      problemReqRef.current += 1
      problemAbortRef.current?.abort()
      draftsRef.current.set('__sandbox__', initialCode)
      setSelectedProblemId('')
      setActiveProblemDetail(null)
      setProblemError('')
      setLoadingProblem(false)
      setCode(initialCode)
      setOutput(null)
    }
  }, [initialCode, initialProblemId])

  // Persisting drafts only on explicit user edits avoids overwriting newly selected problems mid-load
  const handleCodeChange = (nextVal) => {
    const next = nextVal || ''
    const pid = selectedProblemIdRef.current
    draftsRef.current.set(pid || '__sandbox__', next)
    saveDraft(userId, 'playground', next, pid)
    setCode(next)
  }

  const activeProblem = activeProblemDetail || problems.find((p) => p.id === selectedProblemId) || null
  const isHardIsolated = !!health?.sandbox_isolated
  const isSandboxDisabled = health?.sandbox_mode === 'disabled'

  const saveSnippet = async () => {
    if (!code.trim() || saving) {
      if (!code.trim()) toast.warning('Write some Python code before saving a snippet.')
      return
    }
    setSaving(true)
    try {
      await api.snippets.create({
        title: activeProblem ? `${activeProblem.title} Solution` : 'Playground Snippet',
        topic: activeProblem?.topic || 'Python',
        code,
        notes: output?.status ? `Last run: ${output.status}` : '',
      })
      toast.success('Snippet saved to your library.')
      onRefreshDashboard?.()
    } catch (err) {
      toast.error(err?.message || 'Sign in to save snippets.')
    } finally {
      if (mountedRef.current) setSaving(false)
    }
  }

  const copyCode = async () => {
    if (!code.trim()) {
      toast.warning('Editor is empty — nothing to copy.')
      return
    }
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      toast.success('Code copied to clipboard.')
      setTimeout(() => {
        if (mountedRef.current) setCopied(false)
      }, 1800)
    } catch {
      toast.error('Could not copy to clipboard.')
    }
  }

  const downloadCode = () => {
    if (!code.trim()) {
      toast.warning('Editor is empty — nothing to download.')
      return
    }
    const filename = selectedProblemId ? `${selectedProblemId}.py` : 'playground.py'
    downloadTextFile(code, filename, 'text/x-python;charset=utf-8')
    toast.success(`Downloaded ${filename}`)
  }

  const resetCode = () => {
    const pid = selectedProblemIdRef.current
    const key = pid || '__sandbox__'
    if (activeProblem?.starter_code) {
      draftsRef.current.set(key, activeProblem.starter_code)
      saveDraft(userId, 'playground', activeProblem.starter_code, pid)
      setCode(activeProblem.starter_code)
      setOutput(null)
      toast.info(`Reset code to "${activeProblem.title}" starter template.`)
    } else {
      draftsRef.current.set(key, DEFAULT_PLAYGROUND)
      saveDraft(userId, 'playground', DEFAULT_PLAYGROUND, pid)
      setCode(DEFAULT_PLAYGROUND)
      setOutput(null)
      toast.info('Reset editor to default Python snippet.')
    }
  }

  const handleRun = useCallback(async () => {
    if (running || runInFlightRef.current || loadingProblem) return
    if (!code.trim()) {
      toast.warning('Please enter Python code before running.')
      setOutput({
        status: 'Error',
        stdout: '',
        stderr: 'Editor is empty. Write Python code and try again.',
        error_summary: 'Cannot run empty code.',
        runtime_ms: 0,
        sandbox_mode: health?.sandbox_mode || 'unknown',
      })
      return
    }

    runInFlightRef.current = true
    setRunning(true)
    try {
      const res = await api.runCode({
        code,
        stdin: selectedProblemId ? '' : stdin,
        language: 'python',
        problem_id: selectedProblemId || null,
      })
      if (!mountedRef.current) return
      setOutput(res)
      if (res?.status === 'Passed') {
        toast.success(
          typeof res.total === 'number'
            ? `All ${res.passed}/${res.total} test cases passed!`
            : 'Code executed successfully.'
        )
      } else if (res?.status === 'Timeout') {
        toast.warning('Execution timed out.')
      } else if (res?.status === 'Failed') {
        toast.warning(`${res.passed ?? 0}/${res.total ?? 0} test cases passed.`)
      } else if (res?.status === 'Error') {
        toast.error(res.error_summary || 'Execution finished with errors.')
      }
      if (selectedProblemId) onRefreshDashboard?.()
    } catch (e) {
      if (!mountedRef.current) return
      const msg = e?.message || 'Execution request failed.'
      setOutput({
        status: 'Error',
        stderr: msg,
        error_summary: msg,
        stdout: '',
        runtime_ms: 0,
        sandbox_mode: health?.sandbox_mode || 'unknown',
      })
      toast.error(msg)
    } finally {
      runInFlightRef.current = false
      if (mountedRef.current) setRunning(false)
    }
  }, [code, health?.sandbox_mode, loadingProblem, onRefreshDashboard, running, selectedProblemId, stdin, toast])

  useEffect(() => {
    handleRunRef.current = handleRun
  }, [handleRun])

  const handleEditorMount = (editor, monaco) => {
    if (!editor || !monaco?.KeyMod || !monaco?.KeyCode) return
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => {
      handleRunRef.current?.()
    })
  }

  return (
    <div className="space-y-4">
      <div className="glass-card rounded-2xl p-3 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <label htmlFor="playground-problem-select" className="sr-only">
            Select DSA problem or free sandbox mode
          </label>
          <select
            id="playground-problem-select"
            value={selectedProblemId}
            disabled={loadingProblems}
            onChange={(e) => loadProblem(e.target.value, { syncUrl: true })}
            className="w-full sm:w-auto max-w-full bg-slate-900 border border-slate-700 text-xs text-slate-100 rounded-xl px-3 py-2 outline-none focus:border-indigo-400 disabled:opacity-60"
          >
            <option value="">
              {loadingProblems ? 'Loading problems...' : 'Free Sandbox Mode (Custom Python)'}
            </option>
            {problems.map((p) => (
              <option key={p.id} value={p.id}>
                [{p.difficulty}] {p.title} ({p.topic})
              </option>
            ))}
          </select>

          {loadingProblem && (
            <span role="status" className="inline-flex items-center gap-1.5 text-[11px] text-indigo-300">
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              Loading problem...
            </span>
          )}

          <span
            title={health?.sandbox_note || ''}
            className={`inline-flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-full border ${
              isHardIsolated
                ? 'text-emerald-300 bg-emerald-500/10 border-emerald-500/25'
                : isSandboxDisabled
                ? 'text-slate-300 bg-slate-800/80 border-slate-700'
                : 'text-amber-300 bg-amber-500/10 border-amber-500/25'
            }`}
          >
            {isHardIsolated ? (
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            )}
            {isHardIsolated
              ? `Isolated (${health?.sandbox_mode})`
              : isSandboxDisabled
              ? 'Execution Disabled (No Sandbox)'
              : 'Trusted Dev Only (Not Isolated)'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {!selectedProblemId && (
            <button
              type="button"
              aria-expanded={showStdin}
              onClick={() => setShowStdin((v) => !v)}
              className={`inline-flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-medium border cursor-pointer ${
                showStdin
                  ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30'
                  : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
              }`}
            >
              <Terminal className="w-3.5 h-3.5" aria-hidden="true" /> Stdin
            </button>
          )}
          <button
            type="button"
            disabled={saving || !code.trim()}
            onClick={saveSnippet}
            className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-medium bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-amber-300 border border-slate-700 cursor-pointer"
            title="Save to Snippets"
            aria-label="Save code to snippets"
          >
            {saving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Bookmark className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            {saving ? 'Saving...' : 'Save'}
          </button>
          <button
            type="button"
            disabled={!code.trim()}
            onClick={copyCode}
            className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-medium bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 border border-slate-700 cursor-pointer"
            title="Copy code"
            aria-label="Copy code to clipboard"
          >
            {copied ? (
              <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            ) : (
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            disabled={!code.trim()}
            onClick={downloadCode}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-300 border border-slate-700 cursor-pointer"
            title="Download .py"
            aria-label="Download Python file"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={!code}
            onClick={() => {
              const pid = selectedProblemIdRef.current
              draftsRef.current.set(pid || '__sandbox__', '')
              saveDraft(userId, 'playground', '', pid)
              setCode('')
              setOutput(null)
            }}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-rose-300 border border-slate-700 cursor-pointer"
            title="Clear editor"
            aria-label="Clear code editor"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={loadingProblem}
            onClick={resetCode}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-300 border border-slate-700 cursor-pointer"
            title="Reset code"
            aria-label="Reset editor code"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={!code.trim()}
            onClick={() => onAskAI?.(code, 'debug', output?.stderr || '')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium bg-indigo-500/15 hover:bg-indigo-500/25 disabled:opacity-50 text-indigo-300 border border-indigo-500/30 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            Ask AI
          </button>
          <button
            type="button"
            onClick={handleRun}
            disabled={running || loadingProblem}
            aria-busy={running}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 cursor-pointer"
          >
            {running ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <Play className="w-4 h-4" aria-hidden="true" />
            )}
            {running ? 'Running...' : selectedProblemId ? 'Run Tests' : 'Run'}
            <span className="hidden sm:inline text-[10px] opacity-75">(Ctrl+↵)</span>
          </button>
        </div>
      </div>

      {isSandboxDisabled && (
        <div
          role="note"
          className="glass-card rounded-2xl px-4 py-3 border border-amber-500/30 bg-amber-500/10 text-xs text-amber-200 flex items-start gap-2.5"
        >
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-300" aria-hidden="true" />
          <span>
            Live Python code execution is safely disabled in production until an isolated remote sandbox is attached. You can still write code, save snippets, copy/download `.py` files, and click <strong>Ask AI</strong> for analysis.
          </span>
        </div>
      )}

      {problemsError && (
        <div
          role="alert"
          className="glass-card rounded-2xl px-4 py-3 border border-rose-500/35 bg-rose-500/10 text-xs text-rose-200 flex flex-wrap items-center justify-between gap-2"
        >
          <span className="inline-flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{problemsError}</span>
          </span>
          <button
            type="button"
            onClick={fetchProblems}
            className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {problemError && (
        <div
          role="alert"
          className="glass-card rounded-2xl px-4 py-3 border border-rose-500/35 bg-rose-500/10 text-xs text-rose-200 flex flex-wrap items-center justify-between gap-2"
        >
          <span className="inline-flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{problemError}</span>
          </span>
          {selectedProblemId && (
            <button
              type="button"
              onClick={() => loadProblem(selectedProblemId)}
              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 cursor-pointer"
            >
              Retry Load
            </button>
          )}
        </div>
      )}

      {activeProblem && !problemError && (
        <div className="glass-card rounded-2xl px-4 py-3 text-xs text-slate-300 leading-relaxed">
          <strong className="text-white">{activeProblem.title}:</strong> {activeProblem.description}
        </div>
      )}

      {showStdin && !selectedProblemId && (
        <div className="glass-card rounded-2xl p-3 space-y-1.5">
          <label
            htmlFor="playground-stdin"
            className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block"
          >
            Custom Standard Input (fed to <code>input()</code>)
          </label>
          <textarea
            id="playground-stdin"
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
          className="xl:col-span-2 glass-card rounded-2xl overflow-hidden h-[320px] sm:h-[380px] lg:h-[480px] min-w-0"
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !running && !loadingProblem) {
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
            onChange={handleCodeChange}
            onMount={handleEditorMount}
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
        <section
          aria-label="Execution output"
          className="glass-card rounded-2xl p-4 flex flex-col max-h-[480px] overflow-y-auto space-y-3 min-w-0"
        >
          <div className="flex items-center justify-between border-b border-slate-800 pb-2 gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Execution Output
            </span>
            <div className="flex items-center gap-2">
              {running && (
                <span className="inline-flex items-center gap-1 text-[11px] text-indigo-300">
                  <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" /> Executing
                </span>
              )}
              {output && !running && (
                <>
                  <span className="text-[11px] text-slate-400 tabular-nums">{output.runtime_ms ?? 0}ms</span>
                  <button
                    type="button"
                    onClick={() => setOutput(null)}
                    className="text-[11px] text-slate-500 hover:text-slate-200 cursor-pointer"
                  >
                    Clear
                  </button>
                </>
              )}
            </div>
          </div>

          {running && !output && (
            <div role="status" className="py-10 text-center space-y-2 text-xs text-indigo-300">
              <Loader2 className="w-5 h-5 animate-spin mx-auto" aria-hidden="true" />
              <p>{selectedProblemId ? 'Running automated test cases...' : 'Running Python code...'}</p>
            </div>
          )}

          {!output && !running && (
            <p className="text-xs text-slate-400 py-10 text-center leading-relaxed">
              Click <strong>{selectedProblemId ? 'Run Tests' : 'Run'}</strong> (or press{' '}
              <kbd className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-[11px]">Ctrl+Enter</kbd>)
              to execute Python code.
            </p>
          )}

          {output && (
            <>
              <div
                role="status"
                className={`p-3 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 ${
                  output.status === 'Passed'
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                    : output.status === 'Timeout'
                    ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                    : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  {output.status === 'Passed' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  ) : output.status === 'Timeout' ? (
                    <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  ) : (
                    <XCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  )}
                  {output.status}
                </span>
                {typeof output.total === 'number' && (
                  <span className="tabular-nums">
                    {output.passed}/{output.total} passed
                  </span>
                )}
              </div>

              {output.error_summary && (
                <div role="alert" className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200 leading-relaxed">
                  <strong className="block mb-0.5 text-rose-300">Error Summary</strong>
                  <span className="break-words">{output.error_summary}</span>
                </div>
              )}

              {Array.isArray(output.results) && output.results.length > 0 && (
                <div className="space-y-2">
                  {output.results.map((tc) => (
                    <div
                      key={tc.index}
                      className={`p-2.5 rounded-xl border text-xs font-mono space-y-0.5 ${
                        tc.passed
                          ? 'bg-emerald-500/5 border-emerald-500/20 text-emerald-200'
                          : 'bg-rose-500/5 border-rose-500/20 text-rose-200'
                      }`}
                    >
                      <div className="font-sans font-semibold flex justify-between mb-1">
                        <span>Test Case #{tc.index}</span>
                        <span>{tc.passed ? 'PASS' : 'FAIL'}</span>
                      </div>
                      <div className="text-slate-300 break-all">args: {JSON.stringify(tc.args)}</div>
                      <div className="text-slate-300 break-all">expected: {JSON.stringify(tc.expected)}</div>
                      {tc.error ? (
                        <div className="text-rose-300 break-all">error: {tc.error}</div>
                      ) : (
                        <div className="break-all">actual: {JSON.stringify(tc.actual)}</div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {output.stdout && (
                <div>
                  <p className="text-[11px] font-semibold text-slate-400 mb-1">STDOUT</p>
                  <pre className="p-3 rounded-xl cm-code-block border text-xs font-mono whitespace-pre-wrap break-words">
                    {output.stdout}
                  </pre>
                </div>
              )}

              {output.stderr && (
                <div>
                  <p className="text-[11px] font-semibold text-rose-300 mb-1">STDERR</p>
                  <pre className="p-3 rounded-xl bg-rose-950/30 border border-rose-500/30 text-xs font-mono text-rose-200 whitespace-pre-wrap break-words">
                    {output.stderr}
                  </pre>
                  <button
                    type="button"
                    onClick={() => onAskAI?.(code, 'debug', output.stderr)}
                    className="mt-2 w-full py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-200 text-xs font-medium cursor-pointer"
                  >
                    Explain &amp; Fix This Error with AI
                  </button>
                </div>
              )}

              {output.persisted === false && (
                <p className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-lg px-2.5 py-1.5">
                  Guest run — sign in to save this submission and update your mastery progress.
                </p>
              )}

              <p className="text-[10px] text-slate-500 pt-1 border-t border-slate-800">
                Execution backend: {output.sandbox_mode || health?.sandbox_mode || 'unknown'}
                {output.is_hard_isolated === true ? ' (isolated)' : ' (not isolated)'}
              </p>
            </>
          )}
        </section>
      </div>
    </div>
  )
}
