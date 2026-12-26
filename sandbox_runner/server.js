import express from 'express'
import healthHandler from './api/health.js'
import runHandler from './api/run.js'

const app = express()
app.disable('x-powered-by')
app.use(express.json({ limit: '128kb' }))

app.get('/health', (req, res) => healthHandler(req, res))
app.get('/api/health', (req, res) => healthHandler(req, res))
app.post('/run', (req, res) => runHandler(req, res))
app.post('/api/run', (req, res) => runHandler(req, res))

app.use((err, _req, res, _next) => {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ detail: 'Invalid JSON request body.' })
  }
  console.error('sandbox_runner unhandled error:', err?.message || err)
  return res.status(500).json({ detail: 'Sandbox runner internal error.' })
})

export default app
