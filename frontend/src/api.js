const API_ROOT = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '')
const API_BASE = `${API_ROOT}/api`

async function request(path, options = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  })
  if (!res.ok) {
    const text = await res.text()
    throw new Error(text || `Request failed (${res.status})`)
  }
  return res.json()
}

export const api = {
  health: () => request('/health'),
  presets: () => request('/presets'),
  dashboard: () => request('/dashboard'),
  assistant: (payload) =>
    request('/assistant', { method: 'POST', body: JSON.stringify(payload) }),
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
}
