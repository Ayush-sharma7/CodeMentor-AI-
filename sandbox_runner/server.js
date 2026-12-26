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

export default app
