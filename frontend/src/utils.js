export function formatErrorDetail(data, fallback = 'Request failed') {
  if (!data) return fallback
  if (typeof data.detail === 'string' && data.detail.trim()) return data.detail.trim()
  if (data.detail) return JSON.stringify(data.detail)
  return fallback
}

export function getInitials(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'CM'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

export function formatTimer(totalSeconds = 0) {
  const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0))
  return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`
}

export function validatePasswordClient(password = '') {
  if (password.length < 8) return 'Password must be at least 8 characters long.'
  if (password.length > 128) return 'Password must be at most 128 characters long.'
  if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[\d\W_]/.test(password)) {
    return 'Include an uppercase letter, a lowercase letter, and a number or symbol.'
  }
  return ''
}

export function downloadTextFile(content, filename, mimeType = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.rel = 'noopener'
  link.style.display = 'none'
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function getChartTheme(theme = 'dark') {
  const isLight = theme === 'light'
  return {
    grid: isLight ? '#cbd5e1' : '#27272a',
    axis: isLight ? '#475569' : '#a1a1aa',
    tooltipBg: isLight ? '#ffffff' : '#18181b',
    tooltipBorder: isLight ? '#cbd5e1' : '#3f3f46',
    tooltipText: isLight ? '#0f172a' : '#f4f4f5',
    polarGrid: isLight ? '#cbd5e1' : '#334155',
    polarText: isLight ? '#334155' : '#cbd5e1',
  }
}

export const MODULE_IDS = [
  'dashboard',
  'assistant',
  'dsa',
  'playground',
  'quiz',
  'interview',
  'roadmap',
  'snippets',
  'analytics',
]

export function parseModuleFromLocation(loc = window.location) {
  const rawHash = (loc?.hash || '').replace(/^#\/?/, '').trim().toLowerCase().split('?')[0]
  if (rawHash && MODULE_IDS.includes(rawHash)) return rawHash
  const rawPath = (loc?.pathname || '/').replace(/^\/+|\/+$/g, '').split('/')[0].toLowerCase()
  if (!rawPath) return 'dashboard'
  return MODULE_IDS.includes(rawPath) ? rawPath : 'dashboard'
}

export function parseProblemFromLocation(loc = window.location) {
  try {
    const search = loc?.search || ''
    if (search) {
      const p = new URLSearchParams(search).get('problem')
      if (p) return p.trim()
    }
    const hash = loc?.hash || ''
    const qIdx = hash.indexOf('?')
    if (qIdx >= 0) {
      const p = new URLSearchParams(hash.slice(qIdx + 1)).get('problem')
      if (p) return p.trim()
    }
  } catch {
    // ignore malformed query string
  }
  return ''
}

export function moduleToPath(moduleId, params = {}) {
  const base = moduleId === 'dashboard' ? '/' : `/${moduleId}`
  const search = new URLSearchParams()
  if (params?.problem) search.set('problem', String(params.problem))
  const qs = search.toString()
  return qs ? `${base}?${qs}` : base
}

export function isValidDashboardPayload(payload) {
  return Boolean(
    payload &&
      typeof payload === 'object' &&
      !Array.isArray(payload) &&
      payload.user &&
      typeof payload.user === 'object' &&
      !Array.isArray(payload.user) &&
      payload.stats &&
      typeof payload.stats === 'object' &&
      !Array.isArray(payload.stats)
  )
}
