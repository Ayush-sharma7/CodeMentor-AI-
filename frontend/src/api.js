import { downloadTextFile, formatErrorDetail } from './utils.js'

const API_ROOT = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '')
const API_BASE = `${API_ROOT}/api`
const TOKEN_KEY = 'cm_auth_token'
const DEFAULT_TIMEOUT_MS = 20000

export const authStorage = {
  getToken: () => {
    try {
      return localStorage.getItem(TOKEN_KEY) || ''
    } catch {
      return ''
    }
  },
  setToken: (token) => {
    try {
      if (token) localStorage.setItem(TOKEN_KEY, token)
      else localStorage.removeItem(TOKEN_KEY)
    } catch {
      // ignore storage errors
    }
  },
}

function createTimeoutController(timeoutMs, externalSignal) {
  const controller = new AbortController()
  let timedOut = false
  const timer =
    timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true
          controller.abort()
        }, timeoutMs)
      : null

  const onExternalAbort = () => controller.abort()
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort()
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true })
    }
  }

  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    cleanup: () => {
      if (timer) clearTimeout(timer)
      if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort)
    },
  }
}

export function formatHttpErrorMessage(status, detail, retryAfterRaw = '') {
  if (detail && String(detail).trim()) {
    if (status === 429 && retryAfterRaw) {
      const secs = Number(retryAfterRaw)
      if (Number.isFinite(secs) && secs > 0) {
        return `${String(detail).trim()} (retry in ${Math.ceil(secs)}s)`
      }
    }
    return String(detail).trim()
  }
  if (status === 401) return 'Your session expired or authentication is required. Please sign in.'
  if (status === 403) return 'You do not have permission to perform this action.'
  if (status === 404) return 'The requested resource was not found.'
  if (status === 422) return 'Please check your input values and try again.'
  if (status === 429) {
    const secs = Number(retryAfterRaw)
    if (Number.isFinite(secs) && secs > 0) {
      return `Too many requests. Please wait ${Math.ceil(secs)}s before retrying.`
    }
    return 'Rate limit exceeded. Please wait a moment before retrying.'
  }
  if (status >= 500) return `Server error (${status}). Please try again shortly.`
  return `Request failed (${status}).`
}

async function parseErrorResponse(res, fallback) {
  let detail = ''
  const retryAfter = res.headers?.get?.('retry-after') || ''
  try {
    const contentType = res.headers?.get?.('content-type') || ''
    if (contentType.includes('application/json')) {
      const data = await res.json()
      detail = formatErrorDetail(data, '')
    } else {
      const text = await res.text()
      if (/FUNCTION_INVOCATION_FAILED/i.test(text)) {
        detail = 'Backend API failed to start (HTTP 500). Check required server environment variables and deployment logs.'
      } else if (text && text.length < 300 && !text.trim().startsWith('<')) {
        detail = text.trim()
      }
    }
  } catch {
    // keep status fallback message
  }
  const msg = formatHttpErrorMessage(res.status, detail || '', retryAfter) || `${fallback} (${res.status})`
  const err = new Error(msg)
  err.status = res.status
  if (retryAfter) {
    const secs = Number(retryAfter)
    if (Number.isFinite(secs) && secs > 0) err.retryAfterSeconds = Math.ceil(secs)
  }
  return err
}

/**
 * Parse buffered SSE text per the EventSource framing rules:
 * - Supports both CRLF (\r\n) and LF (\n) line endings
 * - Joins multiline `data:` lines with `\n`
 * - Ignores empty blocks and comment lines starting with `:`
 * - Safely skips malformed JSON payloads without breaking the stream
 * - Flushes any trailing complete `data:` event when `flush` is true
 */
