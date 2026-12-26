import React, { useCallback, useEffect, useRef, useState } from 'react'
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
  FileText,
  X,
  Info,
  ThumbsUp,
  ThumbsDown,
  Columns2,
  Eye,
} from 'lucide-react'
import { api } from '../api.js'
import { loadDraft, saveDraft } from '../draftStorage.js'
import { downloadTextFile } from '../utils.js'
import { useToast } from './ToastContext.jsx'
import CodeTracerPanel from './CodeTracerPanel.jsx'
import CodeDiffPanel from './CodeDiffPanel.jsx'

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
  { id: 'explain', label: 'Explain', icon: BookOpen, desc: 'Line-by-line walkthrough & concept breakdown' },
  { id: 'debug', label: 'Debug', icon: Bug, desc: 'Find logic bugs, runtime errors & fixes' },
  { id: 'optimize', label: 'Optimize', icon: Zap, desc: 'Improve time & space complexity' },
  { id: 'review', label: 'Code Review', icon: ClipboardCheck, desc: 'Best practices, readability & edge cases' },
  { id: 'testcases', label: 'Test Cases', icon: TestTube2, desc: 'Generate edge, boundary & stress tests' },
  { id: 'generate', label: 'Generate', icon: FileCode2, desc: 'Create Python code from a prompt' },
]

const LEVELS = ['beginner', 'intermediate', 'advanced']
const MAX_KB_FILE_BYTES = 100000 // matches backend MAX_KNOWLEDGE_BYTES
const ALLOWED_KB_EXTENSIONS = ['.md', '.txt']

function cleanDisplayText(text) {
  return String(text ?? '').replace(/\*\*/g, '')
}

function getModeLabel(modeId) {
  return MODES.find((m) => m.id === modeId)?.label || modeId
}

function getCodePreviewLabel(mode, code, prompt) {
  if (mode === 'generate') {
    const clean = String(prompt || '').trim()
    return clean ? `Prompt: ${clean.slice(0, 48)}${clean.length > 48 ? '…' : ''}` : 'Prompt'
  }
  const lines = String(code || '').split('\n')
  const firstNonEmpty = lines.find((l) => l.trim()) || ''
  const preview = firstNonEmpty.trim().slice(0, 42)
  return `${preview || 'Code'}${firstNonEmpty.trim().length > 42 ? '…' : ''} (${lines.length} line${lines.length === 1 ? '' : 's'})`
}

