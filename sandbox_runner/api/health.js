import { hasSandboxCredentials, verifyBearerAuth } from '../lib/auth.js'

export default function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET')
    return res.status(405).json({ detail: 'Method not allowed.' })
  }

  const auth = verifyBearerAuth(req)
  if (!auth.ok) {
    return res.status(auth.status).json({ detail: auth.detail })
  }

  if (!hasSandboxCredentials()) {
    return res.status(503).json({
      status: 'degraded',
      isolated: false,
      network_disabled: false,
      languages: [],
      reason: 'Vercel Sandbox credentials (VERCEL_OIDC_TOKEN) are unavailable in this runtime.',
    })
  }

  return res.status(200).json({
    status: 'ok',
    isolated: true,
    network_disabled: true,
    languages: ['python'],
    runtime: 'vercel-sandbox-firecracker',
  })
}
