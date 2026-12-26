import { Sandbox } from '@vercel/sandbox'
import { getSandboxCredentialStatus, verifyBearerAuth } from '../lib/auth.js'

const MAX_CODE_CHARS = 20000
const MAX_STDIN_CHARS = 4000
const MAX_OUTPUT_CHARS = 8000
const MAX_TIMEOUT_SECONDS = 10

const PYTHON_BOOTSTRAP = [
  'import io, json, sys',
  "with open('/vercel/sandbox/payload.json', 'r', encoding='utf-8') as _f:",
  '    _p = json.load(_f)',
  "sys.stdin = io.StringIO(_p.get('stdin', ''))",
  "_code = compile(_p.get('code', ''), '<student_code>', 'exec')",
  'del _p, _f',
  "exec(_code, {'__name__': '__main__'})",
].join('\n')

function clampOutput(text, label) {
  const s = String(text || '')
  if (s.length <= MAX_OUTPUT_CHARS) return s
  return `${s.slice(0, MAX_OUTPUT_CHARS - 60)}\n[${label} truncated: output limit exceeded]`
}

async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buf.length
    if (size > 128 * 1024) {
      throw Object.assign(new Error('Request payload too large.'), { statusCode: 413 })
    }
    chunks.push(buf)
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim()
  if (!raw) return {}
  return JSON.parse(raw)
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return res.status(405).json({ detail: 'Method not allowed.' })
  }

  const auth = verifyBearerAuth(req)
  if (!auth.ok) {
    return res.status(auth.status).json({ detail: auth.detail })
  }

  const creds = await getSandboxCredentialStatus(req)
  if (!creds.ok) {
    return res.status(503).json({ detail: creds.reason })
  }

  let body
  try {
    body = await readJsonBody(req)
  } catch (err) {
    return res.status(err?.statusCode || 400).json({ detail: err?.message || 'Invalid JSON body.' })
  }

  const language = String(body.language || 'python').trim().toLowerCase()
  if (language !== 'python') {
    return res.status(400).json({ detail: 'Only Python execution is supported.' })
  }

  const code = typeof body.code === 'string' ? body.code : ''
  if (!code.trim()) {
    return res.status(400).json({ detail: 'Code cannot be empty.' })
  }
  if (code.length > MAX_CODE_CHARS) {
    return res.status(422).json({ detail: `Code exceeds max length of ${MAX_CODE_CHARS} characters.` })
  }

  const stdin = typeof body.stdin === 'string' ? body.stdin.slice(0, MAX_STDIN_CHARS) : ''
  const rawTimeout = Number(body.timeout)
  const timeoutSec = Number.isFinite(rawTimeout)
    ? Math.max(1, Math.min(MAX_TIMEOUT_SECONDS, Math.floor(rawTimeout)))
    : 4

  const startedAt = Date.now()
  let sandbox = null
  try {
    sandbox = await Sandbox.create({
      resources: { vcpus: 1 },
      timeout: Math.max(30_000, (timeoutSec + 20) * 1000),
      networkPolicy: 'deny-all',
      persistent: false,
      tags: { app: 'codementor-ai' },
    })

    await sandbox.writeFiles([
      {
        path: '/vercel/sandbox/payload.json',
        content: Buffer.from(JSON.stringify({ code, stdin }), 'utf8'),
      },
    ])

    const cmdStart = Date.now()
    const result = await sandbox.runCommand({
      cmd: 'timeout',
      args: ['--signal=KILL', String(timeoutSec), 'python3', '-I', '-u', '-c', PYTHON_BOOTSTRAP],
      cwd: '/vercel/sandbox',
    })
    const runtimeMs = Math.round((Date.now() - cmdStart) * 10) / 10
    const exitCode = typeof result.exitCode === 'number' ? result.exitCode : -1
    const timedOut = exitCode === 124 || exitCode === 137

    const [rawOut, rawErr] = await Promise.all([result.stdout(), result.stderr()])
    const stdout = clampOutput(rawOut, 'stdout')
    const stderr = timedOut
      ? `Execution timed out after ${timeoutSec}s.`
      : clampOutput(rawErr, 'stderr')

    return res.status(200).json({
      stdout,
      stderr,
      exit_code: timedOut ? -1 : exitCode,
      timed_out: timedOut,
      runtime_ms: runtimeMs,
    })
  } catch (err) {
    const elapsed = Math.round((Date.now() - startedAt) * 10) / 10
    const safeMsg = String(err?.message || err || 'Unknown error').slice(0, 200)
    console.error('Vercel Sandbox execution failed:', err?.name || 'Error', err?.status || '', safeMsg)
    return res.status(503).json({
      detail: `Isolated microVM execution failed: ${safeMsg}`,
      runtime_ms: elapsed,
    })
  } finally {
    if (sandbox) {
      await sandbox.stop().catch(() => {})
      await sandbox.delete().catch(() => {})
    }
  }
}
