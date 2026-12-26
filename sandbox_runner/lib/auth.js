import crypto from 'node:crypto'
import { getVercelOidcToken } from '@vercel/oidc'

const MIN_KEY_LEN = 16
const MIN_AUTH_SECRET_LEN = 32
const BINDING_DOMAIN = 'cm-sandbox-binding-v1'

export function getExpectedApiKey() {
  const explicit = (process.env.REMOTE_SANDBOX_API_KEY || '').trim()
  if (explicit.length >= MIN_KEY_LEN) return explicit

  const authSecret = (process.env.AUTH_SECRET || '').trim()
  if (authSecret.length >= MIN_AUTH_SECRET_LEN) {
    return crypto.createHmac('sha256', authSecret).update(BINDING_DOMAIN).digest('hex')
  }
  return ''
}

export function verifyBearerAuth(req) {
  const expected = getExpectedApiKey()
  if (!expected) {
    return {
      ok: false,
      status: 503,
      detail: 'Sandbox runner authentication key is not configured.',
    }
  }
  const authHeader = String(req.headers?.authorization || req.headers?.Authorization || '')
  if (!authHeader.toLowerCase().startsWith('bearer ')) {
    return { ok: false, status: 401, detail: 'Missing or malformed Authorization header.' }
  }
  const supplied = authHeader.slice(7).trim()
  const a = Buffer.from(supplied, 'utf8')
  const b = Buffer.from(expected, 'utf8')
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, status: 403, detail: 'Invalid sandbox authorization token.' }
  }
  return { ok: true }
}

export async function getSandboxCredentialStatus(req) {
  let oidcErr = ''
  try {
    const oidc = await getVercelOidcToken()
    if (oidc) return { ok: true, source: 'oidc-context' }
  } catch (err) {
    // Fall through to explicit env token check; record non-secret error message
    oidcErr = err?.message || 'OIDC context unavailable'
  }

  if (process.env.VERCEL_OIDC_TOKEN) {
    return { ok: true, source: 'oidc-env' }
  }
  if (req?.headers?.['x-vercel-oidc-token']) {
    return { ok: true, source: 'oidc-header' }
  }
  const hasTeam = Boolean(process.env.VERCEL_TEAM_ID || process.env.VERCEL_ORG_ID)
  if (process.env.VERCEL_TOKEN && hasTeam && process.env.VERCEL_PROJECT_ID) {
    return { ok: true, source: 'env-token' }
  }

  return {
    ok: false,
    reason: `Vercel Sandbox credentials unavailable (${String(oidcErr || 'no OIDC or VERCEL_TOKEN').slice(0, 140)}).`,
  }
}

export async function hasSandboxCredentials(req) {
  const status = await getSandboxCredentialStatus(req)
  return status.ok
}
