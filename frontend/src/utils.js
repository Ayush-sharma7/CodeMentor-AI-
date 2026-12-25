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
