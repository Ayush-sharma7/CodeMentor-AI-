import React, { useCallback, useEffect, useRef, useState } from 'react'
import { X, Activity, Database, ShieldCheck, ShieldAlert, RotateCcw, Loader2 } from 'lucide-react'
import { api } from '../api.js'
import { useModalAccessibility } from '../hooks/useModalAccessibility.js'

export default function AdminDiagnosticsModal({ open, onClose }) {
  const modalRef = useRef(null)
  const [diag, setDiag] = useState(null)
  const [metricsData, setMetricsData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const mountedRef = useRef(true)

  useModalAccessibility(open, modalRef, onClose)

  const loadAll = useCallback(async () => {
    setLoading(true)
    setError('')
    const [dRes, mRes] = await Promise.allSettled([api.admin.diagnostics(), api.admin.metrics()])
    if (!mountedRef.current) return
    if (dRes.status === 'fulfilled') setDiag(dRes.value)
    if (mRes.status === 'fulfilled') setMetricsData(mRes.value)
    if (dRes.status === 'rejected' && mRes.status === 'rejected') {
      setError(dRes.reason?.message || 'Could not load admin diagnostics.')
    } else if (dRes.status === 'rejected') {
      setError(`Diagnostics warning: ${dRes.reason?.message || 'Unavailable'}`)
    } else if (mRes.status === 'rejected') {
      setError(`Metrics warning: ${mRes.reason?.message || 'Unavailable'}`)
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    mountedRef.current = true
    if (open) loadAll()
    return () => {
      mountedRef.current = false
    }
  }, [open, loadAll])

  if (!open) return null

  const statusRows = diag
    ? [
        { label: 'Database', value: `${diag.db_provider} (${diag.db_healthy ? 'healthy' : 'error'})`, ok: diag.db_healthy },
        { label: 'DSA Seed', value: diag.db_seed_ok ? 'ok' : diag.db_seed_error || 'missing', ok: diag.db_seed_ok },
        { label: 'Tables Checked', value: `${diag.db_table_count - (diag.missing_tables?.length || 0)}/${diag.db_table_count}`, ok: !(diag.missing_tables?.length) },
        { label: 'Missing RPCs', value: diag.missing_rpcs?.length ? diag.missing_rpcs.join(', ') : 'None', ok: !(diag.missing_rpcs?.length) },
        { label: 'Sandbox', value: `${diag.sandbox_mode} (${diag.sandbox_isolated ? 'isolated' : 'not isolated'})`, ok: diag.sandbox_isolated },
        { label: 'AUTH_SECRET', value: diag.auth_secret_configured ? 'configured' : 'missing', ok: diag.auth_secret_configured },
        { label: 'Admin Auth', value: diag.admin_configured ? 'configured' : 'missing', ok: diag.admin_configured },
      ]
    : []

  const httpStats = metricsData?.http || {}
  const aiStats = metricsData?.ai || {}
  const sbStats = metricsData?.sandbox || {}
  const dbStats = metricsData?.database || {}
  const auditEvents = Array.isArray(metricsData?.recent_audit_events) ? metricsData.recent_audit_events : []

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="admin-diag-title"
        tabIndex={-1}
        className="w-full max-w-2xl max-h-[88vh] overflow-y-auto glass-card rounded-2xl border border-slate-700 shadow-2xl p-5 sm:p-6 space-y-4 outline-none"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-indigo-500/15 border border-indigo-500/30 text-indigo-300 shrink-0">
              <Activity className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h2 id="admin-diag-title" className="text-base font-bold text-white">
                System Diagnostics &amp; Metrics
              </h2>
              <p className="text-xs text-slate-400">Admin-only live runtime status (never displays secret values)</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={loading}
              onClick={loadAll}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-60 text-xs text-slate-200 border border-slate-700 cursor-pointer"
            >
              {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />}
              Refresh
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close system diagnostics modal"
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {error && (
          <div role="alert" className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-200">
            {error}
          </div>
        )}

        {loading && !diag && !metricsData ? (
          <div role="status" className="py-12 text-center text-xs text-indigo-300 space-y-2">
            <Loader2 className="w-6 h-6 animate-spin mx-auto" aria-hidden="true" />
            <p>Querying live backend diagnostics...</p>
          </div>
        ) : (
          <>
            {statusRows.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                  <Database className="w-3.5 h-3.5" aria-hidden="true" /> Infrastructure Checks
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {statusRows.map((row) => (
                    <div
                      key={row.label}
                      className="p-2.5 rounded-xl bg-slate-900/80 border border-slate-800 flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="text-slate-400">{row.label}</span>
                      <span className={`inline-flex items-center gap-1 font-medium text-right ${row.ok ? 'text-emerald-300' : 'text-amber-300'}`}>
                        {row.ok ? <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" /> : <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                        <span className="truncate max-w-[160px]">{row.value}</span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {metricsData && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 text-xs space-y-1">
                  <p className="font-semibold text-indigo-300">HTTP</p>
                  <p className="text-slate-300 tabular-nums">Requests: {httpStats.requests_total ?? 0}</p>
                  <p className="text-slate-400 tabular-nums">5xx / 429: {httpStats.errors_5xx_total ?? 0} / {httpStats.rate_limited_429_total ?? 0}</p>
                  <p className="text-slate-400 tabular-nums">avg / p95: {httpStats.avg_latency_ms ?? 0} / {httpStats.p95_latency_ms ?? 0} ms</p>
                </div>
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 text-xs space-y-1">
                  <p className="font-semibold text-cyan-300">AI Engine</p>
                  <p className="text-slate-300 tabular-nums">Requests: {aiStats.requests_total ?? 0}</p>
                  <p className="text-slate-400 tabular-nums">Cache hits: {aiStats.cache_hits_total ?? 0}</p>
                  <p className="text-slate-400 tabular-nums">Quota blocks: {aiStats.quota_blocks_total ?? 0}</p>
                </div>
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 text-xs space-y-1">
                  <p className="font-semibold text-emerald-300">Sandbox &amp; DB</p>
                  <p className="text-slate-300 tabular-nums">Runs: {sbStats.runs_total ?? 0}</p>
                  <p className="text-slate-400 tabular-nums">Failed runs: {sbStats.failures_total ?? 0}</p>
                  <p className="text-slate-400 tabular-nums">DB errors: {dbStats.errors_total ?? 0}</p>
                </div>
              </div>
            )}

            {auditEvents.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">Recent Audit Events</h3>
                <div className="max-h-40 overflow-y-auto space-y-1 pr-1">
                  {auditEvents.slice(0, 12).map((ev, i) => (
                    <div key={`${ev.ts || i}-${ev.event}`} className="px-2.5 py-1.5 rounded-lg bg-slate-900/70 border border-slate-800 text-[11px] flex flex-wrap justify-between gap-2">
                      <span className="text-slate-200 font-medium">{ev.event}</span>
                      <span className="text-slate-400">{ev.outcome}</span>
                      <span className="text-slate-500 font-mono truncate max-w-[160px]">{ev.actor}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