export default function AssistantView({
  userId = null,
  initialCode,
  initialMode,
  initialError,
  theme = 'dark',
  health,
  isAdmin = false,
  onOpenInPlayground,
  onRefreshDashboard,
}) {
  const toast = useToast()
  const [presets, setPresets] = useState([])
  const [mode, setMode] = useState(initialMode || 'debug')
  const [level, setLevel] = useState('beginner')
  const [errorContext, setErrorContext] = useState(initialError || '')
  const [code, setCode] = useState(() => {
    if (initialCode) return initialCode
    return loadDraft(userId, 'assistant') ?? DEFAULT_PYTHON_SNIPPET
  })
  const [prompt, setPrompt] = useState(
    'Write a Python function to check if a string is a palindrome using two pointers'
  )
  const [loading, setLoading] = useState(false)
  const [cancelled, setCancelled] = useState(false)
  const [streamText, setStreamText] = useState('')
  const [streamStep, setStreamStep] = useState('')
  const [result, setResult] = useState(null)
  const [analyzedContext, setAnalyzedContext] = useState(null)
  const [suggestionDismissed, setSuggestionDismissed] = useState(false)
  const [validationError, setValidationError] = useState('')
  const [requestError, setRequestError] = useState('')
  const [revealedHints, setRevealedHints] = useState(1)

  // RAG knowledge base panel state
  const [kbOpen, setKbOpen] = useState(false)
  const [kbDocs, setKbDocs] = useState([])
  const [kbLoading, setKbLoading] = useState(false)
  const [kbError, setKbError] = useState('')
  const [kbFile, setKbFile] = useState(null)
  const [kbTitle, setKbTitle] = useState('')
  const [kbContent, setKbContent] = useState('')
  const [kbUploading, setKbUploading] = useState(false)
  const [kbReadingFile, setKbReadingFile] = useState(false)
  const [kbMsg, setKbMsg] = useState('')
  const [kbStatusType, setKbStatusType] = useState('info') // 'info' | 'success' | 'error'
  const fileInputRef = useRef(null)

  const [copied, setCopied] = useState(false)
  const [copiedResponse, setCopiedResponse] = useState(false)
  const [savingSnippet, setSavingSnippet] = useState(false)
  const [diffViewMode, setDiffViewMode] = useState('unified')
  const [hintFirst, setHintFirst] = useState(true)
  const [fixRevealed, setFixRevealed] = useState(false)
  const [traceData, setTraceData] = useState(null)
  const [traceSourceCode, setTraceSourceCode] = useState('')
  const [traceLoading, setTraceLoading] = useState(false)
  const [traceError, setTraceError] = useState('')
  const [feedbackSent, setFeedbackSent] = useState(null) // true | false | null
  const [feedbackComment, setFeedbackComment] = useState('')
  const [feedbackSubmitting, setFeedbackSubmitting] = useState(false)
  const [chatInput, setChatInput] = useState('')
  const [chatMessages, setChatMessages] = useState([])
  const [chatLoading, setChatLoading] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [historyQuery, setHistoryQuery] = useState('')
  const [historyItems, setHistoryItems] = useState([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyError, setHistoryError] = useState('')

  const inFlightRef = useRef(false)
  const runReqRef = useRef(0)
  const analyzeAbortRef = useRef(null)
  const chatAbortRef = useRef(null)
  const kbUploadRef = useRef(false)
  const mountedRef = useRef(true)
  const prevUserIdRef = useRef(userId)
  const lastInitialCodeRef = useRef(initialCode || '')
  const handleAnalyzeRef = useRef(null)

  const resetAnalysisSession = useCallback((announce = false) => {
    runReqRef.current += 1
    analyzeAbortRef.current?.abort()
    chatAbortRef.current?.abort()
    inFlightRef.current = false
    setLoading(false)
    setCancelled(false)
    setStreamText('')
    setStreamStep('')
    setResult(null)
    setAnalyzedContext(null)
    setSuggestionDismissed(false)
    setChatMessages([])
    setChatInput('')
    setChatLoading(false)
    setValidationError('')
    setRequestError('')
    setRevealedHints(1)
    setFixRevealed(false)
    setFeedbackSent(null)
    setFeedbackComment('')
    setTraceData(null)
    setTraceSourceCode('')
    setTraceError('')
    if (announce) toast.info('Started a new AI analysis session.')
  }, [toast])

  useEffect(() => {
    mountedRef.current = true
    const ac = new AbortController()
    api
      .presets({ signal: ac.signal })
      .then((r) => {
        if (mountedRef.current) setPresets(Array.isArray(r?.presets) ? r.presets : [])
      })
      .catch((err) => {
        if (err?.name !== 'AbortError' && mountedRef.current) {
          setPresets([])
        }
      })

    setKbLoading(true)
    api
      .knowledge({ signal: ac.signal })
      .then((r) => {
        if (mountedRef.current) {
          setKbDocs(Array.isArray(r?.documents) ? r.documents : [])
          setKbError('')
        }
      })
      .catch((err) => {
        if (err?.name !== 'AbortError' && mountedRef.current) {
          setKbError(err?.message || 'Could not load indexed RAG guides.')
        }
      })
      .finally(() => {
        if (mountedRef.current) setKbLoading(false)
      })

    return () => {
      mountedRef.current = false
      ac.abort()
      analyzeAbortRef.current?.abort()
      chatAbortRef.current?.abort()
    }
  }, [])

  // Isolate drafts & clear session state when switching authenticated/anonymous accounts
  useEffect(() => {
    if (prevUserIdRef.current !== userId) {
      prevUserIdRef.current = userId
      resetAnalysisSession(false)
      setHistoryItems([])
      setHistoryError('')
      setCode(loadDraft(userId, 'assistant') ?? DEFAULT_PYTHON_SNIPPET)
    }
  }, [userId, resetAnalysisSession])

  useEffect(() => {
    if (initialCode && initialCode !== lastInitialCodeRef.current) {
      lastInitialCodeRef.current = initialCode
      resetAnalysisSession(false)
      setCode(initialCode)
    }
  }, [initialCode, resetAnalysisSession])

  useEffect(() => {
    saveDraft(userId, 'assistant', code)
  }, [code, userId])

  useEffect(() => {
    if (initialMode && MODES.some((m) => m.id === initialMode)) {
      setMode(initialMode)
    }
  }, [initialMode])

  useEffect(() => {
    setErrorContext(initialError || '')
  }, [initialError])

  const loadHistory = useCallback(
    async (q = '') => {
      setHistoryLoading(true)
      setHistoryError('')
      try {
        const r = await api.assistantHistory(20, q)
        if (mountedRef.current) {
          setHistoryItems(Array.isArray(r?.history) ? r.history : [])
        }
      } catch (err) {
        if (mountedRef.current) {
          const msg = err?.message || 'Sign in to view your previous AI conversations.'
          setHistoryError(msg)
          setHistoryItems([])
          toast.error(msg)
        }
      } finally {
        if (mountedRef.current) setHistoryLoading(false)
      }
    },
    [toast]
  )

  const handleSelectMode = (nextMode) => {
    if (nextMode === mode) return
    setMode(nextMode)
    setValidationError('')
  }

  const handleCancelAnalyze = () => {
    if (!loading) return
    runReqRef.current += 1
    analyzeAbortRef.current?.abort()
    inFlightRef.current = false
    setLoading(false)
    setStreamStep('')
    setStreamText('')
    setCancelled(true)
    toast.info('Analysis cancelled.')
  }

  const handleAnalyze = async () => {
    if (loading || inFlightRef.current) return

    setValidationError('')
    setRequestError('')
    setCancelled(false)

    if (mode === 'generate') {
      if (!prompt.trim()) {
        setValidationError('Please describe the Python code you want to generate before running the mentor.')
        return
      }
    } else if (!code.trim()) {
      setValidationError(`Please enter Python code in the editor before running ${getModeLabel(mode)}.`)
      return
    }

    const reqId = ++runReqRef.current
    const ctxCode = mode === 'generate' ? '' : code
    const ctxPrompt = mode === 'generate' ? prompt.trim() : ''
    const isDifferentContext =
      !analyzedContext ||
      analyzedContext.mode !== mode ||
      analyzedContext.code !== ctxCode ||
      analyzedContext.prompt !== ctxPrompt

    // Clear stale results and follow-up chat when starting analysis for a genuinely new context
    if (isDifferentContext) {
      chatAbortRef.current?.abort()
      setResult(null)
      setAnalyzedContext(null)
      setChatMessages([])
      setChatLoading(false)
      setSuggestionDismissed(false)
    }

    inFlightRef.current = true
    analyzeAbortRef.current?.abort()
    const ac = new AbortController()
    analyzeAbortRef.current = ac

    const pendingContext = {
      mode,
      level,
      code: ctxCode,
      prompt: ctxPrompt,
      label: getCodePreviewLabel(mode, ctxCode, ctxPrompt),
    }

    setLoading(true)
    setStreamText('')
    setStreamStep('Connecting to AI mentor...')

    try {
      const payload = {
        mode,
        code: ctxCode,
        prompt: ctxPrompt,
        language: 'python',
        error_output: mode === 'debug' ? errorContext : '',
        level,
      }
      const finalRes = await api.assistantStream(
        payload,
        (evt) => {
          if (!mountedRef.current || ac.signal.aborted || reqId !== runReqRef.current) return
          if (evt.type === 'status') setStreamStep(evt.step || 'Processing...')
          else if (evt.type === 'trace') setStreamStep(`Running: ${evt.trace?.step || 'analysis step'}`)
          else if (evt.type === 'delta') setStreamText((prev) => prev + (evt.text || ''))
          else if (evt.type === 'reset') setStreamText('')
          else if (evt.type === 'done' && evt.result) {
            setResult(evt.result)
            setAnalyzedContext(pendingContext)
            setSuggestionDismissed(false)
            setRevealedHints(1)
            setFixRevealed(false)
            setFeedbackSent(null)
            setFeedbackComment('')
          }
        },
        { signal: ac.signal }
      )
      if (!mountedRef.current || ac.signal.aborted || reqId !== runReqRef.current) return
      if (finalRes) {
        setResult(finalRes)
        setAnalyzedContext(pendingContext)
        setSuggestionDismissed(false)
        setRevealedHints(1)
        setFixRevealed(false)
        setFeedbackSent(null)
        setFeedbackComment('')
        if (finalRes.history_warning) {
          toast.warning(finalRes.history_warning)
        } else if (finalRes.ai_unavailable) {
          toast.warning('Live AI was unavailable. Showing rule-based demo fallback.')
        }
      }
      onRefreshDashboard?.()
    } catch (e) {
      if (e?.name === 'AbortError' || !mountedRef.current || reqId !== runReqRef.current) return
      const msg = e?.message || 'Failed to reach AI backend.'
      setRequestError(msg)
      toast.error(msg)
    } finally {
      if (reqId === runReqRef.current) {
        inFlightRef.current = false
        if (mountedRef.current) {
          setLoading(false)
          setStreamStep('')
        }
      }
    }
  }

  useEffect(() => {
    handleAnalyzeRef.current = handleAnalyze
  })

  const handleEditorMount = (editor, monaco) => {
    if (!editor || !monaco?.KeyMod || !monaco?.KeyCode) return
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => {
      handleAnalyzeRef.current?.()
    })
  }

  const handleKbFileChange = async (e) => {
    const file = e.target.files?.[0]
    setKbMsg('')
    if (!file) {
      setKbFile(null)
      return
    }
    const lowerName = file.name.toLowerCase()
    const validExt = ALLOWED_KB_EXTENSIONS.some((ext) => lowerName.endsWith(ext))
    if (!validExt) {
      setKbFile(null)
      setKbStatusType('error')
      setKbMsg('Only .md and .txt files are supported.')
      e.target.value = ''
      return
    }
    if (file.size === 0) {
      setKbFile(null)
      setKbStatusType('error')
      setKbMsg('Selected file is empty.')
      e.target.value = ''
      return
    }
    if (file.size > MAX_KB_FILE_BYTES) {
      setKbFile(null)
      setKbStatusType('error')
      setKbMsg(`File exceeds the maximum allowed size of ${Math.round(MAX_KB_FILE_BYTES / 1000)} KB.`)
      e.target.value = ''
      return
    }

    setKbReadingFile(true)
    try {
      const text = await file.text()
      if (!text.trim()) {
        setKbStatusType('error')
        setKbMsg('Selected file contains no readable text.')
        setKbFile(null)
        return
      }
      if (text.includes('\u0000')) {
        setKbStatusType('error')
        setKbMsg('Binary content is not allowed. Please choose a plain text .md or .txt file.')
        setKbFile(null)
        return
      }
      setKbFile(file)
      setKbTitle(file.name)
      setKbContent(text)
      setKbStatusType('info')
      setKbMsg(`Loaded "${file.name}" (${file.size.toLocaleString()} bytes). Click "Index into RAG" to upload.`)
    } catch {
      setKbStatusType('error')
      setKbMsg('Could not read the selected file.')
      setKbFile(null)
    } finally {
      if (mountedRef.current) setKbReadingFile(false)
    }
  }

  const clearSelectedKbFile = () => {
    setKbFile(null)
    setKbTitle('')
    setKbContent('')
    setKbMsg('')
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const handleUploadKb = async (e) => {
    e.preventDefault()
    if (kbUploading || kbUploadRef.current) return

    const filename = kbTitle.trim()
    if (!filename || !kbContent.trim()) {
      setKbStatusType('error')
      setKbMsg('Select a .md/.txt file first before indexing.')
      return
    }
    const lowerName = filename.toLowerCase()
    if (!ALLOWED_KB_EXTENSIONS.some((ext) => lowerName.endsWith(ext))) {
      setKbStatusType('error')
      setKbMsg('Filename must end with .md or .txt.')
      return
    }
    const byteSize = new Blob([kbContent]).size
    if (byteSize > MAX_KB_FILE_BYTES) {
      setKbStatusType('error')
      setKbMsg(`Document exceeds maximum size of ${Math.round(MAX_KB_FILE_BYTES / 1000)} KB.`)
      return
    }

    kbUploadRef.current = true
    setKbUploading(true)
    setKbStatusType('info')
    setKbMsg('Uploading and indexing document...')
    try {
      const res = await api.addKnowledge(filename, kbContent)
      if (!mountedRef.current) return
      setKbDocs(Array.isArray(res?.documents) ? res.documents : [])
      setKbStatusType('success')
      setKbMsg(`Indexed "${res.source}" — ${res.total_chunks} total RAG chunks ready.`)
      toast.success(`Indexed "${res.source}" into RAG knowledge base.`)
      setKbFile(null)
      setKbTitle('')
      setKbContent('')
      if (fileInputRef.current) fileInputRef.current.value = ''
    } catch (err) {
      if (!mountedRef.current) return
      const msg = err?.message || 'Failed to index knowledge document.'
      setKbStatusType('error')
      setKbMsg(msg)
      toast.error(msg)
    } finally {
      kbUploadRef.current = false
      if (mountedRef.current) setKbUploading(false)
    }
  }

  const copyImproved = async () => {
    if (!result?.improved_code) return
    try {
      await navigator.clipboard.writeText(result.improved_code)
      setCopied(true)
      toast.success('Suggested code copied to clipboard.')
      setTimeout(() => {
        if (mountedRef.current) setCopied(false)
      }, 1800)
    } catch {
      toast.error('Could not access clipboard. Please copy manually.')
    }
  }

  const saveSnippet = async (snippetCode, defaultTitle) => {
    if (!snippetCode?.trim() || savingSnippet) return
    setSavingSnippet(true)
    try {
      await api.snippets.create({
        title: defaultTitle || `${getModeLabel(mode)} snippet`,
        topic: result?.analysis?.detected_topics?.[0] || 'Python',
        code: snippetCode,
        notes: `Saved from AI Workspace (${mode})`,
      })
      toast.success('Saved snippet to your library.')
      onRefreshDashboard?.()
    } catch (err) {
      toast.error(err?.message || 'Could not save snippet. Please sign in first.')
    } finally {
      if (mountedRef.current) setSavingSnippet(false)
    }
  }

  const runTrace = async () => {
    const targetCode = mode === 'generate' ? result?.improved_code || '' : code
    if (!targetCode.trim()) {
      toast.warning('Enter Python code first to trace its execution.')
      return
    }
    setTraceLoading(true)
    setTraceError('')
    try {
      const res = await api.traceCode(targetCode, 'python')
      if (!mountedRef.current) return
      setTraceData(res)
      setTraceSourceCode(targetCode)
      if (res?.supported === false) {
        toast.info('Some syntax in this snippet is outside visual tracer scope.')
      }
    } catch (err) {
      if (!mountedRef.current) return
      setTraceError(err?.message || 'Could not trace Python code.')
    } finally {
      if (mountedRef.current) setTraceLoading(false)
    }
  }

  const copyFullResponse = async () => {
    if (!result) return
    const parts = [
      `Mode: ${getModeLabel(result.mode || mode)} (${result.level || level})`,
      '',
      cleanDisplayText(result.summary || ''),
    ]
    if (result.hints?.length) {
      parts.push('', 'Hints:', ...result.hints.map((h, i) => `${i + 1}. ${cleanDisplayText(h)}`))
    }
    if (result.improved_code) {
      parts.push('', 'Suggested Code (unverified):', result.improved_code)
    }
    try {
      await navigator.clipboard.writeText(parts.join('\n'))
      setCopiedResponse(true)
      toast.success('Full mentor response copied.')
      setTimeout(() => {
        if (mountedRef.current) setCopiedResponse(false)
      }, 1600)
    } catch {
      toast.error('Could not copy response.')
    }
  }

  const sendResponseFeedback = async (helpful) => {
    if (feedbackSubmitting || !result) return
    setFeedbackSubmitting(true)
    try {
      await api.aiFeedback({
        helpful,
        mode: result.mode || mode,
        provider: result.provider || 'demo',
        comment: feedbackComment.trim(),
      })
      if (mountedRef.current) {
        setFeedbackSent(helpful)
        toast.success(helpful ? 'Thanks for the feedback!' : 'Feedback recorded — we will use it to improve.')
      }
    } catch (err) {
      toast.error(err?.message || 'Could not save feedback.')
    } finally {
      if (mountedRef.current) setFeedbackSubmitting(false)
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
    chatAbortRef.current?.abort()
    const ac = new AbortController()
    chatAbortRef.current = ac
    try {
      const res = await api.chat(
        {
          question: q,
          code: mode === 'generate' ? result?.improved_code || '' : code,
          language: 'python',
          history: nextHistory,
        },
        { signal: ac.signal }
      )
      if (!mountedRef.current || ac.signal.aborted) return
      setChatMessages([
        ...nextHistory,
        {
          role: 'assistant',
          content: res?.reply || 'No response received.',
          ai_unavailable: !!res?.ai_unavailable,
          ai_error: res?.ai_error || '',
        },
      ])
    } catch (err) {
      if (err?.name === 'AbortError' || !mountedRef.current) return
      const msg = err?.message || 'Follow-up request failed.'
      setChatMessages([...nextHistory, { role: 'assistant', content: `Error: ${msg}`, isError: true }])
      toast.error(msg)
    } finally {
      if (mountedRef.current) setChatLoading(false)
    }
  }

  const activeModeObj = MODES.find((m) => m.id === mode) || MODES[0]
  const hints = Array.isArray(result?.hints) ? result.hints : []
  const findings = Array.isArray(result?.analysis?.findings) ? result.analysis.findings : []
  const lineExplanations = Array.isArray(result?.analysis?.line_explanations)
    ? result.analysis.line_explanations
    : []
  const testCases = Array.isArray(result?.test_cases) ? result.test_cases : []
  const tutorSteps = Array.isArray(result?.tutor_steps) ? result.tutor_steps : []
  const ragSources = Array.isArray(result?.rag_sources) ? result.rag_sources : []
  const agentTrace = Array.isArray(result?.agent_trace) ? result.agent_trace : []
  const summaryText = typeof result?.summary === 'string' ? cleanDisplayText(result.summary) : ''

  return (
    <div className="space-y-4">
      {/* Mode + Level Toolbar */}
      <div className="glass-card rounded-2xl p-3 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div role="group" aria-label="AI mentor modes" className="flex flex-wrap gap-1.5">
          {MODES.map((m) => {
            const Icon = m.icon
            const active = mode === m.id
            return (
              <button
                key={m.id}
                type="button"
                aria-pressed={active}
                title={m.desc}
                onClick={() => handleSelectMode(m.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition cursor-pointer ${
                  active
                    ? 'bg-indigo-500/20 text-indigo-200 border-indigo-400/50'
                    : 'bg-slate-900/70 text-slate-300 border-slate-700/70 hover:bg-slate-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                {m.label}
              </button>
            )
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Explanation difficulty level" className="inline-flex rounded-xl p-0.5 bg-slate-900 border border-slate-700">
            {LEVELS.map((lvl) => (
              <button
                key={lvl}
                type="button"
                aria-pressed={level === lvl}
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
            type="button"
            aria-expanded={historyOpen}
            onClick={() => {
              const next = !historyOpen
              setHistoryOpen(next)
              if (next) loadHistory(historyQuery)
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-800 text-slate-200 border border-slate-700 hover:bg-slate-700 transition cursor-pointer"
          >
            <History className="w-3.5 h-3.5" aria-hidden="true" />
            History
          </button>

          <button
            type="button"
            aria-expanded={kbOpen}
            onClick={() => setKbOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-cyan-500/10 text-cyan-300 border border-cyan-500/30 hover:bg-cyan-500/20 transition cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            RAG ({kbDocs.length})
          </button>
        </div>
      </div>

      {/* History Search Panel */}
      {historyOpen && (
        <div className="glass-card rounded-2xl p-4 space-y-3 border-indigo-500/30">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h4 className="text-sm font-semibold text-white">Previous AI Conversations</h4>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                loadHistory(historyQuery)
              }}
              className="flex gap-2"
            >
              <label htmlFor="ai-history-search" className="sr-only">
                Search conversation history
              </label>
              <input
                id="ai-history-search"
                value={historyQuery}
                onChange={(e) => setHistoryQuery(e.target.value)}
                placeholder="Search keyword or mode..."
                className="flex-1 min-w-0 bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white outline-none focus:border-indigo-400"
              />
              <button
                type="submit"
                disabled={historyLoading}
                className="px-3 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 disabled:opacity-60 text-xs font-medium text-white cursor-pointer"
              >
                {historyLoading ? 'Searching...' : 'Search'}
              </button>
            </form>
          </div>
          {historyError && (
            <div role="alert" className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200">
              {historyError}
            </div>
          )}
          {historyLoading ? (
            <div className="space-y-2">
              <div className="skeleton h-12 w-full" />
              <div className="skeleton h-12 w-full" />
            </div>
          ) : historyItems.length === 0 && !historyError ? (
            <p className="text-xs text-slate-400">No matching AI sessions found.</p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-44 overflow-y-auto pr-1">
              {historyItems.map((it) => (
                <div key={it.id} className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 text-xs">
                  <div className="flex justify-between mb-1">
                    <span className="capitalize font-semibold text-indigo-300">{it.mode}</span>
                    <span className="text-[10px] text-slate-500">{String(it.created_at || '').slice(0, 10)}</span>
                  </div>
                  <p className="text-slate-300 truncate">{it.preview || 'No preview available'}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Collapsible RAG Knowledge Base Panel */}
      {kbOpen && (
        <div className="glass-card rounded-2xl p-4 border-cyan-500/30">
          <div className="flex flex-col md:flex-row gap-4">
            <div className="flex-1 min-w-0">
              <h4 className="text-sm font-semibold text-white mb-1">
                {isAdmin ? 'Upload Notes to RAG Knowledge Base' : 'Indexed RAG Knowledge Base'}
              </h4>
              {isAdmin ? (
                <>
                  <p className="text-xs text-slate-400 mb-3">
                    Select a <code className="text-cyan-300">.md</code> or <code className="text-cyan-300">.txt</code> file (max 100 KB) to index into the TF-IDF RAG engine (admin-only).
                  </p>
                  <form onSubmit={handleUploadKb} className="space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <label
                        htmlFor="rag-file-input"
                        className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-dashed border-cyan-500/50 text-xs font-medium text-cyan-300 cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                        {kbReadingFile ? 'Reading file...' : 'Choose .md / .txt file'}
                      </label>
                      <input
                        ref={fileInputRef}
                        id="rag-file-input"
                        type="file"
                        accept=".md,.txt,text/markdown,text/plain"
                        onChange={handleKbFileChange}
                        disabled={kbUploading || kbReadingFile}
                        className="sr-only"
                      />
                      {kbFile && (
                        <span className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-slate-200 max-w-full">
                          <FileText className="w-3.5 h-3.5 text-cyan-300 shrink-0" aria-hidden="true" />
                          <span className="truncate">{kbFile.name}</span>
                          <button
                            type="button"
                            onClick={clearSelectedKbFile}
                            aria-label="Remove selected file"
                            className="text-slate-400 hover:text-white cursor-pointer"
                          >
                            <X className="w-3 h-3" aria-hidden="true" />
                          </button>
                        </span>
                      )}
                    </div>

                    {kbContent && (
                      <div>
                        <label htmlFor="rag-preview-text" className="text-[11px] text-slate-400 block mb-1">
                          File preview ({new Blob([kbContent]).size.toLocaleString()} bytes)
                        </label>
                        <textarea
                          id="rag-preview-text"
                          value={kbContent}
                          onChange={(e) => setKbContent(e.target.value)}
                          rows={3}
                          className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs font-mono text-slate-100 outline-none focus:border-cyan-400"
                        />
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="submit"
                        disabled={kbUploading || kbReadingFile || !kbTitle.trim() || !kbContent.trim()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-semibold text-xs cursor-pointer"
                      >
                        {kbUploading && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                        {kbUploading ? 'Indexing...' : 'Index into RAG'}
                      </button>
                      {kbMsg && (
                        <span
                          role={kbStatusType === 'error' ? 'alert' : 'status'}
                          className={`text-xs ${
                            kbStatusType === 'error'
                              ? 'text-rose-300'
                              : kbStatusType === 'success'
                              ? 'text-emerald-300'
                              : 'text-slate-300'
                          }`}
                        >
                          {kbMsg}
                        </span>
                      )}
                    </div>
                  </form>
                </>
              ) : (
                <p className="text-xs text-slate-400 leading-relaxed">
                  Every AI explanation and debug response cites sections retrieved from these verified Python &amp; DSA guides. Uploading new documents requires administrator privileges.
                </p>
              )}
            </div>
            <div className="md:w-64 shrink-0">
              <p className="text-xs font-semibold text-slate-300 mb-2">Indexed Guides</p>
              {kbLoading ? (
                <div className="skeleton h-20 w-full" />
              ) : kbError ? (
                <p role="alert" className="text-xs text-rose-300">{kbError}</p>
              ) : kbDocs.length === 0 ? (
                <p className="text-xs text-slate-400">No documents indexed yet.</p>
              ) : (
                <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                  {kbDocs.map((d) => (
                    <div
                      key={d.name}
                      className="flex justify-between text-xs bg-slate-900/80 border border-slate-800 rounded-lg px-2.5 py-1.5"
                    >
                      <span className="truncate text-slate-200">{d.name}</span>
                      <span className="text-cyan-300 ml-2 shrink-0">{d.chunks}c</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Main Split Workspace: Editor | Mentor */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* Left Pane: Python Editor / Prompt */}
        <div className="glass-card rounded-2xl overflow-hidden flex flex-col min-w-0">
          <div className="px-4 py-2.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-900/70">
            <div className="min-w-0">
              <span className="text-xs font-semibold text-slate-200 block">
                {mode === 'generate' ? 'Natural Language Prompt' : 'Python Code Editor'}
              </span>
              <span className="text-[11px] text-slate-400">
                Mode: <strong className="text-indigo-300">{activeModeObj.label}</strong> — {activeModeObj.desc}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {mode !== 'generate' &&
                presets.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setCode(p.code)
                      setMode(p.mode)
                      setValidationError('')
                      toast.info(`Loaded preset: ${p.title.split('(')[0].trim()}`)
                    }}
                    className="text-[11px] px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 cursor-pointer"
                  >
                    {p.title.split('(')[0].trim()}
                  </button>
                ))}
              {mode !== 'generate' && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      if (!code.trim()) {
                        toast.warning('Editor is empty — nothing to download.')
                        return
                      }
                      downloadTextFile(code, 'codementor_workspace.py', 'text/x-python;charset=utf-8')
                      toast.success('Downloaded codementor_workspace.py')
                    }}
                    className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 cursor-pointer"
                    title="Download .py"
                    aria-label="Download Python file"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCode(DEFAULT_PYTHON_SNIPPET)
                      setValidationError('')
                      toast.info('Editor reset to default Python snippet.')
                    }}
                    className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 cursor-pointer"
                    title="Reset preset"
                    aria-label="Reset editor to default snippet"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setCode('')}
                    className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-rose-300 border border-slate-700 cursor-pointer"
                    title="Clear editor"
                    aria-label="Clear code editor"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </>
              )}
            </div>
          </div>

          {mode === 'generate' ? (
            <div className="p-4 flex-1 flex flex-col gap-3 min-h-[320px] sm:min-h-[420px]">
              <label htmlFor="ai-generate-prompt" className="text-xs font-medium text-slate-300">
                Describe the Python function or algorithm you want generated
              </label>
              <textarea
                id="ai-generate-prompt"
                value={prompt}
                onChange={(e) => {
                  setPrompt(e.target.value)
                  if (validationError) setValidationError('')
                }}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                    e.preventDefault()
                    handleAnalyze()
                  }
                }}
                rows={8}
                placeholder="Describe the Python function or algorithm you want to build..."
                className="w-full flex-1 bg-slate-900 border border-slate-700 rounded-xl p-3 text-sm text-slate-100 outline-none focus:border-indigo-400 resize-none"
              />
              <div className="flex flex-wrap gap-1.5">
                {[
                  'Binary search in sorted array',
                  'Palindrome using two pointers',
                  'Fibonacci with DP',
                  'Check prime number',
                  'Two Sum with HashMap',
                ].map((idea) => (
                  <button
                    key={idea}
                    type="button"
                    onClick={() => {
                      setPrompt(idea)
                      setValidationError('')
                    }}
                    className="text-xs px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                  >
                    {idea}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="h-[320px] sm:h-[420px]">
              <Editor
                height="100%"
                language="python"
                theme={theme === 'light' ? 'light' : 'vs-dark'}
                value={code}
                onMount={handleEditorMount}
                onChange={(v) => {
                  setCode(v || '')
                  if (validationError) setValidationError('')
                }}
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

          {validationError && (
            <div
              role="alert"
              className="mx-4 mt-3 px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-300" aria-hidden="true" />
              <span>{validationError}</span>
            </div>
          )}

          {errorContext && mode === 'debug' && (
            <div className="mx-4 mt-3 px-3 py-2 rounded-lg bg-rose-500/10 border border-rose-500/30 text-[11px] text-rose-200 flex items-start justify-between gap-2">
              <div className="font-mono break-all min-w-0">Runtime error attached: {errorContext}</div>
              <button
                type="button"
                onClick={() => setErrorContext('')}
                aria-label="Detach runtime error"
                className="text-rose-300 hover:text-white shrink-0 cursor-pointer p-0.5"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          <div className="px-4 py-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-900/60 mt-auto">
            <button
              type="button"
              onClick={() => onOpenInPlayground?.(mode === 'generate' ? result?.improved_code || code : code)}
              disabled={mode === 'generate' ? !(result?.improved_code || code).trim() : !code.trim()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 border border-slate-700 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              Test in Playground
            </button>
            <div className="flex flex-wrap items-center gap-2">
              {loading && (
                <button
                  type="button"
                  onClick={handleCancelAnalyze}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 border border-rose-500/35 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                  Cancel
                </button>
              )}
              {(result || chatMessages.length > 0) && !loading && (
                <button
                  type="button"
                  onClick={() => resetAnalysisSession(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer"
                  title="Clear current analysis and follow-up chat"
                >
                  New Session
                </button>
              )}
              <button
                type="button"
                onClick={handleAnalyze}
                disabled={loading}
                aria-busy={loading}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-xl text-xs font-semibold bg-indigo-500 hover:bg-indigo-400 disabled:opacity-60 text-white cursor-pointer"
              >
                {loading ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles className="w-4 h-4" aria-hidden="true" />
                )}
                {loading ? `Analyzing (${activeModeObj.label})...` : `Run Mentor (${activeModeObj.label})`}
                {!loading && <span className="hidden sm:inline text-[10px] opacity-75">(Ctrl+↵)</span>}
              </button>
            </div>
          </div>
        </div>

        {/* Right Pane: Structured 7-Step AI Mentor */}
        <div className="glass-card rounded-2xl p-4 sm:p-5 overflow-y-auto max-h-[620px] space-y-4 min-w-0">
          {cancelled && !loading && (
            <div role="status" className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs flex items-center justify-between gap-2">
              <span>Analysis was cancelled before completion.</span>
              <button
                type="button"
                onClick={() => setCancelled(false)}
                aria-label="Dismiss cancelled message"
                className="p-0.5 rounded hover:bg-white/10 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {requestError && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/35 text-rose-200 text-xs flex items-start gap-2.5"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-300" aria-hidden="true" />
              <div className="flex-1 min-w-0">
                <p className="font-semibold">Analysis request failed</p>
                <p className="mt-0.5 break-words">{requestError}</p>
                {result && (
                  <p className="mt-1 text-[11px] opacity-85">
                    Your previous result is still displayed below.
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setRequestError('')}
                aria-label="Dismiss error"
                className="p-0.5 rounded hover:bg-white/10 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {loading && (
            <div role="status" aria-live="polite" className="p-4 rounded-xl bg-indigo-500/10 border border-indigo-500/30 space-y-3">
              <div className="flex items-center gap-2.5 text-sm font-medium text-indigo-300">
                <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                <span>{streamStep || `Running ${activeModeObj.label} analysis...`}</span>
              </div>
              {streamText && (
                <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 text-xs sm:text-sm text-slate-200 leading-relaxed whitespace-pre-wrap">
                  {cleanDisplayText(streamText)}
                </div>
              )}
              {!result && (
                <div className="space-y-2 pt-1">
                  <div className="skeleton h-10 w-full" />
                  <div className="skeleton h-10 w-5/6" />
                </div>
              )}
            </div>
          )}

          {!result && !loading && (
            <div className="h-full flex flex-col items-center justify-center text-center py-14 px-4 sm:px-6">
              <div className="w-12 h-12 rounded-2xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center mb-3">
                <Sparkles className="w-6 h-6 text-indigo-300" aria-hidden="true" />
              </div>
              <h3 className="text-base font-semibold text-white">Ready to Mentor</h3>
              <p className="text-xs text-slate-400 mt-1.5 max-w-sm leading-relaxed">
                Select a mode and difficulty level above, edit your {mode === 'generate' ? 'prompt' : 'Python code'}, then click{' '}
                <strong className="text-indigo-300">Run Mentor ({activeModeObj.label})</strong>. Switching modes will not run an analysis automatically.
              </p>
              {health && (
                <p className="mt-3 text-[11px] px-2.5 py-1 rounded-full bg-slate-900 border border-slate-800 text-slate-400">
                  {health.status === 'offline'
                    ? 'Provider status: AI Unavailable (backend offline)'
                    : health.ai_status === 'gemini' || health.ai_provider === 'gemini'
                    ? 'Provider status: Gemini AI configured'
                    : 'Provider status: Demo Mode (deterministic rule-based fallback)'}
                </p>
              )}
            </div>
          )}

          {result && (
            <div className={loading ? 'opacity-60 transition-opacity space-y-4' : 'space-y-4'}>
              {/* Response Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-800">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-indigo-300">
                    {getModeLabel(result.mode || mode)} • {result.level || level}
                  </span>
                  {result.verification_status === 'generated' && (
                    <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                      <ShieldAlert className="w-3 h-3" aria-hidden="true" /> Generated (untested)
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {result.usage?.total_tokens != null && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 border border-slate-700">
                      ~{result.usage.total_tokens} tok
                    </span>
                  )}
                  {result.ai_unavailable ? (
                    <span
                      title={result.ai_error || 'Live AI model was unavailable; showing rule-based demo fallback.'}
                      className="inline-flex items-center gap-1 text-[11px] px-2.5 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/35 text-rose-200 font-medium"
                    >
                      <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                      AI Unavailable (Demo Fallback)
                    </span>
                  ) : result.provider === 'gemini' ? (
                    <span className="inline-flex items-center gap-1 text-[11px] px-2.5 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 font-medium">
                      <Cpu className="w-3 h-3" aria-hidden="true" />
                      Gemini AI
                    </span>
                  ) : (
                    <span
                      title="No live AI provider configured — response came from deterministic rule-based demo logic."
                      className="inline-flex items-center gap-1 text-[11px] px-2.5 py-0.5 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-300 font-medium"
                    >
                      <Cpu className="w-3 h-3" aria-hidden="true" />
                      Demo Mode (Rule-Based)
                    </span>
                  )}
                </div>
              </div>

              {analyzedContext && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-slate-900/70 border border-slate-800 text-[11px] text-slate-400">
                  <span className="font-mono truncate">
                    Analysis for: <strong className="text-slate-200">{analyzedContext.label}</strong>
                  </span>
                  {(mode !== 'generate' ? code !== analyzedContext.code : prompt.trim() !== analyzedContext.prompt) && (
                    <span className="text-amber-300 font-medium shrink-0">
                      Code changed since this analysis
                    </span>
                  )}
                </div>
              )}

              {result.syntax_check?.checked && (
                <div className="text-[11px] flex flex-wrap items-center gap-2 text-slate-400">
                  <span
                    className={`px-2 py-0.5 rounded-full border ${
                      result.syntax_check.valid
                        ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
                        : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                    }`}
                  >
                    {result.syntax_check.valid
                      ? 'Syntax valid (not functionally tested)'
                      : `SyntaxError: ${result.syntax_check.error || 'Invalid syntax'}`}
                  </span>
                  {result.verification_note && <span>{result.verification_note}</span>}
                </div>
              )}

              {result.history_warning && (
                <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 flex items-center gap-2">
                  <Info className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{result.history_warning}</span>
                </div>
              )}

              {/* Summary + Complexity */}
              <section aria-label="Mentor summary" className="rounded-xl bg-slate-900/90 border border-slate-700/70 p-4 space-y-3">
                <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Summary
                </h4>
                <p className="text-sm text-slate-100 leading-relaxed whitespace-pre-wrap">
                  {summaryText || 'Analysis completed. Review the structured breakdown below.'}
                </p>
                {(result.current_complexity || result.optimized_complexity) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                    {result.current_complexity && (
                      <div className="px-3 py-2 rounded-lg bg-slate-800/80 border border-slate-700 text-xs">
                        <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
                          Estimated Current Complexity
                          {result.analysis?.complexity_confidence && (
                            <span className="ml-1.5 text-indigo-300">
                              ({result.analysis.complexity_confidence} confidence)
                            </span>
                          )}
                        </span>
                        <span className="font-mono font-semibold text-slate-100">
                          {result.current_complexity.time || 'N/A'} time • {result.current_complexity.space || 'N/A'} space
                        </span>
                      </div>
                    )}
                    {result.optimized_complexity && (
                      <div className="px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs">
                        <span className="text-[10px] uppercase tracking-wider text-emerald-300 block">Target Complexity</span>
                        <span className="font-mono font-semibold text-emerald-200">
                          {result.optimized_complexity.time || 'N/A'} time • {result.optimized_complexity.space || 'N/A'} space
                        </span>
                      </div>
                    )}
                  </div>
                )}
                {result.analysis?.complexity_explanation && (
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    <strong className="text-slate-300">Complexity basis:</strong> {result.analysis.complexity_explanation}
                    {result.analysis.complexity_uncertain && (
                      <span className="ml-1 text-amber-300 font-medium">(Estimate uncertain — depends on runtime inputs.)</span>
                    )}
                  </p>
                )}
                {Array.isArray(result.analysis?.complexity_assumptions) && result.analysis.complexity_assumptions.length > 0 && (
                  <ul className="text-[11px] text-slate-400 list-disc pl-4 space-y-0.5">
                    {result.analysis.complexity_assumptions.slice(0, 3).map((a, idx) => (
                      <li key={idx}>{a}</li>
                    ))}
                  </ul>
                )}
                {result.root_cause && (
                  <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/25 text-xs text-amber-100">
                    <strong className="text-amber-300">Root Cause: </strong>
                    {cleanDisplayText(result.root_cause)}
                  </div>
                )}
              </section>

              {/* 7-Step Tutor Workflow */}
              {tutorSteps.length > 0 && (
                <details
                  className="rounded-xl bg-slate-900/60 border border-slate-800 p-3.5"
                  open={result.mode === 'explain' || result.mode === 'review'}
                >
                  <summary className="text-xs font-semibold uppercase tracking-wider text-slate-300 cursor-pointer">
                    7-Step Mentor Breakdown ({tutorSteps.length})
                  </summary>
                  <ol className="mt-3 space-y-2 list-none">
                    {tutorSteps.map((st, idx) => (
                      <li key={st.id ?? idx} className="text-xs flex gap-2.5">
                        <span className="w-5 h-5 rounded-md bg-indigo-500/15 text-indigo-300 font-semibold flex items-center justify-center shrink-0 text-[10px]">
                          {st.id ?? idx + 1}
                        </span>
                        <div className="min-w-0 leading-relaxed">
                          <span className="font-semibold text-slate-200">{st.title}: </span>
                          <span className="text-slate-400">{cleanDisplayText(st.content)}</span>
                        </div>
                      </li>
                    ))}
                  </ol>
                </details>
              )}

              {/* Progressive Hint Ladder */}
              {hints.length > 0 && (
                <section aria-label="Progressive hints" className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                      Progressive Hints ({Math.min(revealedHints, hints.length)}/{hints.length})
                    </h4>
                    <div className="flex items-center gap-2">
                      {revealedHints < hints.length && (
                        <>
                          <button
                            type="button"
                            onClick={() => setRevealedHints((h) => Math.min(hints.length, h + 1))}
                            className="text-xs text-indigo-300 hover:text-indigo-200 inline-flex items-center gap-0.5 cursor-pointer"
                          >
                            Next Hint <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setRevealedHints(hints.length)}
                            className="text-[11px] text-slate-400 hover:text-slate-200 cursor-pointer"
                          >
                            Show All
                          </button>
                        </>
                      )}
                      {revealedHints > 1 && (
                        <button
                          type="button"
                          onClick={() => setRevealedHints(1)}
                          className="text-[11px] text-slate-400 hover:text-slate-200 cursor-pointer"
                        >
                          Collapse
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="space-y-2">
                    {hints.slice(0, revealedHints).map((hint, idx) => (
                      <div
                        key={idx}
                        className="p-3 rounded-xl bg-indigo-500/10 border border-indigo-500/25 text-xs text-slate-100 leading-relaxed"
                      >
                        <span className="font-semibold text-indigo-300 mr-1.5">Hint {idx + 1}:</span>
                        {cleanDisplayText(hint)}
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* AST Findings (Warnings) */}
              {findings.length > 0 && (
                <section aria-label="Static analysis warnings" className="space-y-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-amber-300">
                    Warnings &amp; AST Findings ({findings.length})
                  </h4>
                  <div className="space-y-2">
                    {findings.map((f, i) => {
                      const sev = f.severity || 'warning'
                      const sevStyle = sev === 'error'
                        ? 'bg-rose-500/10 border-rose-500/35 text-rose-300'
                        : sev === 'info'
                        ? 'bg-cyan-500/10 border-cyan-500/30 text-cyan-300'
                        : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                      return (
                      <div key={i} className={`p-3 rounded-xl border text-xs space-y-1 ${sevStyle}`}>
                        <div className="flex items-center justify-between gap-2 font-semibold">
                          <span className="inline-flex items-center gap-1.5">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>
                              {f.line != null ? `Line ${f.line}: ` : ''}
                              {f.category || 'Issue'}
                            </span>
                          </span>
                          <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-slate-900/60 border border-current/30">
                            {sev}
                          </span>
                        </div>
                        {f.message && <p className="text-slate-200 leading-relaxed">{f.message}</p>}
                        {f.fix && (
                          <p className="text-emerald-300 font-medium">Suggestion: {f.fix}</p>
                        )}
                      </div>
                    )})}
                  </div>
                </section>
              )}

              {/* Line-by-Line */}
              {result.mode === 'explain' && lineExplanations.length > 0 && (
                <section aria-label="Line-by-line explanation" className="space-y-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Line-by-Line Breakdown
                  </h4>
                  <div className="space-y-1.5">
                    {lineExplanations.map((le, idx) => (
                      <div key={le.line ?? idx} className="p-2.5 rounded-lg bg-slate-900/80 border border-slate-800 text-xs">
                        <div className="font-mono text-cyan-300 mb-0.5 break-all">
                          L{le.line}: {le.code}
                        </div>
                        <div className="text-slate-300 leading-relaxed">{le.explanation}</div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Test Cases */}
              {result.mode === 'testcases' && testCases.length > 0 && (
                <section aria-label="Suggested test cases" className="space-y-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Edge &amp; Stress Test Cases ({testCases.length})
                  </h4>
                  <div className="space-y-2">
                    {testCases.map((tc, i) => (
                      <div key={i} className="p-3 rounded-xl bg-slate-900 border border-slate-800 text-xs space-y-1">
                        <div className="font-semibold text-cyan-300">{tc.name || `Case #${i + 1}`}</div>
                        {tc.input && (
                          <pre className="p-2 rounded-lg cm-code-block text-[11px] font-mono overflow-x-auto">
                            {typeof tc.input === 'string' ? tc.input : JSON.stringify(tc.input)}
                          </pre>
                        )}
                        {tc.focus && <div className="text-slate-400">{tc.focus}</div>}
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Visual Step-by-Step Dry Run Tracer */}
              {mode !== 'generate' && (
                <CodeTracerPanel
                  trace={traceData}
                  loading={traceLoading}
                  error={traceError}
                  sourceCode={traceSourceCode || code}
                  isStale={Boolean(traceData && traceSourceCode && traceSourceCode !== code)}
                  onRunTrace={runTrace}
                />
              )}

              {/* Suggested Code + Diff Accept/Reject (Hint-First in Debug mode) */}
              {result.improved_code && !suggestionDismissed && (
                result.mode === 'debug' && hintFirst && !fixRevealed ? (
                  <section aria-label="Hint-first fix gate" className="p-4 rounded-xl bg-indigo-500/10 border border-indigo-500/30 flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs text-slate-200 space-y-0.5 min-w-0">
                      <p className="font-semibold text-indigo-300">Hint-First Debug Mode</p>
                      <p className="text-slate-400">Try fixing the bug yourself using the hints above before revealing the full suggested patch.</p>
                    </div>
                    <div className="flex gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setFixRevealed(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" aria-hidden="true" /> Reveal Suggested Fix
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setHintFirst(false)
                          setFixRevealed(true)
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs cursor-pointer"
                      >
                        Always Show
                      </button>
                    </div>
                  </section>
                ) : (
                <section aria-label="Suggested Python code" className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
                        {result.mode === 'generate' ? 'Generated Python Code' : 'Suggested Correction'}
                      </h4>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-300">
                        {result.fix_source === 'gemini'
                          ? 'Gemini AI suggestion (unverified)'
                          : 'Heuristic suggestion (unverified)'}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {result.code_diff && (
                        <button
                          type="button"
                          onClick={() => setDiffViewMode((m) => (m === 'unified' ? 'side-by-side' : 'unified'))}
                          className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-lg bg-slate-800 text-cyan-300 border border-slate-700 hover:bg-slate-700 cursor-pointer"
                        >
                          <Columns2 className="w-3 h-3" aria-hidden="true" />
                          {diffViewMode === 'unified' ? 'Side-by-Side' : 'Unified Diff'}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={savingSnippet}
                        onClick={() => saveSnippet(result.improved_code, `${getModeLabel(result.mode)} Python code`)}
                        className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-lg bg-slate-800 text-amber-300 border border-slate-700 hover:bg-slate-700 disabled:opacity-50 cursor-pointer"
                        title="Save to Snippets"
                      >
                        <Bookmark className="w-3 h-3" aria-hidden="true" />
                        {savingSnippet ? 'Saving...' : 'Save'}
                      </button>
                      <button
                        type="button"
                        onClick={copyImproved}
                        className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-lg bg-slate-800 text-slate-200 border border-slate-700 hover:bg-slate-700 cursor-pointer"
                      >
                        {copied ? (
                          <Check className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                        ) : (
                          <Copy className="w-3 h-3" aria-hidden="true" />
                        )}
                        {copied ? 'Copied' : 'Copy'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          downloadTextFile(result.improved_code, 'codementor_suggested.py', 'text/x-python;charset=utf-8')
                          toast.success('Downloaded codementor_suggested.py')
                        }}
                        className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-lg bg-slate-800 text-slate-200 border border-slate-700 hover:bg-slate-700 cursor-pointer"
                      >
                        <Download className="w-3 h-3" aria-hidden="true" /> .py
                      </button>
                      {result.mode !== 'generate' && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setCode(result.improved_code)
                              toast.success('Applied suggested fix to editor (unverified — test in Playground).')
                            }}
                            className="text-xs px-2 py-1 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/25 cursor-pointer"
                          >
                            Apply Fix
                          </button>
                          <button
                            type="button"
                            onClick={() => setSuggestionDismissed(true)}
                            className="text-xs px-2 py-1 rounded-lg bg-slate-800 text-slate-300 border border-slate-700 hover:bg-slate-700 cursor-pointer"
                          >
                            Dismiss
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => onOpenInPlayground?.(result.improved_code)}
                        className="text-xs px-2 py-1 rounded-lg bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 hover:bg-indigo-500/25 cursor-pointer"
                      >
                        Verify in Playground
                      </button>
                    </div>
                  </div>
                  {result.code_diff && (
                    <CodeDiffPanel
                      original={code}
                      suggested={result.improved_code}
                      unifiedDiff={result.code_diff}
                      viewMode={diffViewMode}
                    />
                  )}
                  <pre className="p-3.5 rounded-xl cm-code-block border text-xs font-mono leading-relaxed overflow-x-auto">
                    <code>{result.improved_code}</code>
                  </pre>
                </section>
                )
              )}

              {/* Response Feedback + Copy Response */}
              <div className="rounded-xl bg-slate-900/60 border border-slate-800 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-slate-400">Was this response helpful?</span>
                    <button
                      type="button"
                      disabled={feedbackSubmitting || feedbackSent !== null}
                      onClick={() => sendResponseFeedback(true)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border cursor-pointer disabled:opacity-60 ${
                        feedbackSent === true
                          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/50'
                          : 'bg-slate-800 text-slate-200 border-slate-700 hover:bg-slate-700'
                      }`}
                    >
                      <ThumbsUp className="w-3 h-3" aria-hidden="true" /> Helpful
                    </button>
                    <button
                      type="button"
                      disabled={feedbackSubmitting || feedbackSent !== null}
                      onClick={() => sendResponseFeedback(false)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border cursor-pointer disabled:opacity-60 ${
                        feedbackSent === false
                          ? 'bg-rose-500/20 text-rose-300 border-rose-400/50'
                          : 'bg-slate-800 text-slate-200 border-slate-700 hover:bg-slate-700'
                      }`}
                    >
                      <ThumbsDown className="w-3 h-3" aria-hidden="true" /> Not Helpful
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={copyFullResponse}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[11px] cursor-pointer"
                  >
                    {copiedResponse ? <Check className="w-3 h-3 text-emerald-400" aria-hidden="true" /> : <Copy className="w-3 h-3" aria-hidden="true" />}
                    {copiedResponse ? 'Copied Response' : 'Copy Response'}
                  </button>
                </div>
                {feedbackSent === null && (
                  <input
                    type="text"
                    value={feedbackComment}
                    onChange={(e) => setFeedbackComment(e.target.value)}
                    placeholder="Optional comment about this response..."
                    maxLength={400}
                    aria-label="Optional feedback comment"
                    className="w-full bg-slate-950/70 border border-slate-800 rounded-lg px-2.5 py-1.5 text-[11px] text-slate-200 outline-none focus:border-indigo-400"
                  />
                )}
              </div>

              {Array.isArray(result.learning_suggestions) && result.learning_suggestions.length > 0 && (
                <section aria-label="Learning suggestions" className="rounded-xl bg-slate-900/70 border border-slate-800 p-3 space-y-1.5">
                  <h4 className="text-[11px] font-semibold uppercase tracking-wider text-indigo-300">
                    Next Learning Steps
                  </h4>
                  <ul className="text-xs text-slate-300 list-disc pl-4 space-y-1">
                    {result.learning_suggestions.map((tip, i) => (
                      <li key={i}>{tip}</li>
                    ))}
                  </ul>
                </section>
              )}

              {/* RAG Sources */}
              {ragSources.length > 0 && (
                <section aria-label="RAG retrieved sources" className="space-y-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    RAG Retrieved Sources ({ragSources.length})
                  </h4>
                  <div className="space-y-1.5">
                    {ragSources.map((s, idx) => (
                      <div key={s.id ?? idx} className="p-2.5 rounded-lg bg-cyan-500/5 border border-cyan-500/20 text-xs">
                        <div className="flex justify-between gap-2 font-medium text-cyan-300">
                          <span className="truncate">{s.title || 'Reference guide'}</span>
                          {s.score != null && <span className="shrink-0">score {s.score}</span>}
                        </div>
                        {s.source && <div className="text-[11px] text-slate-400 mt-0.5 truncate">{s.source}</div>}
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Agent Trace */}
              {agentTrace.length > 0 && (
                <div className="pt-2 border-t border-slate-800">
                  <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2">
                    Agent Pipeline Trace
                  </h4>
                  <div className="space-y-1.5">
                    {agentTrace.map((t, i) => (
                      <div key={i} className="flex items-start gap-2 text-[11px] text-slate-400">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                        <div className="flex-1 min-w-0">
                          <span className="text-slate-200 font-medium">{t.step}</span>
                          {t.detail && <span className="ml-1.5">— {t.detail}</span>}
                        </div>
                        {t.ms != null && <span className="text-slate-500 shrink-0">{t.ms}ms</span>}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Follow-Up Socratic Chat */}
              <div className="pt-3 border-t border-slate-800 space-y-2.5">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-indigo-300 flex items-center gap-1.5">
                  <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                  Follow-Up Socratic Q&amp;A
                </h4>
                {chatMessages.length > 0 && (
                  <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                    {chatMessages.map((m, idx) => (
                      <div
                        key={idx}
                        className={`p-2.5 rounded-xl text-xs leading-relaxed ${
                          m.role === 'user'
                            ? 'bg-indigo-500/20 border border-indigo-500/30 text-indigo-100 ml-6 sm:ml-8'
                            : m.isError
                            ? 'bg-rose-500/10 border border-rose-500/30 text-rose-200 mr-2 sm:mr-4'
                            : 'bg-slate-900 border border-slate-800 text-slate-200 mr-2 sm:mr-4'
                        }`}
                      >
                        {m.role === 'assistant' && m.ai_unavailable && (
                          <div className="mb-1.5">
                            <span
                              title={m.ai_error || 'Live AI model was unavailable; showing offline fallback.'}
                              className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/35 text-rose-200 font-medium"
                            >
                              <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                              AI Unavailable (Demo Fallback)
                            </span>
                          </div>
                        )}
                        {cleanDisplayText(m.content)}
                      </div>
                    ))}
                  </div>
                )}
                <form onSubmit={sendFollowUp} className="flex gap-2">
                  <label htmlFor="ai-followup-input" className="sr-only">
                    Ask a follow-up question
                  </label>
                  <input
                    id="ai-followup-input"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder="Ask a follow-up question about this code..."
                    className="flex-1 min-w-0 bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-100 outline-none focus:border-indigo-400"
                  />
                  <button
                    type="submit"
                    disabled={chatLoading || !chatInput.trim()}
                    aria-label="Send follow-up question"
                    className="px-3 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white cursor-pointer shrink-0"
                  >
                    {chatLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Send className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                  </button>
                </form>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
