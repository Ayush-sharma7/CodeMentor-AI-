const DRAFT_PREFIX = 'cm_drafts'
const LEGACY_KEYS = {
  assistant: 'cm_assistant_draft',
  playground: 'cm_playground_draft',
}

const memoryFallback = new Map()
let legacyMigrated = false

function getSafeStorage() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null
    const probeKey = `${DRAFT_PREFIX}:__probe__`
    window.localStorage.setItem(probeKey, '1')
    window.localStorage.removeItem(probeKey)
    return window.localStorage
  } catch {
    return null
  }
}

function getAllKeys(storage) {
  if (!storage) return Array.from(memoryFallback.keys())
  const keys = []
  for (let i = 0; i < storage.length; i += 1) {
    const k = storage.key(i)
    if (k !== null) keys.push(k)
  }
  return keys
}

export function normalizeAccountId(userId) {
  const cleaned = String(userId || '').trim()
  if (!cleaned || cleaned === 'guest' || cleaned === 'anon') return null
  return cleaned
}

export function getAccountPrefix(userId) {
  const accountId = normalizeAccountId(userId)
  return accountId ? `${DRAFT_PREFIX}:user:${encodeURIComponent(accountId)}:` : `${DRAFT_PREFIX}:anon:`
}

export function getDraftKey(userId, scope, problemId = '') {
  const prefix = getAccountPrefix(userId)
  const safeScope = String(scope || 'general').trim()
  const safeProblem = String(problemId || '').trim()
  return safeProblem ? `${prefix}${safeScope}:${encodeURIComponent(safeProblem)}` : `${prefix}${safeScope}`
}

/**
 * Safely migrate legacy global draft keys (`cm_assistant_draft`, `cm_playground_draft`)
 * strictly into the anonymous namespace so they are never assigned to an authenticated user.
 */
export function migrateLegacyDrafts() {
  const storage = getSafeStorage()
  if (!storage) return
  if (legacyMigrated) return
  legacyMigrated = true

  for (const [scope, legacyKey] of Object.entries(LEGACY_KEYS)) {
    try {
      const legacyValue = storage.getItem(legacyKey)
      if (legacyValue !== null) {
        const anonKey = getDraftKey(null, scope)
        if (storage.getItem(anonKey) === null) {
          storage.setItem(anonKey, legacyValue)
        }
        storage.removeItem(legacyKey)
      }
    } catch {
      // ignore storage errors
    }
  }
}

export function resetDraftMigrationForTests() {
  legacyMigrated = false
  memoryFallback.clear()
}

export function loadDraft(userId, scope, problemId = '') {
  migrateLegacyDrafts()
  const key = getDraftKey(userId, scope, problemId)
  const storage = getSafeStorage()
  if (!storage) {
    return memoryFallback.has(key) ? memoryFallback.get(key) : null
  }
  try {
    return storage.getItem(key)
  } catch {
    return memoryFallback.has(key) ? memoryFallback.get(key) : null
  }
}

export function saveDraft(userId, scope, value, problemId = '') {
  migrateLegacyDrafts()
  const key = getDraftKey(userId, scope, problemId)
  const str = typeof value === 'string' ? value : ''
  const storage = getSafeStorage()
  if (!storage) {
    memoryFallback.set(key, str)
    return false
  }
  try {
    storage.setItem(key, str)
    return true
  } catch {
    memoryFallback.set(key, str)
    return false
  }
}

export function removeDraft(userId, scope, problemId = '') {
  const key = getDraftKey(userId, scope, problemId)
  memoryFallback.delete(key)
  const storage = getSafeStorage()
  if (!storage) return
  try {
    storage.removeItem(key)
  } catch {
    // ignore storage errors
  }
}

/**
 * Remove only the specified authenticated user's drafts (used on permanent account deletion).
 * Never touches anonymous drafts or any other account's drafts.
 */
export function clearUserDrafts(userId) {
  const accountId = normalizeAccountId(userId)
  if (!accountId) return 0
  const prefix = getAccountPrefix(accountId)
  const storage = getSafeStorage()
  let removed = 0

  for (const key of Array.from(memoryFallback.keys())) {
    if (key.startsWith(prefix)) {
      memoryFallback.delete(key)
      removed += 1
    }
  }

  if (!storage) return removed
  const toDelete = getAllKeys(storage).filter((k) => k.startsWith(prefix))
  for (const key of toDelete) {
    try {
      storage.removeItem(key)
      removed += 1
    } catch {
      // ignore storage errors
    }
  }
  return removed
}
