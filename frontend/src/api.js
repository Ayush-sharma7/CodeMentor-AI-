const API_ROOT = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '')
const API_BASE = `${API_ROOT}/api`
const TOKEN_KEY = 'cm_auth_token'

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

async function request(path, options = {}) {
  const token = authStorage.getToken()
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  }
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  })
  if (!res.ok) {
    let msg = `Request failed (${res.status})`
    try {
      const data = await res.json()
      if (data?.detail) msg = typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail)
    } catch {
      const text = await res.text()
      if (text) msg = text
    }
    throw new Error(msg)
  }
  return res.json()
}

export const api = {
  health: () => request('/health'),
  presets: () => request('/presets'),
  dashboard: () => request('/dashboard'),
  assistant: (payload) =>
    request('/assistant', { method: 'POST', body: JSON.stringify(payload) }),
  assistantStream: async (payload, onEvent, options = {}) => {
    const token = authStorage.getToken()
    const res = await fetch(`${API_BASE}/assistant/stream`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(payload),
      signal: options.signal,
    })
    if (!res.ok) {
      let msg = `Stream request failed (${res.status})`
      try {
        const data = await res.json()
        if (data?.detail) msg = typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail)
      } catch {
        // ignore parse errors
      }
      throw new Error(msg)
    }
    if (!res.body) {
      const data = await request('/assistant', { method: 'POST', body: JSON.stringify(payload), signal: options.signal })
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
  },
  assistantHistory: (limit = 20, q = '') =>
    request(`/assistant/history?limit=${limit}${q ? `&q=${encodeURIComponent(q)}` : ''}`),
  snippets: {
    list: (q = '', favorite = false) => {
      const p = new URLSearchParams()
      if (q) p.set('q', q)
      if (favorite) p.set('favorite', 'true')
      return request(`/snippets?${p.toString()}`)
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
    const res = await fetch(`${API_BASE}/reports/progress?format=${format}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
    if (!res.ok) throw new Error('Could not export report.')
    const text = format === 'json' ? JSON.stringify(await res.json(), null, 2) : await res.text()
    const ext = format === 'json' ? 'json' : 'md'
    const blob = new Blob([text], { type: format === 'json' ? 'application/json' : 'text/markdown' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `codementor_progress_report.${ext}`
    a.click()
    URL.revokeObjectURL(url)
  },
  chat: (payload) =>
    request('/chat', { method: 'POST', body: JSON.stringify(payload) }),
  topics: () => request('/dsa/topics'),
  problems: (topic = 'All', difficulty = 'All') => {
    const params = new URLSearchParams()
    if (topic && topic !== 'All') params.set('topic', topic)
    if (difficulty && difficulty !== 'All') params.set('difficulty', difficulty)
    return request(`/dsa/problems?${params.toString()}`)
  },
  problem: (id) => request(`/dsa/problems/${id}`),
  searchProblems: (q) => request(`/dsa/search?q=${encodeURIComponent(q)}`),
  runCode: (payload) =>
    request('/playground/run', { method: 'POST', body: JSON.stringify(payload) }),
  quiz: (difficulty) => request(`/quiz?difficulty=${encodeURIComponent(difficulty)}`),
  generateQuiz: (payload) =>
    request('/quiz/generate', { method: 'POST', body: JSON.stringify(payload) }),
  submitQuiz: (payload) =>
    request('/quiz/submit', { method: 'POST', body: JSON.stringify(payload) }),
  roadmap: (level = 'Beginner') =>
    request(`/roadmap?level=${encodeURIComponent(level)}`),
  interview: {
    start: (payload) =>
      request('/interview/start', { method: 'POST', body: JSON.stringify(payload) }),
    evaluate: (payload) =>
      request('/interview/evaluate', { method: 'POST', body: JSON.stringify(payload) }),
    history: (limit = 12) => request(`/interview/history?limit=${limit}`),
  },
  knowledge: () => request('/knowledge'),
  addKnowledge: (filename, content) =>
    request('/knowledge', { method: 'POST', body: JSON.stringify({ filename, content }) }),
  auth: {
    signup: (payload) =>
      request('/auth/signup', { method: 'POST', body: JSON.stringify(payload) }),
    signin: (payload) =>
      request('/auth/signin', { method: 'POST', body: JSON.stringify(payload) }),
    me: () => request('/auth/me'),
    updateProfile: (payload) =>
      request('/auth/profile', { method: 'PATCH', body: JSON.stringify(payload) }),
    changePassword: (payload) =>
      request('/auth/change-password', { method: 'POST', body: JSON.stringify(payload) }),
    deleteAccount: () =>
      request('/auth/account', { method: 'DELETE' }),
    signout: () => request('/auth/signout', { method: 'POST' }),
  },
}
