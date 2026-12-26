import { getSandboxCredentialStatus, verifyBearerAuth } from '../lib/auth.js'

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET')
    return res.status(405).json({ detail: 'Method not allowed.' })
  }

  const auth = verifyBearerAuth(req)
  if (!auth.ok) {
    return res.status(auth.status).json({ detail: auth.detail })
  }

  const creds = await getSandboxCredentialStatus(req)
  if (!creds.ok) {
    return res.status(503).json({
      status: 'degraded',
      isolated: false,
      network_disabled: false,
      languages: [],
      reason: creds.reason,
    })
  }

  return res.status(200).json({
    status: 'ok',
    isolated: true,
    network_disabled: true,
    languages: ['python'],
    runtime: 'vercel-sandbox-firecracker',
    credential_source: creds.source,
  })
}
