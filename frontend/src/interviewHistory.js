export function interviewStatus(row = {}) {
  if (row.score !== null && row.score !== undefined) return 'scored'
  if (row.evaluation_status === 'scored') return 'scored'
  if (row.evaluation_status === 'unscored' || row.evaluated_at || row.verdict) return 'unscored'
  return 'pending'
}

function preferHistoryRow(current, incoming) {
  if (!current) return incoming
  const currentStatus = interviewStatus(current)
  const incomingStatus = interviewStatus(incoming)
  if (incomingStatus === 'pending' && currentStatus !== 'pending') return current
  if (currentStatus === 'pending' && incomingStatus !== 'pending') return incoming
  const currentTime = Date.parse(current.evaluated_at || '') || 0
  const incomingTime = Date.parse(incoming.evaluated_at || '') || 0
  if (currentTime > incomingTime) return current
  if (currentTime === incomingTime && currentStatus === 'scored' && incomingStatus !== 'scored') return current
  return { ...current, ...incoming }
}

export function mergeInterviewHistory(current, incoming, append = false) {
  const byId = new Map(current.map((row) => [row.id, row]))
  for (const row of incoming) {
    if (row?.id) byId.set(row.id, preferHistoryRow(byId.get(row.id), row))
  }
  const ordered = append ? [...current, ...incoming] : [...incoming, ...current]
  const seen = new Set()
  return ordered.flatMap((row) => {
    if (!row?.id || seen.has(row.id)) return []
    seen.add(row.id)
    return [byId.get(row.id)]
  })
}

export function applyInterviewEvaluation(current, result, session) {
  const row = { ...session, ...result, id: result?.id || session?.id }
  if (!row.id) return current
  if (current.some((item) => item.id === row.id)) {
    return current.map((item) => item.id === row.id ? { ...item, ...row } : item)
  }
  return [row, ...current]
}
