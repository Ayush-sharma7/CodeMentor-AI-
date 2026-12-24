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
  assistantHistory: (limit = 15) => request(`/assistant/history?limit=${limit}`),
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
  submitQuiz: (payload) =>
    request('/quiz/submit', { method: 'POST', body: JSON.stringify(payload) }),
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
