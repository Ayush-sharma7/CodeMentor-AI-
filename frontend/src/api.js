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

async function parseErrorResponse(res, fallback) {
  let msg = `${fallback} (${res.status})`
  try {
    const contentType = res.headers?.get?.('content-type') || ''
    if (contentType.includes('application/json')) {
      const data = await res.json()
      msg = formatErrorDetail(data, msg)
    } else {
      const text = await res.text()
      if (text && text.length < 300 && !text.trim().startsWith('<')) {
        msg = text.trim()
      }
    }
  } catch {
    // keep default status message
  }
  const err = new Error(msg)
  err.status = res.status
  return err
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
    return await res.json()
  } catch (err) {
    if (err?.name === 'AbortError') {
      if (didTimeout()) {
        const timeoutErr = new Error('Request timed out. Please check your connection and retry.')
        timeoutErr.isTimeout = true
        throw timeoutErr
      }
      throw err
    }
    if (err instanceof TypeError) {
      const netErr = new Error('Unable to reach the server. Please verify the backend is online.')
      netErr.isNetworkError = true
      throw netErr
    }
    throw err
  } finally {
    cleanup()
  }
}

export const api = {
  health: (options = {}) => request('/health', { timeoutMs: 8000, ...options }),
  presets: (options = {}) => request('/presets', options),
  dashboard: (options = {}) => request('/dashboard', { timeoutMs: 12000, ...options }),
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
      if (!res.body) {
        const data = await request('/assistant', {
          method: 'POST',
          body: JSON.stringify(payload),
          signal: options.signal,
          timeoutMs: 60000,
        })
        onEvent?.({ type: 'done', result: data })
        return data
      }
      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      let finalResult = null
      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const parts = buffer.split('\n\n')
        buffer = parts.pop() || ''
        for (const block of parts) {
          const line = block.trim()
          if (!line.startsWith('data: ')) continue
          let evt
          try {
            evt = JSON.parse(line.slice(6))
          } catch {
            continue
          }
          if (evt.type === 'error') {
            throw new Error(evt.detail || 'AI stream error.')
          }
          if (evt.type === 'done') finalResult = evt.result
          onEvent?.(evt)
        }
      }
      return finalResult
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
  topics: (options = {}) => request('/dsa/topics', options),
  problems: (topic = 'All', difficulty = 'All', options = {}) => {
    const params = new URLSearchParams()
    if (topic && topic !== 'All') params.set('topic', topic)
    if (difficulty && difficulty !== 'All') params.set('difficulty', difficulty)
    return request(`/dsa/problems?${params.toString()}`, options)
  },
  problem: (id, options = {}) => request(`/dsa/problems/${encodeURIComponent(id)}`, options),
  searchProblems: (q, options = {}) => request(`/dsa/search?q=${encodeURIComponent(q)}`, options),
  runCode: (payload, options = {}) =>
    request('/playground/run', { method: 'POST', body: JSON.stringify(payload), timeoutMs: 25000, ...options }),
  quiz: (difficulty, options = {}) => request(`/quiz?difficulty=${encodeURIComponent(difficulty)}`, options),
  generateQuiz: (payload, options = {}) =>
    request('/quiz/generate', { method: 'POST', body: JSON.stringify(payload), timeoutMs: 45000, ...options }),
  submitQuiz: (payload) =>
    request('/quiz/submit', { method: 'POST', body: JSON.stringify(payload) }),
  roadmap: (level = 'Beginner', options = {}) =>
    request(`/roadmap?level=${encodeURIComponent(level)}`, options),
  interview: {
    start: (payload, options = {}) =>
      request('/interview/start', { method: 'POST', body: JSON.stringify(payload), timeoutMs: 45000, ...options }),
    evaluate: (payload, options = {}) =>
      request('/interview/evaluate', { method: 'POST', body: JSON.stringify(payload), timeoutMs: 45000, ...options }),
    history: (limit = 12, options = {}) => request(`/interview/history?limit=${limit}`, options),
  },
  knowledge: (options = {}) => request('/knowledge', options),
  addKnowledge: (filename, content) =>
    request('/knowledge', { method: 'POST', body: JSON.stringify({ filename, content }) }),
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
  },
}