export function extractSSEEvents(rawBuffer, flush = false) {
  const normalized = String(rawBuffer || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  const blocks = normalized.split('\n\n')
  const remainder = flush ? '' : blocks.pop() || ''
  const events = []

  for (const block of blocks) {
    if (!block.trim()) continue
    const dataLines = []
    for (const line of block.split('\n')) {
      if (!line || line.startsWith(':')) continue
      if (line.startsWith('data:')) {
        const value = line.slice(5)
        dataLines.push(value.startsWith(' ') ? value.slice(1) : value)
      }
    }
    if (dataLines.length === 0) continue
    const payload = dataLines.join('\n').trim()
    if (!payload || payload === '[DONE]') continue
    try {
      const parsed = JSON.parse(payload)
      if (parsed && typeof parsed === 'object') {
        events.push(parsed)
      }
    } catch {
      // skip malformed JSON event rather than freezing or crashing the stream
    }
  }

  return { events, remainder }
}

export async function consumeSSEStream(reader, onEvent, signal = null) {
  const decoder = new TextDecoder()
  let buffer = ''
  let finalResult = null

  try {
    while (true) {
      if (signal?.aborted) {
        const abortErr = new Error('Request aborted')
        abortErr.name = 'AbortError'
        throw abortErr
      }
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const { events, remainder } = extractSSEEvents(buffer, false)
      buffer = remainder
      for (const evt of events) {
        if (evt.type === 'error') {
          throw new Error(evt.detail || 'AI stream error.')
        }
        if (evt.type === 'done') finalResult = evt.result
        onEvent?.(evt)
      }
    }

    buffer += decoder.decode()
    if (buffer.trim()) {
      const { events } = extractSSEEvents(buffer, true)
      for (const evt of events) {
        if (evt.type === 'error') {
          throw new Error(evt.detail || 'AI stream error.')
        }
        if (evt.type === 'done') finalResult = evt.result
        onEvent?.(evt)
      }
    }
    return finalResult
  } finally {
    try {
      if (signal?.aborted && typeof reader.cancel === 'function') {
        await reader.cancel()
      }
    } catch {
      // ignore cancel errors
    }
    try {
      if (typeof reader.releaseLock === 'function') reader.releaseLock()
    } catch {
      // ignore release errors
    }
  }
}

async function request(path, options = {}) {
  const { timeoutMs = DEFAULT_TIMEOUT_MS, signal: externalSignal, headers: extraHeaders, ...fetchOpts } = options
  const token = authStorage.getToken()
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(extraHeaders || {}),
  }
  const { signal, didTimeout, cleanup } = createTimeoutController(timeoutMs, externalSignal)
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      ...fetchOpts,
      headers,
      signal,
    })
    if (!res.ok) {
      throw await parseErrorResponse(res, 'Request failed')
    }
    if (res.status === 204 || res.headers?.get?.('content-length') === '0') {
      return null
    }
    const text = await res.text()
    if (!text.trim()) return null
    try {
      return JSON.parse(text)
    } catch (parseErr) {
      throw new Error('Server returned an unexpected non-JSON response.', { cause: parseErr })
    }
  } catch (err) {
    if (err?.name === 'AbortError') {
      if (didTimeout()) {
        const timeoutErr = new Error('Request timed out. Please check your connection and retry.', { cause: err })
        timeoutErr.isTimeout = true
        throw timeoutErr
      }
      throw err
    }
    if (err instanceof TypeError) {
      const netErr = new Error('Unable to reach the server. Please verify the backend is online.', { cause: err })
      netErr.isNetworkError = true
      throw netErr
    }
    throw err
  } finally {
    cleanup()
  }
}

function waitForRetry(ms, signal) {
  return new Promise((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer)
      const err = new Error('Request aborted')
      err.name = 'AbortError'
      reject(err)
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort)
      resolve()
    }, ms)
    if (signal?.aborted) abort()
    else signal?.addEventListener('abort', abort, { once: true })
  })
}

// Retry a transient read once within the original timeout budget.
async function readRequest(path, options = {}) {
  const { timeoutMs = DEFAULT_TIMEOUT_MS, signal } = options
  if (timeoutMs <= 0) return request(path, options)
  const deadline = Date.now() + timeoutMs
  try {
    return await request(path, { ...options, timeoutMs: Math.max(1, Math.floor(timeoutMs * 0.6)) })
  } catch (err) {
    const transient = err?.isTimeout || err?.isNetworkError || [502, 503, 504].includes(err?.status)
    const remaining = deadline - Date.now()
    if (!transient || signal?.aborted || remaining <= 1) throw err
    await waitForRetry(Math.min(250, Math.floor(remaining / 10)), signal)
    const retryBudget = deadline - Date.now()
    if (retryBudget <= 0) throw err
    return request(path, { ...options, timeoutMs: retryBudget })
  }
}

export const api = {
  health: (options = {}) => readRequest('/health', { timeoutMs: 8000, ...options }),
  presets: (options = {}) => request('/presets', options),
  dashboard: (options = {}) => readRequest('/dashboard', { timeoutMs: 12000, ...options }),
  assistant: (payload, options = {}) =>
    request('/assistant', { method: 'POST', body: JSON.stringify(payload), timeoutMs: 60000, ...options }),
  assistantStream: async (payload, onEvent, options = {}) => {
    const token = authStorage.getToken()
    const { signal, didTimeout, cleanup } = createTimeoutController(options.timeoutMs ?? 60000, options.signal)
    try {
      const res = await fetch(`${API_BASE}/assistant/stream`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(payload),
        signal,
      })
      if (!res.ok) {
        throw await parseErrorResponse(res, 'Stream request failed')
      }
      if (!res.body || typeof res.body.getReader !== 'function') {
        const data = await request('/assistant', {
          method: 'POST',
          body: JSON.stringify(payload),
          signal: options.signal,
          timeoutMs: 60000,
        })
        onEvent?.({ type: 'done', result: data })
        return data
      }
      return await consumeSSEStream(res.body.getReader(), onEvent, signal)
    } catch (err) {
      if (err?.name === 'AbortError' && didTimeout()) {
        throw new Error('AI response timed out. Please try again.', { cause: err })
      }
      if (err instanceof TypeError) {
        throw new Error('Network connection lost while contacting the AI mentor.', { cause: err })
      }
      throw err
    } finally {
      cleanup()
    }
  },
  assistantHistory: (limit = 20, q = '', options = {}) =>
    request(`/assistant/history?limit=${limit}${q ? `&q=${encodeURIComponent(q)}` : ''}`, options),
  snippets: {
    list: (q = '', favorite = false, options = {}) => {
      const p = new URLSearchParams()
      if (q) p.set('q', q)
      if (favorite) p.set('favorite', 'true')
      return request(`/snippets?${p.toString()}`, options)
    },
    create: (payload) =>
      request('/snippets', { method: 'POST', body: JSON.stringify(payload) }),
    update: (id, payload) =>
      request(`/snippets/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
    toggleFavorite: (id) =>
      request(`/snippets/${id}/favorite`, { method: 'PATCH' }),
    remove: (id) =>
      request(`/snippets/${id}`, { method: 'DELETE' }),
  },
  feedback: (payload) =>
    request('/feedback', { method: 'POST', body: JSON.stringify(payload) }),
  downloadReport: async (format = 'markdown') => {
    const token = authStorage.getToken()
    const { signal, didTimeout, cleanup } = createTimeoutController(15000)
    try {
      const res = await fetch(`${API_BASE}/reports/progress?format=${encodeURIComponent(format)}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        signal,
      })
      if (!res.ok) {
        throw await parseErrorResponse(res, 'Could not export report')
      }
      const isJson = format === 'json'
      const text = isJson ? JSON.stringify(await res.json(), null, 2) : await res.text()
      const ext = isJson ? 'json' : 'md'
      const mime = isJson ? 'application/json;charset=utf-8' : 'text/markdown;charset=utf-8'
      downloadTextFile(text, `codementor_progress_report.${ext}`, mime)
    } catch (err) {
      if (err?.name === 'AbortError' && didTimeout()) {
        throw new Error('Report export timed out. Please retry.', { cause: err })
      }
      if (err instanceof TypeError) {
        throw new Error('Unable to reach server to export report.', { cause: err })
      }
      throw err
    } finally {
      cleanup()
    }
  },
  chat: (payload, options = {}) =>
    request('/chat', { method: 'POST', body: JSON.stringify(payload), timeoutMs: 45000, ...options }),
  topics: (options = {}) => readRequest('/dsa/topics', options),
  problems: (topic = 'All', difficulty = 'All', options = {}) => {
    const params = new URLSearchParams()
    if (topic && topic !== 'All') params.set('topic', topic)
    if (difficulty && difficulty !== 'All') params.set('difficulty', difficulty)
    return readRequest(`/dsa/problems?${params.toString()}`, options)
  },
  problem: (id, options = {}) => readRequest(`/dsa/problems/${encodeURIComponent(id)}`, options),
  searchProblems: (q, options = {}) => readRequest(`/dsa/search?q=${encodeURIComponent(q)}`, options),
  toggleBookmark: (problemId) =>
    request(`/dsa/problems/${encodeURIComponent(problemId)}/bookmark`, { method: 'POST' }),
  bookmarks: (options = {}) => request('/dsa/bookmarks', options),
  languages: (options = {}) => request('/languages', options),
  traceCode: (code, language = 'python', options = {}) =>
    request('/playground/trace', { method: 'POST', body: JSON.stringify({ code, language }), timeoutMs: 15000, ...options }),
  aiFeedback: (payload) =>
    request('/assistant/feedback', { method: 'POST', body: JSON.stringify(payload) }),
  revisions: (options = {}) => request('/revision', options),
  reviewRevision: (payload) =>
    request('/revision/review', { method: 'POST', body: JSON.stringify(payload) }),
  runCode: (payload, options = {}) =>
    request('/playground/run', { method: 'POST', body: JSON.stringify(payload), timeoutMs: 25000, ...options }),
  quiz: (difficulty, options = {}) => request(`/quiz?difficulty=${encodeURIComponent(difficulty)}`, options),
  generateQuiz: (payload, options = {}) =>
    request('/quiz/generate', { method: 'POST', body: JSON.stringify(payload), timeoutMs: 45000, ...options }),
  submitQuiz: (payload) =>
    request('/quiz/submit', { method: 'POST', body: JSON.stringify(payload) }),
  roadmap: (level = 'Beginner', options = {}) =>
    readRequest(`/roadmap?level=${encodeURIComponent(level)}`, options),
  interview: {
    start: (payload, options = {}) =>
      request('/interview/start', { method: 'POST', body: JSON.stringify(payload), timeoutMs: 45000, ...options }),
    evaluate: (payload, options = {}) =>
      request('/interview/evaluate', { method: 'POST', body: JSON.stringify(payload), timeoutMs: 45000, ...options }),
    retry: (sessionId, options = {}) =>
      request('/interview/retry', { method: 'POST', body: JSON.stringify({ session_id: sessionId }), timeoutMs: 75000, ...options }),
    history: (limit = 12, { offset = 0, ...options } = {}) =>
      request(`/interview/history?limit=${limit}&offset=${offset}`, { cache: 'no-store', ...options }),
  },
  knowledge: (options = {}) => request('/knowledge', options),
  addKnowledge: (filename, content) =>
    request('/knowledge', { method: 'POST', body: JSON.stringify({ filename, content }) }),
  admin: {
    diagnostics: (options = {}) => request('/health/diagnostics', { timeoutMs: 15000, ...options }),
    metrics: (options = {}) => request('/metrics', { timeoutMs: 10000, ...options }),
  },
  auth: {
    signup: (payload) =>
      request('/auth/signup', { method: 'POST', body: JSON.stringify(payload) }),
    signin: (payload) =>
      request('/auth/signin', { method: 'POST', body: JSON.stringify(payload) }),
    me: (options = {}) => request('/auth/me', { timeoutMs: 10000, ...options }),
    updateProfile: (payload) =>
      request('/auth/profile', { method: 'PATCH', body: JSON.stringify(payload) }),
    changePassword: (payload) =>
      request('/auth/change-password', { method: 'POST', body: JSON.stringify(payload) }),
    deleteAccount: () =>
      request('/auth/account', { method: 'DELETE' }),
    signout: () => request('/auth/signout', { method: 'POST' }),
    signoutAll: () => request('/auth/signout-all', { method: 'POST' }),
    forgotPassword: (email) =>
      request('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) }),
    exportData: async () => {
      const data = await request('/auth/export', { timeoutMs: 20000 })
      downloadTextFile(JSON.stringify(data, null, 2), 'codementor_account_data.json', 'application/json;charset=utf-8')
      return data
    },
  },
}
